from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.v1.common import get_event, xlsx_response
from app.database import get_db
from app.deps import AdminContext, any_admin, hr_admin
from app.models import Employee, EventStatus, Registration, RegStatus, utcnow
from app.services.audit import audit
from app.services.eligibility import ineligibility_reasons
from app.services.event_flow import (
    FlowError,
    approve_participants,
    ensure_registration,
    mark_ineligible_registrations,
    registration_is_open,
    remind_unconfirmed,
    revoke_participants,
    send_invitations,
    validate_participants,
)

router = APIRouter(tags=["registrations"])


def reg_out(r: Registration, event) -> dict:
    e = r.employee
    return {
        "id": r.id,
        "employee_id": e.id,
        "employee_code": e.employee_code,
        "name": e.name,
        "email": e.email,
        "department": e.department,
        "location": e.location,
        "status": r.status,
        "approved": r.approved,
        "has_wishlist": bool(r.wishlist or r.gift_preference or r.interests),
        "source": r.source,
        "email_verified": r.email_verified_at is not None,
        "email_verified_at": r.email_verified_at,
        "gift_preference": r.gift_preference,
        "interests": r.interests,
        "avoid": r.avoid,
        "wishlist": r.wishlist,
        "designation": e.designation,
        "invited_at": r.invited_at,
        "registered_at": r.registered_at,
        "withdrawn_at": r.withdrawn_at,
        "ineligible_reasons": ineligibility_reasons(e, event),
    }


@router.get("/events/{event_id}/registrations")
def list_registrations(event_id: int, status: str | None = None, ctx: AdminContext = Depends(any_admin),
                       db: Session = Depends(get_db)):
    event = get_event(db, event_id)
    stmt = select(Registration).where(Registration.event_id == event.id)
    if status:
        stmt = stmt.where(Registration.status == status)
    rows = [reg_out(r, event) for r in db.scalars(stmt)]
    rows.sort(key=lambda r: r["name"].lower())
    return {"items": rows, "total": len(rows)}


@router.get("/events/{event_id}/registrations/export")
def export_registrations(event_id: int, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    event = get_event(db, event_id)
    rows = [reg_out(r, event) for r in db.scalars(select(Registration).where(Registration.event_id == event.id))]
    audit(db, "registrations.exported", entity="event", entity_id=event.id, **ctx.audit_kwargs)
    db.commit()
    header = ["Employee Code", "Name", "Email", "Department", "Status", "Email confirmed", "Approved", "Source",
              "Would like", "Interests", "Avoid", "Wishlist", "Registered", "Withdrawn"]
    data = [[r["employee_code"], r["name"], r["email"], r["department"], r["status"], "Yes" if r["email_verified"] else "No",
             "Yes" if r["approved"] else "No", r["source"], r["gift_preference"], r["interests"], r["avoid"], r["wishlist"],
             str(r["registered_at"] or ""), str(r["withdrawn_at"] or "")] for r in rows]
    return xlsx_response("registrations.xlsx", "Registrations", header, data)


class InviteIn(BaseModel):
    resend: bool = False
    employee_ids: list[int] | None = None


@router.post("/events/{event_id}/invitations")
def invite(event_id: int, body: InviteIn, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    event = get_event(db, event_id, lock=True)
    try:
        result = send_invitations(db, event, resend=body.resend, employee_ids=body.employee_ids)
    except FlowError as e:
        raise HTTPException(409, str(e)) from e
    audit(db, "invitations.queued", entity="event", entity_id=event.id,
          details={**result, "resend": body.resend, "targeted": bool(body.employee_ids)}, **ctx.audit_kwargs)
    db.commit()
    return result


@router.post("/events/{event_id}/registrations/remind-unconfirmed")
def remind_unconfirmed_now(event_id: int, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    event = get_event(db, event_id, lock=True)
    if not registration_is_open(event):
        raise HTTPException(409, "Registration is not open.")
    n = remind_unconfirmed(db, event, run_key="hr:" + utcnow().strftime("%Y%m%d%H"))  # at most one batch per hour
    audit(db, "registrations.remind_unconfirmed", entity="event", entity_id=event.id, details={"queued": n}, **ctx.audit_kwargs)
    db.commit()
    return {"queued": n}


class RegAction(BaseModel):
    action: str  # register | withdraw | mark_ineligible | reset
    reason: str | None = None


@router.post("/events/{event_id}/employees/{employee_id}/registration")
def hr_registration_action(event_id: int, employee_id: int, body: RegAction, ctx: AdminContext = Depends(hr_admin),
                           db: Session = Depends(get_db)):
    """HR-side changes for exceptions (e.g. employee asked HR to register or withdraw them)."""
    event = get_event(db, event_id, lock=True)
    if event.status not in (EventStatus.APPROVED, EventStatus.REGISTRATION_OPEN, EventStatus.REGISTRATION_CLOSED):
        raise HTTPException(409, f"Registrations cannot be changed while the event is {event.status}.")
    emp = db.get(Employee, employee_id)
    if emp is None:
        raise HTTPException(404, "Employee not found.")
    reg = ensure_registration(db, event, emp)
    before = reg.status
    if body.action == "register":
        if reasons := ineligibility_reasons(emp, event):
            raise HTTPException(409, "Employee is not eligible: " + ", ".join(reasons))
        reg.status, reg.registered_at, reg.withdrawn_at = RegStatus.REGISTERED, utcnow(), None
        reg.email_verified_at = reg.email_verified_at or utcnow()  # HR vouches for the address
        reg.source = reg.source if reg.source == "self" else "hr"
    elif body.action == "withdraw":
        reg.status, reg.withdrawn_at, reg.approved = RegStatus.WITHDRAWN, utcnow(), False
    elif body.action == "mark_ineligible":
        reg.status, reg.approved = RegStatus.INELIGIBLE, False
    elif body.action == "reset":
        reg.status, reg.approved = RegStatus.INVITED, False
    else:
        raise HTTPException(400, "Unknown action.")
    audit(db, f"registration.hr_{body.action}", entity="registration", entity_id=reg.id,
          details={"employee_code": emp.employee_code, "from": before, "to": reg.status, "reason": body.reason}, **ctx.audit_kwargs)
    db.commit()
    return reg_out(reg, event)


@router.get("/events/{event_id}/participants/validation")
def participant_validation(event_id: int, ctx: AdminContext = Depends(any_admin), db: Session = Depends(get_db)):
    event = get_event(db, event_id)
    r = validate_participants(db, event)
    return {**r.__dict__, "ok": r.ok}


@router.post("/events/{event_id}/participants/mark-ineligible")
def participants_mark_ineligible(event_id: int, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    event = get_event(db, event_id, lock=True)
    if event.status not in (EventStatus.REGISTRATION_OPEN, EventStatus.REGISTRATION_CLOSED):
        raise HTTPException(409, "Only possible before participants are approved.")
    n = mark_ineligible_registrations(db, event)
    audit(db, "participants.marked_ineligible", entity="event", entity_id=event.id, details={"count": n}, **ctx.audit_kwargs)
    db.commit()
    return {"marked": n}


@router.post("/events/{event_id}/participants/approve")
def participants_approve(event_id: int, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    event = get_event(db, event_id, lock=True)
    try:
        report = approve_participants(db, event)
    except FlowError as e:
        raise HTTPException(409, str(e)) from e
    audit(db, "participants.approved", entity="event", entity_id=event.id,
          details={"participants": report.final_participants}, **ctx.audit_kwargs)
    db.commit()
    return {**report.__dict__, "ok": True, "status": event.status}


@router.post("/events/{event_id}/participants/revoke")
def participants_revoke(event_id: int, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    event = get_event(db, event_id, lock=True)
    try:
        revoke_participants(db, event)
    except FlowError as e:
        raise HTTPException(409, str(e)) from e
    audit(db, "participants.revoked", entity="event", entity_id=event.id, **ctx.audit_kwargs)
    db.commit()
    return {"status": event.status}
