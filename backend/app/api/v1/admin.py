"""HR portal: live list of entries, details, corrections, export, form settings."""

import io
import re
import zipfile
from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.api.v1.common import form_settings, ist, xlsx_response
from app.api.v1.public import departments, is_open, norm_code
from app.core.config import get_settings
from app.database import get_db
from app.deps import AdminContext, any_admin, hr_admin
from app.models import Entry, FormSettings, as_utc
from app.services.audit import audit

router = APIRouter(prefix="/admin", tags=["admin"])


def entry_out(e: Entry) -> dict:
    return {
        "id": e.id, "employee_code": e.employee_code, "name": e.name, "email": e.email, "phone": e.phone,
        "department": e.department, "designation": e.designation, "gift_wish": e.gift_wish,
        "interests": e.interests, "avoid": e.avoid, "gift_link": e.gift_link,
        "has_image": bool(e.gift_image_type), "created_at": e.created_at, "updated_at": e.updated_at,
    }


def settings_out(s: FormSettings) -> dict:
    return {
        "title": s.title, "is_open": s.is_open, "accepting": is_open(s), "closes_at": as_utc(s.closes_at),
        "event_date": s.event_date, "gift_budget": s.gift_budget, "venue": s.venue, "note": s.note,
        "departments": departments(s), "email_domain": s.email_domain or "",
        "form_url": get_settings().public_base_url.rstrip("/") + "/",
    }


def _get(db: Session, entry_id: int) -> Entry:
    e = db.get(Entry, entry_id)
    if e is None:
        raise HTTPException(404, "Entry not found.")
    return e


def _all(db: Session) -> list[Entry]:
    return list(db.scalars(select(Entry).order_by(Entry.created_at.desc(), Entry.id.desc())))


@router.get("/entries")
def list_entries(ctx: AdminContext = Depends(any_admin), db: Session = Depends(get_db)):
    s = form_settings(db)
    db.commit()
    return {"items": [entry_out(e) for e in _all(db)], "settings": settings_out(s)}


@router.get("/entries/{entry_id}/image")
def entry_image(entry_id: int, ctx: AdminContext = Depends(any_admin), db: Session = Depends(get_db)):
    e = _get(db, entry_id)
    data = db.scalar(select(Entry.gift_image).where(Entry.id == e.id))
    if not data or not e.gift_image_type:
        raise HTTPException(404, "No photo.")
    return Response(data, media_type=e.gift_image_type,
                    headers={"Cache-Control": "private, max-age=600", "Content-Disposition": "inline"})


class EntryEdit(BaseModel):
    employee_code: str | None = Field(None, min_length=1, max_length=64)
    name: str | None = Field(None, min_length=2, max_length=200)
    email: EmailStr | None = None
    phone: str | None = Field(None, max_length=32)
    department: str | None = Field(None, min_length=1, max_length=120)
    designation: str | None = Field(None, max_length=120)
    gift_wish: str | None = Field(None, min_length=2, max_length=1000)
    interests: str | None = Field(None, max_length=1000)
    avoid: str | None = Field(None, max_length=1000)
    gift_link: str | None = Field(None, max_length=1000)
    remove_image: bool = False


@router.patch("/entries/{entry_id}")
def edit_entry(entry_id: int, body: EntryEdit, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    e = _get(db, entry_id)
    data = body.model_dump(exclude_unset=True, exclude={"remove_image"})
    if "employee_code" in data:
        data["employee_code"] = norm_code(data["employee_code"])
    if "email" in data:
        data["email"] = data["email"].lower()
    clash = db.scalar(select(Entry.id).where(Entry.id != e.id, or_(
        Entry.employee_code == data.get("employee_code", e.employee_code),
        func.lower(Entry.email) == data.get("email", e.email))))
    if clash:
        raise HTTPException(409, "Another entry already has this employee ID or email.")
    changed = []
    for k, v in data.items():
        v = v.strip() if isinstance(v, str) else v
        if k in ("name", "employee_code", "email", "department", "gift_wish") and not v:
            continue
        v = v or None
        if v != getattr(e, k):
            setattr(e, k, v)
            changed.append(k)
    if body.remove_image and e.gift_image_type:
        e.gift_image, e.gift_image_type = None, None
        changed.append("photo removed")
    audit(db, "entry.edited", entity="entry", entity_id=e.id, details={"fields": changed}, **ctx.audit_kwargs)
    db.commit()
    return entry_out(e)


@router.delete("/entries/{entry_id}")
def delete_entry(entry_id: int, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    e = _get(db, entry_id)
    audit(db, "entry.deleted", entity="entry", entity_id=e.id,
          details={"employee_code": e.employee_code, "name": e.name, "email": e.email}, **ctx.audit_kwargs)
    db.delete(e)
    db.commit()
    return {"ok": True}


@router.get("/export.xlsx")
def export(ctx: AdminContext = Depends(any_admin), db: Session = Depends(get_db)):
    items = list(reversed(_all(db)))
    rows = [[i, ist(e.created_at), e.employee_code, e.name, e.email, e.phone, e.department, e.designation,
             e.gift_wish, e.interests, e.avoid, e.gift_link, "Yes" if e.gift_image_type else ""]
            for i, e in enumerate(items, 1)]
    head = ["#", "Registered (IST)", "Employee ID", "Name", "Email", "Phone", "Department", "Designation",
            "Would like", "Interests", "Please avoid", "Gift link", "Photo"]
    return xlsx_response(f"secret-santa-entries-{date.today():%Y-%m-%d}.xlsx", "Entries", head, rows)


@router.get("/photos.zip")
def photos(ctx: AdminContext = Depends(any_admin), db: Session = Depends(get_db)):
    buf = io.BytesIO()
    n = 0
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_STORED) as z:
        for e in db.scalars(select(Entry).where(Entry.gift_image_type.is_not(None)).order_by(Entry.id)):
            ext = {"image/jpeg": "jpg", "image/png": "png", "image/webp": "webp"}.get(e.gift_image_type, "img")
            safe = re.sub(r"[^A-Za-z0-9]+", "-", f"{e.employee_code} {e.name}").strip("-")
            z.writestr(f"{safe}.{ext}", e.gift_image)
            n += 1
    if n == 0:
        raise HTTPException(404, "No photos yet.")
    buf.seek(0)
    return StreamingResponse(buf, media_type="application/zip",
                             headers={"Content-Disposition": f'attachment; filename="secret-santa-photos-{date.today():%Y-%m-%d}.zip"'})


class SettingsIn(BaseModel):
    title: str | None = Field(None, min_length=2, max_length=200)
    is_open: bool | None = None
    closes_at: datetime | None = None
    event_date: date | None = None
    gift_budget: str | None = Field(None, max_length=100)
    venue: str | None = Field(None, max_length=200)
    note: str | None = Field(None, max_length=3000)
    departments: list[str] | None = None
    email_domain: str | None = Field(None, max_length=100)


@router.get("/settings")
def get_form_settings(ctx: AdminContext = Depends(any_admin), db: Session = Depends(get_db)):
    s = form_settings(db)
    db.commit()
    return settings_out(s)


@router.put("/settings")
def update_settings(body: SettingsIn, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    s = form_settings(db)
    data = body.model_dump(exclude_unset=True)
    if "departments" in data:
        seen: list[str] = []
        for d in data["departments"] or []:
            d = d.strip()[:120]
            if d and d not in seen:
                seen.append(d)
        data["departments"] = "\n".join(seen) or None
    if data.get("closes_at") is not None and data["closes_at"].tzinfo is not None:
        data["closes_at"] = data["closes_at"].astimezone(timezone.utc)  # store UTC on every database
    if "email_domain" in data:
        data["email_domain"] = (data["email_domain"] or "").strip().lower().lstrip("@") or None
    for k, v in data.items():
        if isinstance(v, str):
            v = v.strip() or (s.title if k == "title" else None)
        setattr(s, k, v)
    audit(db, "settings.updated", entity="form_settings", entity_id=s.id, details={"fields": sorted(data)},
          **ctx.audit_kwargs)
    db.commit()
    return settings_out(s)
