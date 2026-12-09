"""The registration form employees open from the link HR emails. No login."""

import re

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.v1.common import decode_image, form_settings, ist
from app.core.ratelimit import limit
from app.database import get_db
from app.deps import client_ip
from app.models import Entry, FormSettings, as_utc, utcnow
from app.services.audit import audit

router = APIRouter(prefix="/public", tags=["public"])


def departments(s: FormSettings) -> list[str]:
    return [d.strip() for d in (s.departments or "").splitlines() if d.strip()]


def is_open(s: FormSettings) -> bool:
    return bool(s.is_open) and (s.closes_at is None or as_utc(s.closes_at) > utcnow())


@router.get("/form")
def form_info(db: Session = Depends(get_db)):
    s = form_settings(db)
    db.commit()
    return {
        "title": s.title,
        "open": is_open(s),
        "closes_at": as_utc(s.closes_at),
        "event_date": s.event_date,
        "gift_budget": s.gift_budget,
        "venue": s.venue,
        "note": s.note,
        "departments": departments(s),
        "email_domain": s.email_domain or None,
    }


class EntryIn(BaseModel):
    employee_code: str = Field(min_length=1, max_length=64)
    name: str = Field(min_length=2, max_length=200)
    email: EmailStr
    phone: str | None = Field(None, max_length=32)
    department: str = Field(min_length=1, max_length=120)
    designation: str | None = Field(None, max_length=120)
    gift_wish: str = Field(min_length=2, max_length=1000)
    interests: str | None = Field(None, max_length=1000)
    avoid: str | None = Field(None, max_length=1000)
    gift_link: str | None = Field(None, max_length=1000)
    gift_image: str | None = Field(None, max_length=2_000_000)
    website: str | None = None  # honeypot: humans never fill this


def clean(v: str | None) -> str | None:
    v = (v or "").strip()
    return v or None


def norm_code(v: str) -> str:
    return re.sub(r"\s+", "", v).upper()


def duplicate_message(existing: Entry, code: str) -> str:
    which = "employee ID" if existing.employee_code == code else "email address"
    return (f"This {which} is already registered (on {ist(existing.created_at)}). "
            "Each person can register only once. If something needs to change, please contact the HR team.")


@router.post("/entries")
def submit(body: EntryIn, request: Request, db: Session = Depends(get_db)):
    limit(request, "public_submit", 60, 600)
    if body.website:
        return {"ok": True}  # silently drop bots
    s = form_settings(db)
    if not is_open(s):
        raise HTTPException(409, "Registration is closed.")
    code, email = norm_code(body.employee_code), body.email.strip().lower()
    if not code:
        raise HTTPException(400, "Please enter your employee ID.")
    domain = (s.email_domain or "").strip().lower().lstrip("@")
    if domain and not email.endswith("@" + domain):
        raise HTTPException(400, f"Please use your official email address (@{domain}).")
    depts = departments(s)
    if depts and body.department.strip() not in depts:
        raise HTTPException(400, "Please choose your department from the list.")
    link = clean(body.gift_link)
    if link and not re.match(r"^https?://", link, re.I):
        link = "https://" + link
    image = decode_image(body.gift_image)

    existing = db.scalar(select(Entry).where(or_(Entry.employee_code == code, func.lower(Entry.email) == email)))
    if existing:
        raise HTTPException(409, duplicate_message(existing, code))
    entry = Entry(
        employee_code=code, name=" ".join(body.name.split()), email=email, phone=clean(body.phone),
        department=body.department.strip(), designation=clean(body.designation), gift_wish=body.gift_wish.strip(),
        interests=clean(body.interests), avoid=clean(body.avoid), gift_link=link, ip=client_ip(request),
    )
    if image:
        entry.gift_image, entry.gift_image_type = image
    db.add(entry)
    try:
        db.flush()
    except IntegrityError:
        # Two submissions at the same moment: the database's unique keys keep only one.
        db.rollback()
        existing = db.scalar(select(Entry).where(or_(Entry.employee_code == code, func.lower(Entry.email) == email)))
        raise HTTPException(409, duplicate_message(existing, code) if existing else "Already registered.") from None
    audit(db, "entry.submitted", actor_type="employee", actor_label=email, ip=client_ip(request),
          entity="entry", entity_id=entry.id)
    db.commit()
    return {"ok": True, "name": entry.name.split(" ")[0], "submitted_at": entry.created_at}
