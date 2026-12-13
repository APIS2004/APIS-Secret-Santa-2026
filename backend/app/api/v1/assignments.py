from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.v1.common import get_event, xlsx_response
from app.database import get_db
from app.deps import AdminContext, any_admin, assignment_viewer, hr_admin
from app.models import Assignment, Employee
from app.services.audit import audit
from app.services.event_flow import (
    FlowError,
    approve_release,
    assignment_validation,
    discard,
    generate,
    release,
    resend_assignment,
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
