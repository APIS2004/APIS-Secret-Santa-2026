from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.v1.common import get_event
from app.core.config import get_settings
from app.core.timefmt import IST
from app.database import get_db
from app.deps import AdminContext, any_admin, hr_admin
from app.models import Event, EventStatus
from app.services.audit import audit
from app.services.automation import arm, disarm, plan_view, validate_schedule
from app.services.event_flow import ALLOCATION_FIELDS, EDITABLE_STATES, TRANSITIONS, FlowError, check_transition

router = APIRouter(tags=["events"])


def ist_today() -> date:
    return datetime.now(timezone.utc).astimezone(IST).date()


def can_reveal_santas(e: Event) -> bool:
    """Santas may be revealed only once the draw is out and the exchange day has arrived."""
    return (e.status in (EventStatus.ASSIGNMENTS_RELEASED, EventStatus.EVENT_COMPLETED)
            and e.event_date is not None and ist_today() >= e.event_date)


def event_out(e: Event) -> dict:
    return {
        "id": e.id,
        "name": e.name,
        "event_date": e.event_date,
        "event_time": e.event_time,
        "registration_start": e.registration_start,
        "registration_end": e.registration_end,
        "assignment_date": e.assignment_date,
        "gift_budget": e.gift_budget,
        "venue": e.venue,
        "instructions": e.instructions,
        "eligible_locations": e.eligible_locations,
        "active_statuses": e.active_statuses,
        "allow_mutual_pairs": e.allow_mutual_pairs,
        "avoid_same_department": e.avoid_same_department,
        "require_separate_approver": e.require_separate_approver,
        "allowed_email_domains": e.allowed_email_domains,
        "departments": e.departments,
        "require_email_verification": e.require_email_verification,
        "require_master_match": e.require_master_match,
        "assignment_release_at": e.assignment_release_at,
        "send_gift_reminder": e.send_gift_reminder,
        "gift_reminder_days": e.gift_reminder_days,
        "send_final_reminder": e.send_final_reminder,
        "send_event_day_email": e.send_event_day_email,
        "send_feedback_request": e.send_feedback_request,
        "automation_enabled": e.automation_enabled,
        "automation_armed_at": e.automation_armed_at,
        "automation_error": e.automation_error,
        "automation_plan": plan_view(e),
        "schedule_problems": validate_schedule(e),
        "status": e.status,
        "assignment_version": e.assignment_version,
        "assignments_approved_at": e.assignments_approved_at,
        "assignments_approved_by": e.assignments_approved_by,
        "participants_approved_at": e.participants_approved_at,
        "released_at": e.released_at,
        "santas_revealed_at": e.santas_revealed_at,
        "chat_enabled": e.chat_enabled,
        "can_reveal_santas": can_reveal_santas(e),
        "created_at": e.created_at,
        "available_actions": [a for a, (frm, _) in TRANSITIONS.items() if e.status in frm],
        "registration_url": get_settings().registration_url,
    }


class EventIn(BaseModel):
    name: str | None = None
    event_date: date | None = None
    event_time: str | None = Field(None, max_length=40)
    registration_start: datetime | None = None
    registration_end: datetime | None = None
    assignment_date: date | None = None
    gift_budget: str | None = None
    venue: str | None = None
    instructions: str | None = None
    eligible_locations: str | None = None
    active_statuses: str | None = None
    allow_mutual_pairs: bool | None = None
    avoid_same_department: bool | None = None
    require_separate_approver: bool | None = None
    allowed_email_domains: str | None = None
    departments: str | None = None
    require_email_verification: bool | None = None
    require_master_match: bool | None = None
    assignment_release_at: datetime | None = None
    send_gift_reminder: bool | None = None
    gift_reminder_days: int | None = Field(None, ge=1, le=14)
    send_final_reminder: bool | None = None
    send_event_day_email: bool | None = None
    send_feedback_request: bool | None = None


@router.get("/events")
def list_events(ctx: AdminContext = Depends(any_admin), db: Session = Depends(get_db)):
    return [event_out(e) for e in db.scalars(select(Event).order_by(Event.id.desc()))]


@router.post("/events")
def create_event(body: EventIn, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    data = body.model_dump(exclude_unset=True)
    if not data.get("name"):
        raise HTTPException(400, "Event name is required.")
    e = Event(**data)
    db.add(e)
    db.flush()
    audit(db, "event.created", entity="event", entity_id=e.id, details={"name": e.name}, **ctx.audit_kwargs)
    db.commit()
    return event_out(e)


@router.get("/events/{event_id}")
def read_event(event_id: int, ctx: AdminContext = Depends(any_admin), db: Session = Depends(get_db)):
    return event_out(get_event(db, event_id))


@router.put("/events/{event_id}")
def update_event(event_id: int, body: EventIn, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    e = get_event(db, event_id, lock=True)
    data = body.model_dump(exclude_unset=True)
    if e.status not in EDITABLE_STATES:
        # After participant approval only descriptive fields may change.
        locked = set(data) & (ALLOCATION_FIELDS | {"registration_start", "registration_end"})
        if locked:
            raise HTTPException(409, f"These settings are locked at status {e.status}: {', '.join(sorted(locked))}.")
    if "name" in data and not data["name"]:
        raise HTTPException(400, "Event name is required.")
    rs, re_ = data.get("registration_start", e.registration_start), data.get("registration_end", e.registration_end)
    if rs and re_ and re_ <= rs:
        raise HTTPException(400, "Registration end must be after registration start.")
    changed = {}
    for k, v in data.items():
        if getattr(e, k) != v:
            setattr(e, k, v)
            changed[k] = str(v)
    if e.automation_enabled and (problems := validate_schedule(e)):
        db.rollback()
        raise HTTPException(409, "Automation is armed and this schedule is invalid: " + " ".join(problems))
    audit(db, "event.updated", entity="event", entity_id=e.id, details=changed, **ctx.audit_kwargs)
    db.commit()
    return event_out(e)


SIMPLE_ACTIONS = {"approve", "unapprove", "open_registration", "close_registration", "complete", "archive"}


@router.post("/events/{event_id}/actions/{action}")
def event_action(event_id: int, action: str, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    if action not in SIMPLE_ACTIONS:
        raise HTTPException(404, "Unknown action.")
    e = get_event(db, event_id, lock=True)
    try:
        target = check_transition(e, action)
    except FlowError as err:
        raise HTTPException(409, str(err)) from err
    if action == "open_registration" and not e.registration_end:
        raise HTTPException(409, "Set the registration end date before opening registration.")
    before = e.status
    e.status = target
    audit(db, f"event.{action}", entity="event", entity_id=e.id, details={"from": before, "to": target}, **ctx.audit_kwargs)
    db.commit()
    return event_out(e)


@router.post("/events/{event_id}/automation/arm")
def arm_automation(event_id: int, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    e = get_event(db, event_id, lock=True)
    try:
        arm(db, e, ctx.user.id)
    except FlowError as err:
        raise HTTPException(409, str(err)) from err
    audit(db, "automation.armed", entity="event", entity_id=e.id,
          details={"plan": [{"step": p["key"], "at": p["at_ist"], "state": p["state"]} for p in plan_view(e)]},
          **ctx.audit_kwargs)
    db.commit()
    return event_out(e)


@router.post("/events/{event_id}/automation/disarm")
def disarm_automation(event_id: int, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    e = get_event(db, event_id, lock=True)
    disarm(e)
    audit(db, "automation.disarmed", entity="event", entity_id=e.id, **ctx.audit_kwargs)
    db.commit()
    return event_out(e)


class RevealIn(BaseModel):
    revealed: bool


@router.post("/events/{event_id}/reveal-santas")
def reveal_santas(event_id: int, body: RevealIn, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    """Turn the "who was my Secret Santa" card on (or off again) for every participant."""
    e = get_event(db, event_id, lock=True)
    if body.revealed:
        if not can_reveal_santas(e):
            raise HTTPException(409, "Secret Santas can be revealed only after the draw is out, on or after the gift exchange day.")
        e.santas_revealed_at, e.santas_revealed_by = datetime.now(timezone.utc), ctx.user.id
    else:
        e.santas_revealed_at, e.santas_revealed_by = None, None
    audit(db, "event.santas_revealed" if body.revealed else "event.santas_hidden", entity="event", entity_id=e.id, **ctx.audit_kwargs)
    db.commit()
    return event_out(e)


__all__ = ["router", "event_out", "EventStatus", "ist_today"]
