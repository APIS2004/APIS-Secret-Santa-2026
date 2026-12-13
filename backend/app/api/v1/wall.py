"""Exchange-day thank-you wall.

Opens on the gift exchange day (IST) once the draw is out, and stays readable afterwards. Only approved
participants can read or post. Notes are signed with the writer's own name; the wall never shows who
gave to whom. Each person may post up to three notes and delete their own; HR can hide any note.
"""

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.v1.common import get_event
from app.api.v1.events import ist_today
from app.database import get_db
from app.deps import AdminContext, EmployeeContext, current_employee, hr_admin
from app.models import Employee, Event, EventStatus as S, Registration, WallNote, utcnow
from app.services.audit import audit

router = APIRouter(tags=["thank-you wall"])

MAX_NOTES = 3


def wall_open(event: Event) -> bool:
    return (event.status in (S.ASSIGNMENTS_RELEASED, S.EVENT_COMPLETED) and event.event_date is not None
            and ist_today() >= event.event_date)


def _participant(db: Session, ctx: EmployeeContext) -> bool:
    reg = db.scalar(select(Registration).where(Registration.event_id == ctx.event.id, Registration.employee_id == ctx.employee.id))
    return bool(reg and reg.approved)


def _wall(db: Session, ctx: EmployeeContext) -> dict:
    if not wall_open(ctx.event) or not _participant(db, ctx):
        return {"open": False, "notes": [], "can_post": False}
    rows = db.execute(select(WallNote, Employee.name, Employee.department).join(Employee, Employee.id == WallNote.employee_id)
                      .where(WallNote.event_id == ctx.event.id, WallNote.hidden_at.is_(None))
                      .order_by(WallNote.created_at.desc()).limit(300)).all()
    mine = sum(1 for n, *_ in rows if n.employee_id == ctx.employee.id)
    return {"open": True, "can_post": mine < MAX_NOTES, "notes": [
        {"id": n.id, "name": name.title(), "department": dept, "body": n.body, "created_at": n.created_at,
         "mine": n.employee_id == ctx.employee.id} for n, name, dept in rows]}


@router.get("/portal/wall")
def get_wall(ctx: EmployeeContext = Depends(current_employee), db: Session = Depends(get_db)):
    return _wall(db, ctx)


class NoteIn(BaseModel):
    body: str = Field(min_length=1, max_length=280)


@router.post("/portal/wall")
def post_note(body: NoteIn, ctx: EmployeeContext = Depends(current_employee), db: Session = Depends(get_db)):
    text = " ".join(body.body.split())
    if not text:
        raise HTTPException(422, "Write a note first.")
    if not wall_open(ctx.event) or not _participant(db, ctx):
        raise HTTPException(409, "The thank-you wall opens on the gift exchange day.")
    count = db.scalar(select(func.count(WallNote.id)).where(WallNote.event_id == ctx.event.id, WallNote.employee_id == ctx.employee.id))
    if count >= MAX_NOTES:
        raise HTTPException(409, f"You can post up to {MAX_NOTES} notes.")
    db.add(WallNote(event_id=ctx.event.id, employee_id=ctx.employee.id, body=text))
    audit(db, "wall.posted", entity="event", entity_id=ctx.event.id, **ctx.audit_kwargs)
    db.commit()
    return _wall(db, ctx)


@router.delete("/portal/wall/{note_id}")
def delete_note(note_id: int, ctx: EmployeeContext = Depends(current_employee), db: Session = Depends(get_db)):
    n = db.get(WallNote, note_id)
    if n is None or n.event_id != ctx.event.id or n.employee_id != ctx.employee.id:
        raise HTTPException(404, "Note not found.")
    db.delete(n)
    db.commit()
    return _wall(db, ctx)


# ---------- HR ----------

def _admin_wall(db: Session, e: Event) -> dict:
    rows = db.execute(select(WallNote, Employee.name).join(Employee, Employee.id == WallNote.employee_id)
                      .where(WallNote.event_id == e.id).order_by(WallNote.created_at.desc())).all()
    return {"open": wall_open(e), "notes": [{"id": n.id, "name": name, "body": n.body, "created_at": n.created_at,
                                             "hidden": n.hidden_at is not None} for n, name in rows]}


@router.get("/events/{event_id}/wall")
def admin_wall(event_id: int, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    return _admin_wall(db, get_event(db, event_id))


class HideIn(BaseModel):
    hidden: bool


@router.post("/events/{event_id}/wall/{note_id}/hide")
def hide_note(event_id: int, note_id: int, body: HideIn, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    e = get_event(db, event_id)
    n = db.get(WallNote, note_id)
    if n is None or n.event_id != e.id:
        raise HTTPException(404, "Note not found.")
    n.hidden_at, n.hidden_by = (utcnow(), ctx.user.id) if body.hidden else (None, None)
    audit(db, "wall.hidden" if body.hidden else "wall.unhidden", entity="wall_note", entity_id=n.id, **ctx.audit_kwargs)
    db.commit()
    return _admin_wall(db, e)
