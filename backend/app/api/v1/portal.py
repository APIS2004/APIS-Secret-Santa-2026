"""Employee personal page ("My Secret Santa"). An employee only ever sees their own data.

Sign-in is by a personal link emailed to the address in the HR master (no passwords). The link
token is stored hashed, expires, and is swapped for an HttpOnly session cookie.
"""

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.v1.events import ist_today
from app.api.v1.public import decode_image, mask_email
from app.core.ratelimit import limit
from app.core.security import hash_token
from app.database import get_db
from app.deps import EmployeeContext, clear_session, client_ip, create_session, current_employee
from app.models import (
    AccessToken,
    Announcement,
    Assignment,
    Employee,
    Event,
    EventStatus as S,
    Feedback,
    Registration,
    RegStatus,
    as_utc,
    utcnow,
)
from app.services.audit import audit
from app.services.email.service import enqueue
from app.services.event_flow import registration_is_open
from app.services.links import LinkError, clean_links
from app.api.v1.chat import chat_state
from app.api.v1.wall import wall_open

router = APIRouter(prefix="/portal", tags=["employee page"])

RELEASED = (S.ASSIGNMENTS_RELEASED, S.EVENT_COMPLETED)
# Wishes feed the assignment email, so they can change until the draw is released.
WISHES_EDITABLE = (S.REGISTRATION_OPEN, S.REGISTRATION_CLOSED, S.PARTICIPANTS_APPROVED, S.ASSIGNMENTS_GENERATED)
GENERIC_LINK_MSG = "If this employee ID is registered, a link to the personal page is on its way to the email we hold."


class TokenIn(BaseModel):
    token: str = Field(min_length=20, max_length=200)


@router.post("/session")
def open_session(body: TokenIn, request: Request, response: Response, db: Session = Depends(get_db)):
    """Swap an emailed personal link for a session. The link keeps working until it expires."""
    limit(request, "portal_session", 120, 300)
    tok = db.scalar(select(AccessToken).where(AccessToken.token_hash == hash_token(body.token),
                                              AccessToken.purpose.in_(("login", "confirm"))))
    if tok is None or as_utc(tok.expires_at) < utcnow():
        raise HTTPException(400, "This link is not valid or has expired. Ask for a new one below.")
    reg = db.scalar(select(Registration).where(Registration.event_id == tok.event_id, Registration.employee_id == tok.employee_id))
    if reg is not None and reg.status == RegStatus.REGISTERED and reg.email_verified_at is None:
        reg.email_verified_at = utcnow()  # the link reached their inbox
    tok.used_at = tok.used_at or utcnow()
    sess = create_session(db, response, request, kind="employee", employee_id=tok.employee_id, event_id=tok.event_id)
    emp = db.get(Employee, tok.employee_id)
    audit(db, "portal.opened", actor_type="employee", actor_id=emp.id, actor_label=emp.email, ip=client_ip(request))
    db.commit()
    return {"ok": True, "csrf_token": sess.csrf_token}


class LinkRequestIn(BaseModel):
    employee_code: str = Field(min_length=1, max_length=64)


@router.post("/request-link")
def request_link(body: LinkRequestIn, request: Request, db: Session = Depends(get_db)):
    """Email a fresh personal link to the address on record. Never reveals whether the ID is registered."""
    limit(request, "portal_link", 60, 900)
    code = body.employee_code.strip().upper()
    emp = db.scalar(select(Employee).where(func.upper(Employee.employee_code) == code))
    reg = None
    if emp is not None:
        reg = db.scalar(select(Registration).join(Event, Event.id == Registration.event_id)
                        .where(Registration.employee_id == emp.id, Registration.status == RegStatus.REGISTERED,
                               Event.status.not_in((S.ARCHIVED, S.DRAFT)))
                        .order_by(Registration.event_id.desc()).limit(1))
    if emp is not None and emp.email and reg is not None:
        # At most one link per employee per 10 minutes, however often the button is pressed.
        slot = utcnow().strftime("%Y%m%d%H") + str(utcnow().minute // 10)
        enqueue(db, key=f"login_link:{reg.event_id}:{emp.id}:{slot}", template="login_link", to_email=emp.email,
                event_id=reg.event_id, employee_id=emp.id)
        audit(db, "portal.link_requested", actor_type="employee", actor_id=emp.id, actor_label=emp.email, ip=client_ip(request))
        db.commit()
        return {"message": GENERIC_LINK_MSG, "email_masked": mask_email(emp.email)}
    return {"message": GENERIC_LINK_MSG}


@router.post("/logout")
def logout(request: Request, response: Response, ctx: EmployeeContext = Depends(current_employee), db: Session = Depends(get_db)):
    clear_session(db, request, response, "employee")
    db.commit()
    return {"ok": True}


def _reg(db: Session, ctx: EmployeeContext) -> Registration | None:
    return db.scalar(select(Registration).where(Registration.event_id == ctx.event.id, Registration.employee_id == ctx.employee.id))


def _my_assignment(db: Session, event: Event, emp: Employee, reg: Registration | None) -> Assignment | None:
    if event.status not in RELEASED or reg is None or not reg.approved:
        return None
    return db.scalar(select(Assignment).where(Assignment.event_id == event.id, Assignment.version == event.assignment_version,
                                              Assignment.santa_employee_id == emp.id))


def _stage(event: Event, reg: Registration | None, has_assignment: bool) -> str:
    """Where this employee is in the journey, for the page to show the right screen."""
    if reg is None or reg.status != RegStatus.REGISTERED:
        return "not_registered"
    if reg.email_verified_at is None:
        return "confirm_email"
    if event.status == S.EVENT_COMPLETED:
        return "completed"
    if has_assignment:
        return "revealed"
    if event.status == S.ASSIGNMENTS_RELEASED:
        return "not_in_draw"
    return "waiting"


def _event_day(event: Event) -> str | None:
    """'today' on the exchange day, 'after' once it has passed (IST), else None."""
    if event.event_date is None or event.status not in RELEASED:
        return None
    today = ist_today()
    return "today" if today == event.event_date else "after" if today > event.event_date else None


def _my_santa(db: Session, event: Event, emp: Employee, reg: Registration | None) -> Assignment | None:
    """The assignment whose recipient is this employee, only once HR has revealed Santas."""
    if event.santas_revealed_at is None or event.status not in RELEASED or reg is None or not reg.approved:
        return None
    return db.scalar(select(Assignment).where(Assignment.event_id == event.id, Assignment.version == event.assignment_version,
                                              Assignment.recipient_employee_id == emp.id))


def _gift_desk(db: Session, event: Event) -> dict | None:
    """Exchange day only: how many gifts have reached the HR desk, as counts (never names)."""
    if _event_day(event) != "today":
        return None
    total, dropped = db.execute(select(func.count(Registration.id), func.count(Registration.gift_dropped_at))
                                .where(Registration.event_id == event.id, Registration.approved.is_(True))).one()
    return {"in": dropped, "total": total}


def _me(db: Session, ctx: EmployeeContext) -> dict:
    event, emp = ctx.event, ctx.employee
    reg = _reg(db, ctx)
    a = _my_assignment(db, event, emp, reg)
    fb = db.scalar(select(Feedback.id).where(Feedback.event_id == event.id, Feedback.employee_id == emp.id))
    news = db.scalars(select(Announcement).where(Announcement.event_id == event.id, Announcement.published.is_(True))
                      .order_by(Announcement.created_at.desc()).limit(10))
    return {
        "employee": {"name": emp.name, "first_name": emp.name.split(" ")[0].title(), "department": emp.department,
                     "employee_code": emp.employee_code, "email_masked": mask_email(emp.email)},
        "event_day": _event_day(event),
        "santa_revealed": _my_santa(db, event, emp, reg) is not None,
        "chat": chat_state(event) if reg and reg.approved else "off",
        "wall": bool(reg and reg.approved and wall_open(event)),
        "gift_desk": _gift_desk(db, event) if reg and reg.approved else None,
        "event": {"name": event.name, "status": event.status, "event_date": event.event_date, "event_time": event.event_time,
                  "registration_end": event.registration_end, "assignment_release_at": event.assignment_release_at,
                  "gift_budget": event.gift_budget, "venue": event.venue, "instructions": event.instructions,
                  "released_at": event.released_at},
        "stage": _stage(event, reg, a is not None),
        "registration_open": registration_is_open(event),
        "can_edit_wishes": bool(reg and reg.status == RegStatus.REGISTERED and event.status in WISHES_EDITABLE),
        "can_withdraw": bool(reg and reg.status == RegStatus.REGISTERED and registration_is_open(event)),
        "registration": None if reg is None else {
            "status": reg.status, "registered_at": reg.registered_at, "confirmed": reg.email_verified_at is not None,
            "gift_preference": reg.gift_preference, "interests": reg.interests, "avoid": reg.avoid, "wishlist": reg.wishlist,
            "wishlist_links": reg.wishlist_links or [],
            "has_image": bool(reg.gift_image_type), "gift_ready": reg.gift_ready_at is not None,
            "gift_dropped": reg.gift_dropped_at is not None,
        },
        "assignment_available": a is not None,
        "feedback_open": event.status in RELEASED and bool(reg and reg.approved),
        "feedback_submitted": fb is not None,
        "announcements": [{"id": n.id, "title": n.title, "body": n.body, "created_at": n.created_at} for n in news],
        "csrf_token": ctx.session.csrf_token,
    }


@router.get("/me")
def me(ctx: EmployeeContext = Depends(current_employee), db: Session = Depends(get_db)):
    return _me(db, ctx)


@router.get("/assignment")
def my_assignment(request: Request, ctx: EmployeeContext = Depends(current_employee), db: Session = Depends(get_db)):
    """The Golden Gift: only the signed-in Santa's own recipient, only after release."""
    reg = _reg(db, ctx)
    a = _my_assignment(db, ctx.event, ctx.employee, reg)
    if a is None:
        raise HTTPException(404, "Your Secret Santa match is not ready yet.")
    r = db.get(Employee, a.recipient_employee_id)
    rreg = db.scalar(select(Registration).where(Registration.event_id == ctx.event.id, Registration.employee_id == r.id))
    audit(db, "assignment.self_viewed", entity="event", entity_id=ctx.event.id, **ctx.audit_kwargs)
    db.commit()
    return {
        "recipient_name": r.name, "recipient_department": r.department, "recipient_designation": r.designation,
        "gift_preference": rreg.gift_preference if rreg else None, "interests": rreg.interests if rreg else None,
        "wishlist": rreg.wishlist if rreg else None, "avoid": rreg.avoid if rreg else None,
        "wishlist_links": (rreg.wishlist_links or []) if rreg else [],
        "has_image": bool(rreg and rreg.gift_image_type),
    }


@router.get("/my-santa")
def my_santa(ctx: EmployeeContext = Depends(current_employee), db: Session = Depends(get_db)):
    """Who was my Secret Santa: only after HR turns the reveal on, and only the employee's own."""
    a = _my_santa(db, ctx.event, ctx.employee, _reg(db, ctx))
    if a is None:
        raise HTTPException(404, "Secret Santas have not been revealed yet.")
    s = db.get(Employee, a.santa_employee_id)
    audit(db, "santa.self_revealed", entity="event", entity_id=ctx.event.id, **ctx.audit_kwargs)
    db.commit()
    return {"santa_name": s.name, "santa_department": s.department, "santa_designation": s.designation}


@router.get("/assignment/image")
def my_assignment_image(ctx: EmployeeContext = Depends(current_employee), db: Session = Depends(get_db)):
    a = _my_assignment(db, ctx.event, ctx.employee, _reg(db, ctx))
    if a is None:
        raise HTTPException(404, "Not available.")
    row = db.execute(select(Registration.gift_image, Registration.gift_image_type)
                     .where(Registration.event_id == ctx.event.id, Registration.employee_id == a.recipient_employee_id)).first()
    if row is None or not row[0]:
        raise HTTPException(404, "No picture.")
    return Response(row[0], media_type=row[1], headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"})


@router.get("/my-image")
def my_image(ctx: EmployeeContext = Depends(current_employee), db: Session = Depends(get_db)):
    row = db.execute(select(Registration.gift_image, Registration.gift_image_type)
                     .where(Registration.event_id == ctx.event.id, Registration.employee_id == ctx.employee.id)).first()
    if row is None or not row[0]:
        raise HTTPException(404, "No picture.")
    return Response(row[0], media_type=row[1], headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"})


class WishesIn(BaseModel):
    gift_preference: str | None = Field(None, max_length=500)
    interests: str | None = Field(None, max_length=2000)
    avoid: str | None = Field(None, max_length=2000)
    wishlist: str | None = Field(None, max_length=2000)
    wishlist_links: list[str] | None = Field(None, max_length=3)
    gift_image: str | None = Field(None, max_length=2_000_000)
    remove_image: bool = False


@router.put("/wishes")
def update_wishes(body: WishesIn, ctx: EmployeeContext = Depends(current_employee), db: Session = Depends(get_db)):
    event = db.scalar(select(Event).where(Event.id == ctx.event.id).with_for_update())
    reg = _reg(db, ctx)
    if reg is None or reg.status != RegStatus.REGISTERED or event.status not in WISHES_EDITABLE:
        raise HTTPException(409, "Your wishes can no longer be changed: the draw has been sent out.")
    image = decode_image(body.gift_image)
    try:
        links = clean_links(body.wishlist_links)
    except LinkError as e:
        raise HTTPException(422, str(e)) from e
    for k in ("gift_preference", "interests", "avoid", "wishlist"):
        setattr(reg, k, (getattr(body, k) or "").strip() or None)
    reg.wishlist_links = links
    if image:
        reg.gift_image, reg.gift_image_type = image
    elif body.remove_image:
        reg.gift_image, reg.gift_image_type = None, None
    audit(db, "registration.wishes_updated", entity="registration", entity_id=reg.id, **ctx.audit_kwargs)
    db.commit()
    return _me(db, ctx)


@router.post("/withdraw")
def withdraw(ctx: EmployeeContext = Depends(current_employee), db: Session = Depends(get_db)):
    event = db.scalar(select(Event).where(Event.id == ctx.event.id).with_for_update())
    reg = _reg(db, ctx)
    if not registration_is_open(event):
        raise HTTPException(409, "Registration has closed. Please contact HR to withdraw.")
    if reg is None or reg.status != RegStatus.REGISTERED:
        raise HTTPException(409, "You are not registered.")
    reg.status = RegStatus.WITHDRAWN
    reg.withdrawn_at = utcnow()
    reg.approved = False
    audit(db, "registration.withdrawn", entity="registration", entity_id=reg.id, **ctx.audit_kwargs)
    db.commit()
    return _me(db, ctx)


class GiftReadyIn(BaseModel):
    ready: bool


@router.post("/gift-ready")
def gift_ready(body: GiftReadyIn, ctx: EmployeeContext = Depends(current_employee), db: Session = Depends(get_db)):
    reg = _reg(db, ctx)
    if _my_assignment(db, ctx.event, ctx.employee, reg) is None:
        raise HTTPException(409, "You can mark your gift once you have your match.")
    reg.gift_ready_at = utcnow() if body.ready else None
    audit(db, "gift.ready" if body.ready else "gift.not_ready", entity="registration", entity_id=reg.id, **ctx.audit_kwargs)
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
    if not _me(db, ctx)["feedback_open"]:
        raise HTTPException(409, "Feedback is not open yet.")
    fb = db.scalar(select(Feedback).where(Feedback.event_id == ctx.event.id, Feedback.employee_id == ctx.employee.id))
    if fb is None:
        fb = Feedback(event_id=ctx.event.id, employee_id=ctx.employee.id)
        db.add(fb)
    for k, v in body.model_dump().items():
        setattr(fb, k, v.strip() if isinstance(v, str) else v)
    db.commit()
    return _me(db, ctx)
