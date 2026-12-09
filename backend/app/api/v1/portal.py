"""Employee-facing endpoints. Employees only ever see their own data."""

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.ratelimit import limit
from app.core.security import hash_token
from app.database import get_db
from app.deps import EmployeeContext, clear_session, client_ip, create_session, current_employee
from app.models import (
    AccessToken,
    Assignment,
    Employee,
    Event,
    EventStatus,
    Feedback,
    Registration,
    RegStatus,
    as_utc,
    utcnow,
)
from app.services.audit import audit
from app.services.eligibility import is_eligible
from app.services.email.service import enqueue
from app.services.event_flow import ensure_registration, registration_is_open

router = APIRouter(prefix="/portal", tags=["employee portal"])

GENERIC_LINK_MSG = "If your email is registered for this event, a sign-in link is on its way."


class ExchangeIn(BaseModel):
    token: str = Field(min_length=20, max_length=200)


@router.post("/session")
def exchange_token(body: ExchangeIn, request: Request, response: Response, db: Session = Depends(get_db)):
    """Swap a single-use invitation / sign-in link token for an employee session."""
    limit(request, "portal_token", 120, 300)
    tok = db.scalar(select(AccessToken).where(AccessToken.token_hash == hash_token(body.token)).with_for_update())
    if tok is None or tok.used_at is not None or as_utc(tok.expires_at) < utcnow():
        raise HTTPException(400, "This link is invalid, expired or already used. Request a new link below.")
    tok.used_at = utcnow()
    # Opening a link sent to the address proves the employee owns it.
    reg = db.scalar(select(Registration).where(Registration.event_id == tok.event_id, Registration.employee_id == tok.employee_id))
    verified_now = bool(reg and reg.email_verified_at is None and reg.status == RegStatus.REGISTERED)
    if reg and reg.email_verified_at is None:
        reg.email_verified_at = utcnow()
    sess = create_session(db, response, request, kind="employee", employee_id=tok.employee_id, event_id=tok.event_id)
    emp = db.get(Employee, tok.employee_id)
    audit(db, "portal.signed_in", actor_type="employee", actor_id=emp.id, actor_label=emp.email, ip=client_ip(request),
          details={"purpose": tok.purpose})
    db.commit()
    return {"ok": True, "csrf_token": sess.csrf_token, "verified_now": verified_now}


class LinkRequestIn(BaseModel):
    email: EmailStr


@router.post("/request-link")
def request_link(body: LinkRequestIn, request: Request, db: Session = Depends(get_db)):
    """Email a fresh sign-in link. Response never reveals whether the email exists."""
    limit(request, "portal_link", 60, 900)
    email = body.email.lower()
    event = db.scalar(select(Event).where(Event.status.in_((
        EventStatus.REGISTRATION_OPEN, EventStatus.REGISTRATION_CLOSED, EventStatus.PARTICIPANTS_APPROVED,
        EventStatus.ASSIGNMENTS_GENERATED, EventStatus.ASSIGNMENTS_RELEASED, EventStatus.EVENT_COMPLETED,
    ))).order_by(Event.id.desc()).limit(1))
    emp = db.scalar(select(Employee).where(func.lower(Employee.email) == email))
    if event and emp:
        reg = db.scalar(select(Registration).where(Registration.event_id == event.id, Registration.employee_id == emp.id))
        if is_eligible(emp, event) or reg is not None:
            enqueue(db, key=f"login_link:{event.id}:{emp.id}:{utcnow().strftime('%Y%m%d%H%M%S%f')}", template="login_link",
                    to_email=emp.email, event_id=event.id, employee_id=emp.id)
            audit(db, "portal.link_requested", actor_type="employee", actor_id=emp.id, actor_label=emp.email,
                  ip=client_ip(request))
            db.commit()
    return {"message": GENERIC_LINK_MSG}


@router.post("/logout")
def portal_logout(request: Request, response: Response, ctx: EmployeeContext = Depends(current_employee),
                  db: Session = Depends(get_db)):
    clear_session(db, request, response, "employee")
    db.commit()
    return {"ok": True}


def _me(db: Session, ctx: EmployeeContext) -> dict:
    event, emp = ctx.event, ctx.employee
    reg = db.scalar(select(Registration).where(Registration.event_id == event.id, Registration.employee_id == emp.id))
    released = event.status in (EventStatus.ASSIGNMENTS_RELEASED, EventStatus.EVENT_COMPLETED)
    assignment = None
    if released and reg and reg.approved:
        a = db.scalar(select(Assignment).where(Assignment.event_id == event.id, Assignment.version == event.assignment_version,
                                               Assignment.santa_employee_id == emp.id))
        if a:
            r = db.get(Employee, a.recipient_employee_id)
            rreg = db.scalar(select(Registration).where(Registration.event_id == event.id, Registration.employee_id == r.id))
            assignment = {"recipient_name": r.name, "recipient_department": r.department,
                          "recipient_wishlist": rreg.wishlist if rreg else None,
                          "recipient_gift_preference": rreg.gift_preference if rreg else None,
                          "recipient_interests": rreg.interests if rreg else None,
                          "recipient_avoid": rreg.avoid if rreg else None}
    fb = db.scalar(select(Feedback.id).where(Feedback.event_id == event.id, Feedback.employee_id == emp.id))
    return {
        "employee": {"name": emp.name, "email": emp.email, "department": emp.department, "employee_code": emp.employee_code},
        "event": {"name": event.name, "event_date": event.event_date, "registration_start": event.registration_start,
                  "registration_end": event.registration_end, "assignment_date": event.assignment_date,
                  "gift_budget": event.gift_budget, "venue": event.venue, "instructions": event.instructions,
                  "status": event.status},
        "eligible": is_eligible(emp, event),
        "registration_open": registration_is_open(event),
        "registration": None if reg is None else {"status": reg.status, "wishlist": reg.wishlist,
                                                  "gift_preference": reg.gift_preference, "interests": reg.interests,
                                                  "avoid": reg.avoid, "registered_at": reg.registered_at,
                                                  "email_verified": reg.email_verified_at is not None},
        "assignment": assignment,
        "feedback_open": event.status in (EventStatus.ASSIGNMENTS_RELEASED, EventStatus.EVENT_COMPLETED) and bool(reg and reg.approved),
        "feedback_submitted": fb is not None,
        "csrf_token": ctx.session.csrf_token,
    }


@router.get("/me")
def me(ctx: EmployeeContext = Depends(current_employee), db: Session = Depends(get_db)):
    return _me(db, ctx)


class RegisterIn(BaseModel):
    gift_preference: str | None = Field(None, max_length=500)
    interests: str | None = Field(None, max_length=2000)
    avoid: str | None = Field(None, max_length=2000)
    wishlist: str | None = Field(None, max_length=2000)


def _require_open(event: Event) -> None:
    if not registration_is_open(event):
        raise HTTPException(409, "Registration is closed.")


@router.post("/register")
def register(body: RegisterIn, ctx: EmployeeContext = Depends(current_employee), db: Session = Depends(get_db)):
    event = db.scalar(select(Event).where(Event.id == ctx.event.id).with_for_update())
    _require_open(event)
    if not is_eligible(ctx.employee, event):
        raise HTTPException(403, "You are not eligible for this event. Please contact HR if this is wrong.")
    reg = ensure_registration(db, event, ctx.employee)
    if reg.status == RegStatus.INELIGIBLE:
        raise HTTPException(403, "Your registration was marked ineligible by HR. Please contact HR.")
    was_registered = reg.status == RegStatus.REGISTERED
    reg.status = RegStatus.REGISTERED
    reg.registered_at = reg.registered_at if was_registered else utcnow()
    reg.withdrawn_at = None
    reg.gift_preference = (body.gift_preference or "").strip() or None
    reg.interests = (body.interests or "").strip() or None
    reg.avoid = (body.avoid or "").strip() or None
    reg.wishlist = (body.wishlist or "").strip() or None
    reg.email_verified_at = reg.email_verified_at or utcnow()  # signed in through an emailed link
    if not was_registered:
        enqueue(db, key=f"registration_confirmation:{event.id}:{ctx.employee.id}:{utcnow().strftime('%Y%m%d%H%M%S')}",
                template="registration_confirmation", to_email=ctx.employee.email, event_id=event.id, employee_id=ctx.employee.id)
    audit(db, "registration.updated" if was_registered else "registration.registered", entity="registration",
          entity_id=reg.id, **ctx.audit_kwargs)
    db.commit()
    return _me(db, ctx)


@router.post("/withdraw")
def withdraw(ctx: EmployeeContext = Depends(current_employee), db: Session = Depends(get_db)):
    event = db.scalar(select(Event).where(Event.id == ctx.event.id).with_for_update())
    _require_open(event)
    reg = db.scalar(select(Registration).where(Registration.event_id == event.id, Registration.employee_id == ctx.employee.id))
    if reg is None or reg.status != RegStatus.REGISTERED:
        raise HTTPException(409, "You are not registered.")
    reg.status = RegStatus.WITHDRAWN
    reg.withdrawn_at = utcnow()
    reg.approved = False
    enqueue(db, key=f"withdrawal_confirmation:{event.id}:{ctx.employee.id}:{utcnow().strftime('%Y%m%d%H%M%S')}",
            template="withdrawal_confirmation", to_email=ctx.employee.email, event_id=event.id, employee_id=ctx.employee.id)
    audit(db, "registration.withdrawn", entity="registration", entity_id=reg.id, **ctx.audit_kwargs)
    db.commit()
    return _me(db, ctx)


class FeedbackIn(BaseModel):
    rating: int | None = Field(None, ge=1, le=5)
    exchanged_gift: bool | None = None
    budget_ok: bool | None = None
    participate_next_year: bool | None = None
    comments: str | None = Field(None, max_length=3000)


@router.post("/feedback")
def feedback(body: FeedbackIn, ctx: EmployeeContext = Depends(current_employee), db: Session = Depends(get_db)):
    data = _me(db, ctx)
    if not data["feedback_open"]:
        raise HTTPException(409, "Feedback is not open.")
    fb = db.scalar(select(Feedback).where(Feedback.event_id == ctx.event.id, Feedback.employee_id == ctx.employee.id))
    if fb is None:
        fb = Feedback(event_id=ctx.event.id, employee_id=ctx.employee.id)
        db.add(fb)
    for k, v in body.model_dump().items():
        setattr(fb, k, v.strip() if isinstance(v, str) else v)
    db.commit()
    return {"ok": True}
