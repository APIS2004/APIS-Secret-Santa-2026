from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.v1.common import get_event, xlsx_response
from app.database import get_db
from app.deps import AdminContext, any_admin, assignment_viewer, hr_admin
from app.models import Assignment, Employee, EventStatus, PairExclusion
from app.services.audit import audit
from app.services.event_flow import (
    FlowError,
    approve_release,
    assignment_validation,
    discard,
    generate,
    release,
    resend_assignment,
    withdraw_after_draw,
)

router = APIRouter(tags=["assignments"])


def _flow(fn, *args):
    try:
        return fn(*args)
    except FlowError as e:
        raise HTTPException(409, str(e)) from e


@router.post("/events/{event_id}/assignments/generate")
def generate_assignments(event_id: int, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    event = get_event(db, event_id, lock=True)
    result = _flow(generate, db, event, ctx.user.id)
    audit(db, "assignments.generated", entity="event", entity_id=event.id, details=result, **ctx.audit_kwargs)
    db.commit()
    return {**result, "validation": assignment_validation(db, event), "status": event.status}


@router.get("/events/{event_id}/assignments/validation")
def validation(event_id: int, ctx: AdminContext = Depends(any_admin), db: Session = Depends(get_db)):
    event = get_event(db, event_id)
    return {**assignment_validation(db, event), "status": event.status}


def _reason(reason: str | None) -> str:
    reason = (reason or "").strip()
    if len(reason) < 10:
        raise HTTPException(400, "Write why you need to see the confidential matches (at least 10 characters). It is recorded.")
    return reason[:300]


def _mapping(db: Session, event_id: int) -> dict:
    event = get_event(db, event_id)
    rows = list(db.scalars(select(Assignment).where(Assignment.event_id == event.id, Assignment.version == event.assignment_version)))
    emps = {e.id: e for e in db.scalars(select(Employee).where(
        Employee.id.in_({a.santa_employee_id for a in rows} | {a.recipient_employee_id for a in rows})))}
    items = [{
        "santa_id": a.santa_employee_id,
        "santa_code": emps[a.santa_employee_id].employee_code,
        "santa_name": emps[a.santa_employee_id].name,
        "santa_department": emps[a.santa_employee_id].department,
        "recipient_id": a.recipient_employee_id,
        "recipient_code": emps[a.recipient_employee_id].employee_code,
        "recipient_name": emps[a.recipient_employee_id].name,
        "recipient_department": emps[a.recipient_employee_id].department,
    } for a in rows]
    items.sort(key=lambda r: r["santa_name"].lower())
    return {"version": event.assignment_version, "items": items}


@router.get("/events/{event_id}/assignments/preview")
def preview(event_id: int, reason: str | None = None, ctx: AdminContext = Depends(assignment_viewer),
            db: Session = Depends(get_db)):
    """Full mapping. Restricted to authorised admins; every view is audited with the reason given."""
    why = _reason(reason)
    data = _mapping(db, event_id)
    audit(db, "assignments.viewed", entity="event", entity_id=event_id, details={"version": data["version"], "reason": why},
          **ctx.audit_kwargs)
    db.commit()
    return data


@router.get("/events/{event_id}/assignments/export")
def export(event_id: int, reason: str | None = None, ctx: AdminContext = Depends(assignment_viewer),
           db: Session = Depends(get_db)):
    """Restricted fallback report (event-day manual fallback)."""
    why = _reason(reason)
    data = _mapping(db, event_id)
    audit(db, "assignments.exported", entity="event", entity_id=event_id, details={"version": data["version"], "reason": why},
          **ctx.audit_kwargs)
    db.commit()
    header = ["Santa Code", "Santa Name", "Santa Department", "Recipient Code", "Recipient Name", "Recipient Department"]
    rows = [[i["santa_code"], i["santa_name"], i["santa_department"], i["recipient_code"], i["recipient_name"],
             i["recipient_department"]] for i in data["items"]]
    return xlsx_response(f"assignments_v{data['version']}_CONFIDENTIAL.xlsx", "Assignments", header, rows)


@router.post("/events/{event_id}/assignments/approve")
def approve(event_id: int, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    event = get_event(db, event_id, lock=True)
    _flow(approve_release, db, event, ctx.user.id)
    audit(db, "assignments.release_approved", entity="event", entity_id=event.id,
          details={"version": event.assignment_version}, **ctx.audit_kwargs)
    db.commit()
    return {**assignment_validation(db, event), "status": event.status}


@router.post("/events/{event_id}/assignments/discard")
def discard_draft(event_id: int, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    event = get_event(db, event_id, lock=True)
    _flow(discard, db, event)
    audit(db, "assignments.discarded", entity="event", entity_id=event.id, **ctx.audit_kwargs)
    db.commit()
    return {"status": event.status}


@router.post("/events/{event_id}/assignments/release")
def release_assignments(event_id: int, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    event = get_event(db, event_id, lock=True)
    result = _flow(release, db, event)
    audit(db, "assignments.released", entity="event", entity_id=event.id, details=result, **ctx.audit_kwargs)
    db.commit()
    return {**result, "status": event.status}


@router.post("/events/{event_id}/assignments/{employee_id}/resend")
def resend(event_id: int, employee_id: int, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    event = get_event(db, event_id)
    created = _flow(resend_assignment, db, event, employee_id)
    audit(db, "assignments.resend", entity="employee", entity_id=employee_id, details={"queued": created}, **ctx.audit_kwargs)
    db.commit()
    return {"queued": created}


# ------------------------------------------------------------ "do not pair" rules

EXCLUSIONS_LOCKED = (EventStatus.ASSIGNMENTS_RELEASED, EventStatus.EVENT_COMPLETED, EventStatus.ARCHIVED)


class ExclusionIn(BaseModel):
    employee_a_id: int
    employee_b_id: int
    reason: str | None = Field(None, max_length=200)


def _exclusion_out(x: PairExclusion, people: dict[int, Employee]) -> dict:
    a, b = people.get(x.employee_low_id), people.get(x.employee_high_id)
    return {"id": x.id, "reason": x.reason, "created_at": x.created_at,
            "people": [{"id": e.id, "employee_code": e.employee_code, "name": e.name, "department": e.department} for e in (a, b) if e]}


@router.get("/events/{event_id}/exclusions")
def list_exclusions(event_id: int, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    event = get_event(db, event_id)
    rows = list(db.scalars(select(PairExclusion).where(PairExclusion.event_id == event.id).order_by(PairExclusion.id)))
    ids = {i for x in rows for i in (x.employee_low_id, x.employee_high_id)}
    people = {e.id: e for e in db.scalars(select(Employee).where(Employee.id.in_(ids)))} if ids else {}
    return {"items": [_exclusion_out(x, people) for x in rows], "locked": event.status in EXCLUSIONS_LOCKED}


@router.post("/events/{event_id}/exclusions")
def add_exclusion(event_id: int, body: ExclusionIn, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    event = get_event(db, event_id, lock=True)
    if event.status in EXCLUSIONS_LOCKED:
        raise HTTPException(409, "The draw has been sent out. \"Do not pair\" rules can no longer change.")
    lo, hi = sorted((body.employee_a_id, body.employee_b_id))
    if lo == hi:
        raise HTTPException(400, "Choose two different employees.")
    people = {e.id: e for e in db.scalars(select(Employee).where(Employee.id.in_((lo, hi))))}
    if len(people) != 2:
        raise HTTPException(404, "Employee not found.")
    if db.scalar(select(PairExclusion.id).where(PairExclusion.event_id == event.id, PairExclusion.employee_low_id == lo,
                                                PairExclusion.employee_high_id == hi)):
        raise HTTPException(409, "This pair is already on the list.")
    x = PairExclusion(event_id=event.id, employee_low_id=lo, employee_high_id=hi,
                      reason=(body.reason or "").strip() or None, created_by=ctx.user.id)
    db.add(x)
    db.flush()
    audit(db, "exclusion.added", entity="event", entity_id=event.id,
          details={"employees": [people[lo].employee_code, people[hi].employee_code]}, **ctx.audit_kwargs)
    db.commit()
    return _exclusion_out(x, people)


@router.delete("/events/{event_id}/exclusions/{exclusion_id}")
def delete_exclusion(event_id: int, exclusion_id: int, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    event = get_event(db, event_id, lock=True)
    if event.status in EXCLUSIONS_LOCKED:
        raise HTTPException(409, "The draw has been sent out. \"Do not pair\" rules can no longer change.")
    x = db.get(PairExclusion, exclusion_id)
    if x is None or x.event_id != event.id:
        raise HTTPException(404, "Not found.")
    db.delete(x)
    audit(db, "exclusion.removed", entity="event", entity_id=event.id, details={"id": exclusion_id}, **ctx.audit_kwargs)
    db.commit()
    return {"ok": True}


# ------------------------------------------------------------ withdrawal after the draw


class WithdrawIn(BaseModel):
    reason: str = Field(min_length=10, max_length=500)


@router.post("/events/{event_id}/participants/{employee_id}/withdraw-after-draw")
def withdraw_after_draw_ep(event_id: int, employee_id: int, body: WithdrawIn, ctx: AdminContext = Depends(hr_admin),
                           db: Session = Depends(get_db)):
    """Someone drops out after the draw: re-match only the one or two colleagues affected."""
    event = get_event(db, event_id, lock=True)
    emp = db.get(Employee, employee_id)
    if emp is None:
        raise HTTPException(404, "Employee not found.")
    result = _flow(withdraw_after_draw, db, event, employee_id)
    # The audit records who left and how many matches changed, never the pairs themselves.
    audit(db, "participant.withdrawn_after_draw", entity="employee", entity_id=employee_id,
          details={"employee_code": emp.employee_code, "reason": body.reason.strip(), **result}, **ctx.audit_kwargs)
    db.commit()
    return {**result, "validation": assignment_validation(db, event), "status": event.status}
