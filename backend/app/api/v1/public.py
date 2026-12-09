"""Public self-registration through one shared link. Duplicate-safe by employee ID and email."""

from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.ratelimit import limit
from app.database import get_db
from app.deps import client_ip
from app.models import Employee, Event, EventStatus, Registration, RegStatus, utcnow
from app.services.audit import audit
from app.services.eligibility import ineligibility_reasons
from app.services.email.service import enqueue
from app.services.event_flow import registration_is_open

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
        }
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
    name: str = Field(min_length=2, max_length=200)
    email: EmailStr
    department: str = Field(min_length=1, max_length=120)
    designation: str | None = Field(None, max_length=120)
    location: str | None = Field(None, max_length=120)
    gift_preference: str | None = Field(None, max_length=500)
    interests: str | None = Field(None, max_length=2000)
    avoid: str | None = Field(None, max_length=2000)
    wishlist: str | None = Field(None, max_length=2000)
    consent: bool
    website: str | None = None  # honeypot: humans leave it empty


def _clean(v: str | None) -> str | None:
    v = (v or "").strip()
    return v or None


@router.post("/register")
def self_register(body: SelfRegistrationIn, request: Request, db: Session = Depends(get_db)):
    limit(request, "public_register", 120, 600)  # office NAT: many employees share one IP
    if body.website:
        return {"status": "registered", "message": "Thank you."}  # silently drop bots
    if not body.consent:
        raise HTTPException(400, "Please confirm that you want to take part.")
    current = public_event(db)
    event = db.scalar(select(Event).where(Event.id == current.id).with_for_update()) if current else None
    if event is None or not registration_is_open(event):
        raise HTTPException(409, "Registration is not open right now.")

    email = body.email.lower().strip()
    code = body.employee_code.strip().upper()
    domains = [d.lower() for d in _split(event.allowed_email_domains)]
    if domains and email.rsplit("@", 1)[-1] not in domains:
        raise HTTPException(400, f"Please use your official email address ({', '.join('@' + d for d in domains)}).")

    by_code = db.scalar(select(Employee).where(func.upper(Employee.employee_code) == code))
    by_email = db.scalar(select(Employee).where(func.lower(Employee.email) == email))
    if by_email is not None and by_email.employee_code.upper() != code:
        raise HTTPException(409, "This email is already used with a different employee ID. Please check your details or contact HR.")
    if by_code is not None and by_code.email and by_code.email.lower() != email:
        raise HTTPException(409, "This employee ID is registered with a different email. Please check your details or contact HR.")
    if by_code is None and event.require_master_match:
        raise HTTPException(409, "We could not find this employee ID in the HR records. Please contact HR.")

    locations = _split(event.eligible_locations)
    location = _clean(body.location) or (locations[0] if len(locations) == 1 else None)
    emp = by_code
    if emp is None:
        emp = Employee(employee_code=code, name=body.name.strip(), email=email, department=body.department.strip(),
                       designation=_clean(body.designation), location=location, employment_status="Active", source="self")
        db.add(emp)
        db.flush()
    elif emp.source == "self":
        # Self-created records may be corrected by the employee; HR master records are never overwritten.
        emp.name, emp.department = body.name.strip(), body.department.strip()
        emp.designation = _clean(body.designation) or emp.designation
        emp.location = location or emp.location
    elif not emp.email:
        emp.email = email

    if reasons := ineligibility_reasons(emp, event):
        db.rollback()
        raise HTTPException(409, "You are not eligible for this event (" + ", ".join(reasons).lower() + "). Please contact HR.")

    reg = db.scalar(select(Registration).where(Registration.event_id == event.id, Registration.employee_id == emp.id))
    stamp = utcnow().strftime("%Y%m%d%H%M%S%f")
    if reg is not None and reg.status in (RegStatus.REGISTERED, RegStatus.INELIGIBLE):
        # No duplicates: never create a second registration. Send the owner a link to view or edit instead.
        enqueue(db, key=f"login_link:{event.id}:{emp.id}:{stamp}", template="login_link", to_email=email,
                event_id=event.id, employee_id=emp.id)
        audit(db, "public.duplicate_attempt", actor_type="employee", actor_id=emp.id, actor_label=email, ip=client_ip(request),
              entity="registration", entity_id=reg.id)
        db.commit()
        return {"status": "already_registered",
                "message": "You are already registered. We have emailed you a link to view or update your details."}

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
    db.flush()
    enqueue(db, key=f"registration_received:{event.id}:{emp.id}:{stamp}", template="registration_received", to_email=email,
            event_id=event.id, employee_id=emp.id)
    audit(db, "public.registered", actor_type="employee", actor_id=emp.id, actor_label=email, ip=client_ip(request),
          entity="registration", entity_id=reg.id, details={"code": code})
    db.commit()
    if event.require_email_verification:
        msg = "Almost done! Check your inbox and click the link to confirm your registration."
    else:
        msg = "You are registered! A confirmation email is on its way."
    return {"status": "registered", "message": msg, "verification_required": event.require_email_verification}
