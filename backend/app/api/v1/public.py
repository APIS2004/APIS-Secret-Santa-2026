"""Public self-registration through one shared link. Duplicate-safe by employee ID and email."""

import base64
import binascii
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.ratelimit import limit
from app.core.security import hash_token
from app.database import get_db
from app.deps import client_ip, create_session
from app.models import AccessToken, Employee, Event, EventStatus, Feedback, Registration, RegStatus, as_utc, utcnow
from app.services.audit import audit
from app.services.eligibility import ineligibility_reasons
from app.services.email.service import enqueue
from app.services.event_flow import registration_is_open
from app.services.links import LinkError, clean_links

router = APIRouter(prefix="/public", tags=["public registration"])

PUBLIC_STATES = (
    EventStatus.APPROVED, EventStatus.REGISTRATION_OPEN, EventStatus.REGISTRATION_CLOSED, EventStatus.PARTICIPANTS_APPROVED,
    EventStatus.ASSIGNMENTS_GENERATED, EventStatus.ASSIGNMENTS_RELEASED,
)


def _split(v: str | None) -> list[str]:
    return [x.strip() for x in (v or "").split(",") if x.strip()]


def public_event(db: Session) -> Event | None:
    return db.scalar(select(Event).where(Event.status.in_(PUBLIC_STATES)).order_by(Event.id.desc()).limit(1))


@router.get("/event")
def get_public_event(db: Session = Depends(get_db)):
    event = public_event(db)
    if event is None:
        return {"event": None}
    return {
        "event": {
            "name": event.name,
            "event_date": event.event_date,
            "registration_start": event.registration_start,
            "registration_end": event.registration_end,
            "assignment_release_at": event.assignment_release_at,
            "gift_budget": event.gift_budget,
            "venue": event.venue,
            "instructions": event.instructions,
            "status": event.status,
            "registration_open": registration_is_open(event),
            "allowed_email_domains": _split(event.allowed_email_domains),
            "departments": _split(event.departments),
            "locations": _split(event.eligible_locations),
            "require_email_verification": event.require_email_verification,
            "require_master_match": event.require_master_match,
            "event_time": event.event_time,
            "released_at": event.released_at,
            "registration_url": get_settings().registration_url,
        }
    }


def mask_email(email: str | None) -> str | None:
    if not email or "@" not in email:
        return None
    local, domain = email.split("@", 1)
    return f"{local[0]}{'*' * max(len(local) - 2, 1)}{local[-1] if len(local) > 1 else ''}@{domain}"


class LookupIn(BaseModel):
    employee_code: str = Field(min_length=1, max_length=64)


@router.post("/lookup")
def lookup(body: LookupIn, request: Request, db: Session = Depends(get_db)):
    """Step 1 of the form: find the employee in the HR master so the form can be prefilled.

    Anyone can call this without signing in, so it returns only what the person needs to recognise
    themselves: the first name and a masked email. Full name, department, designation and the HR
    reasons for not being eligible are never returned here (audit finding PRV-01).
    """
    limit(request, "public_lookup", 300, 600)  # office NAT: many employees share one address
    event = public_event(db)
    if event is None:
        raise HTTPException(409, "Registration is not open right now.")
    code = body.employee_code.strip().upper()
    emp = db.scalar(select(Employee).where(func.upper(Employee.employee_code) == code))
    if emp is None:
        return {"found": False, "require_master_match": event.require_master_match}
    reg = db.scalar(select(Registration).where(Registration.event_id == event.id, Registration.employee_id == emp.id))
    reasons = [r for r in ineligibility_reasons(emp, event) if r != "Missing email"]
    return {
        "found": True,
        "employee_code": emp.employee_code,
        "first_name": (emp.name or "").split()[0] if (emp.name or "").split() else "",
        "email_masked": mask_email(emp.email),
        "needs_email": not emp.email,
        "eligible": not reasons,
        "registration_status": reg.status if reg else None,
        "confirmed": bool(reg and reg.email_verified_at),
    }


def _ics_text(v: str) -> str:
    return v.replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\n", "\\n")


@router.get("/event.ics")
def event_calendar(db: Session = Depends(get_db)):
    """All-day calendar entry for the gift exchange (no time is guessed)."""
    event = public_event(db)
    if event is None or event.event_date is None:
        raise HTTPException(404, "No gift exchange date yet.")
    day = event.event_date
    desc = "Bring your wrapped gift, labelled with your colleague's name."
    if event.gift_budget:
        desc += f" Budget: {event.gift_budget}."
    lines = [
        "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//APIS India Limited//Secret Santa//EN", "CALSCALE:GREGORIAN",
        "BEGIN:VEVENT", f"UID:secret-santa-{event.id}@apisindia.com", f"DTSTAMP:{utcnow():%Y%m%dT%H%M%SZ}",
        f"DTSTART;VALUE=DATE:{day:%Y%m%d}", f"DTEND;VALUE=DATE:{day + timedelta(days=1):%Y%m%d}",
        f"SUMMARY:{_ics_text(event.name + ': gift exchange')}", f"DESCRIPTION:{_ics_text(desc)}",
    ]
    if event.venue:
        lines.append(f"LOCATION:{_ics_text(event.venue)}")
    lines += ["BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Secret Santa gift exchange tomorrow", "TRIGGER:-PT15H",
              "END:VALARM", "END:VEVENT", "END:VCALENDAR"]
    return Response("\r\n".join(lines) + "\r\n", media_type="text/calendar; charset=utf-8",
                    headers={"Content-Disposition": 'attachment; filename="secret-santa-gift-exchange.ics"'})


class SelfRegistrationIn(BaseModel):
    employee_code: str = Field(min_length=1, max_length=64)
    # Name, email and department come from the HR master. They are only needed when the master has no value.
    name: str | None = Field(None, max_length=200)
    email: EmailStr | None = None
    department: str | None = Field(None, max_length=120)
    designation: str | None = Field(None, max_length=120)
    location: str | None = Field(None, max_length=120)
    gift_preference: str | None = Field(None, max_length=500)
    interests: str | None = Field(None, max_length=2000)
    avoid: str | None = Field(None, max_length=2000)
    wishlist: str | None = Field(None, max_length=2000)
    wishlist_links: list[str] | None = Field(None, max_length=3)
    gift_image: str | None = Field(None, max_length=2_000_000)  # data URL, compressed in the browser
    consent: bool
    website: str | None = None  # honeypot: humans leave it empty


MAX_IMAGE_BYTES = 1_200_000
_IMAGE_MAGIC = ((b"\xff\xd8\xff", "image/jpeg"), (b"\x89PNG\r\n\x1a\n", "image/png"))


def decode_image(data_url: str | None) -> tuple[bytes, str] | None:
    """Accept a data URL holding a JPEG, PNG or WebP; trust the bytes, not the declared type."""
    if not data_url:
        return None
    try:
        payload = base64.b64decode(data_url.split(",", 1)[-1], validate=True)
    except (binascii.Error, ValueError) as e:
        raise HTTPException(400, "The photo could not be read. Please choose another picture.") from e
    if len(payload) > MAX_IMAGE_BYTES:
        raise HTTPException(400, "The photo is too large. Please choose a smaller picture.")
    for magic, mime in _IMAGE_MAGIC:
        if payload.startswith(magic):
            return payload, mime
    if payload[:4] == b"RIFF" and payload[8:12] == b"WEBP":
        return payload, "image/webp"
    raise HTTPException(400, "Please upload a JPG, PNG or WebP photo.")


def _clean(v: str | None) -> str | None:
    v = (v or "").strip()
    return v or None


@router.post("/register")
def self_register(body: SelfRegistrationIn, request: Request, db: Session = Depends(get_db)):
    limit(request, "public_register", 120, 600)  # office NAT: many employees share one IP
    if body.website:
        return {"status": "registered", "message": "Thank you."}  # silently drop bots
    image = decode_image(body.gift_image)
    try:
        links = clean_links(body.wishlist_links)
    except LinkError as e:
        raise HTTPException(422, str(e)) from e
    if not body.consent:
        raise HTTPException(400, "Please confirm that you want to take part.")
    current = public_event(db)
    event = db.scalar(select(Event).where(Event.id == current.id).with_for_update()) if current else None
    if event is None or not registration_is_open(event):
        raise HTTPException(409, "Registration is not open right now.")

    code = body.employee_code.strip().upper()
    by_code = db.scalar(select(Employee).where(func.upper(Employee.employee_code) == code))
    if by_code is None and event.require_master_match:
        raise HTTPException(409, "We could not find this employee ID in the HR records. Please contact HR.")
    typed = body.email.lower().strip() if body.email else None

    if by_code is not None and by_code.email:
        # The HR master is the source of truth: the confirmation goes to the address HR holds.
        if typed and typed != by_code.email.lower():
            raise HTTPException(409, "This employee ID is registered with a different email. Please check your details or contact HR.")
        email = by_code.email.lower()
    else:
        if not typed:
            raise HTTPException(400, "Please enter your email address.")
        email = typed
        if by_code is None:
            # Not in the master at all (open registration): official addresses only.
            domains = [d.lower() for d in _split(event.allowed_email_domains)]
            if domains and email.rsplit("@", 1)[-1] not in domains:
                raise HTTPException(400, f"Please use your official email address ({', '.join('@' + d for d in domains)}).")
        by_email = db.scalar(select(Employee).where(func.lower(Employee.email) == email))
        if by_email is not None and by_email.employee_code.upper() != code:
            raise HTTPException(409, "This email is already used with a different employee ID. Please check your details or contact HR.")

    locations = _split(event.eligible_locations)
    location = _clean(body.location) or (locations[0] if len(locations) == 1 else None)
    emp = by_code
    if emp is None:
        if not _clean(body.name) or len(body.name.strip()) < 2 or not _clean(body.department):
            raise HTTPException(400, "Please enter your full name and department.")
        emp = Employee(employee_code=code, name=body.name.strip(), email=email, department=body.department.strip(),
                       designation=_clean(body.designation), location=location, employment_status="Active", source="self",
                       email_source="employee")
        db.add(emp)
        db.flush()
    elif emp.source == "self":
        # Self-created records may be corrected by the employee; HR master records are never overwritten.
        if _clean(body.name):
            emp.name = body.name.strip()
        if _clean(body.department):
            emp.department = body.department.strip()
        emp.designation = _clean(body.designation) or emp.designation
        emp.location = location or emp.location
    elif not emp.email:
        emp.email = email
        emp.email_source = "employee"  # the master had no address: HR checks it on the Employees page

    if reasons := ineligibility_reasons(emp, event):
        db.rollback()
        raise HTTPException(409, "You are not eligible for this event (" + ", ".join(reasons).lower() + "). Please contact HR.")

    reg = db.scalar(select(Registration).where(Registration.event_id == event.id, Registration.employee_id == emp.id))
    stamp = utcnow().strftime("%Y%m%d%H%M%S%f")
    if reg is not None and reg.status in (RegStatus.REGISTERED, RegStatus.INELIGIBLE):
        # No duplicates: never create a second registration or overwrite the first.
        audit(db, "public.duplicate_attempt", actor_type="employee", actor_id=emp.id, actor_label=email, ip=client_ip(request),
              entity="registration", entity_id=reg.id)
        if reg.status == RegStatus.REGISTERED and reg.email_verified_at is None and event.require_email_verification:
            # Lost the confirmation email: send it again (at most once an hour).
            enqueue(db, key=f"registration_received:{event.id}:{emp.id}:resend:{utcnow():%Y%m%d%H}",
                    template="registration_received", to_email=emp.email or email, event_id=event.id, employee_id=emp.id)
            db.commit()
            return {"status": "already_registered",
                    "message": "You have already registered. We have sent your confirmation email again; please click the link in it."}
        db.commit()
        return {"status": "already_registered",
                "message": "You are already registered, so nothing was changed. To update your details, please contact the HR team."}

    if reg is None:
        reg = Registration(event_id=event.id, employee_id=emp.id, source="self")
        db.add(reg)
    reg.status = RegStatus.REGISTERED
    reg.registered_at = utcnow()
    reg.withdrawn_at = None
    reg.gift_preference = _clean(body.gift_preference)
    reg.interests = _clean(body.interests)
    reg.avoid = _clean(body.avoid)
    reg.wishlist = _clean(body.wishlist)
    reg.wishlist_links = links
    reg.gift_image, reg.gift_image_type = image if image else (None, None)
    reg.rules_accepted_at = utcnow()
    if not event.require_email_verification:
        reg.email_verified_at = utcnow()
    db.flush()
    template = "registration_received" if event.require_email_verification else "registration_confirmation"
    enqueue(db, key=f"{template}:{event.id}:{emp.id}:{stamp}", template=template, to_email=email,
            event_id=event.id, employee_id=emp.id)
    masked = mask_email(email)
    audit(db, "public.registered", actor_type="employee", actor_id=emp.id, actor_label=email, ip=client_ip(request),
          entity="registration", entity_id=reg.id, details={"code": code})
    db.commit()
    if event.require_email_verification:
        msg = f"Almost done! We have emailed {masked}. Click the link in it to confirm your place in the draw."
    else:
        msg = f"You are in! A confirmation email is on its way to {masked}."
    return {"status": "registered", "message": msg, "verification_required": event.require_email_verification,
            "email_masked": masked}


class TokenIn(BaseModel):
    token: str = Field(min_length=20, max_length=200)


def _token(db: Session, raw: str, purpose: str) -> AccessToken:
    tok = db.scalar(select(AccessToken).where(AccessToken.token_hash == hash_token(raw), AccessToken.purpose == purpose)
                    .with_for_update())
    if tok is None or as_utc(tok.expires_at) < utcnow():
        raise HTTPException(400, "This link is not valid or has expired.")
    return tok


@router.post("/confirm")
def confirm_registration(body: TokenIn, request: Request, response: Response, db: Session = Depends(get_db)):
    """One click from the email: proves the address belongs to the person who registered. Safe to click twice.

    Also signs the employee in to their personal page (the link reached their inbox).
    """
    limit(request, "public_confirm", 120, 300)
    tok = _token(db, body.token, "confirm")
    reg = db.scalar(select(Registration).where(Registration.event_id == tok.event_id, Registration.employee_id == tok.employee_id))
    event = db.get(Event, tok.event_id)
    if reg is None or reg.status != RegStatus.REGISTERED:
        raise HTTPException(409, "This registration is no longer active. Please contact the HR team.")
    first = reg.email_verified_at is None
    if first:
        reg.email_verified_at = utcnow()
        tok.used_at = utcnow()
        enqueue(db, key=f"registration_confirmation:{event.id}:{reg.employee_id}", template="registration_confirmation",
                to_email=reg.employee.email, event_id=event.id, employee_id=reg.employee_id)
        audit(db, "public.confirmed", actor_type="employee", actor_id=reg.employee_id, actor_label=reg.employee.email,
              ip=client_ip(request), entity="registration", entity_id=reg.id)
    create_session(db, response, request, kind="employee", employee_id=reg.employee_id, event_id=event.id)
    db.commit()
    return {"status": "confirmed" if first else "already_confirmed", "name": reg.employee.name.split(" ")[0],
            "event": {"name": event.name, "event_date": event.event_date, "assignment_release_at": event.assignment_release_at,
                      "gift_budget": event.gift_budget, "venue": event.venue}}


class FeedbackIn(TokenIn):
    rating: int | None = Field(None, ge=1, le=5)
    exchanged_gift: bool | None = None
    budget_ok: bool | None = None
    participate_next_year: bool | None = None
    comments: str | None = Field(None, max_length=3000)


@router.get("/feedback")
def feedback_info(token: str, db: Session = Depends(get_db)):
    tok = _token(db, token, "feedback")
    emp = db.get(Employee, tok.employee_id)
    event = db.get(Event, tok.event_id)
    done = db.scalar(select(Feedback.id).where(Feedback.event_id == tok.event_id, Feedback.employee_id == tok.employee_id))
    return {"name": emp.name.split(" ")[0], "event_name": event.name, "submitted": done is not None}


@router.post("/feedback")
def submit_feedback(body: FeedbackIn, request: Request, db: Session = Depends(get_db)):
    limit(request, "public_feedback", 60, 300)
    tok = _token(db, body.token, "feedback")
    fb = db.scalar(select(Feedback).where(Feedback.event_id == tok.event_id, Feedback.employee_id == tok.employee_id))
    if fb is None:
        fb = Feedback(event_id=tok.event_id, employee_id=tok.employee_id)
        db.add(fb)
    for k, v in body.model_dump(exclude={"token"}).items():
        setattr(fb, k, v.strip() if isinstance(v, str) else v)
    tok.used_at = tok.used_at or utcnow()
    db.commit()
    return {"ok": True}
