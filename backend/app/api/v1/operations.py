"""Event operations for HR: readiness checklist, announcements and the gift register."""

from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.v1.common import get_event
from app.database import get_db
from app.deps import AdminContext, any_admin, hr_admin
from app.models import Announcement, Employee, Event, EventTask, Registration, RegStatus, TaskStatus, utcnow
from app.services.audit import audit

router = APIRouter(tags=["event operations"])

# A starting checklist for a ~100 person office Secret Santa: (category, title, days before the exchange).
# HR edits, removes or adds items; these are suggestions, not company policy.
DEFAULT_TASKS: list[tuple[str, str, int | None]] = [
    ("Setup", "Confirm budget, dates and venue with management", 12),
    ("Setup", "Import the employee master and fill in missing emails", 11),
    ("Setup", "Create the second HR admin who approves the draw", 11),
    ("Setup", "Send a test email to your own inbox", 11),
    ("Registration", "Share the registration link by email and on the office group", 10),
    ("Registration", "Put up the poster with the QR code at reception and the pantry", 10),
    ("Registration", "Remind employees who have not registered", 7),
    ("Registration", "Chase registrations that are not confirmed", 6),
    ("Draw", "Close registration and approve the participant list", 5),
    ("Draw", "Generate the draw (HR admin 1)", 5),
    ("Draw", "Approve and release the draw (HR admin 2)", 5),
    ("Draw", "Check every match email was delivered", 4),
    ("Gifts", "Set up the gift collection desk with name tags", 2),
    ("Gifts", "Send the gift reminder", 2),
    ("Gifts", "Record gifts dropped at the desk", 1),
    ("Gifts", "Keep two or three spare gifts for anyone left out", 1),
    ("Event day", "Book venue, decoration, music and cake", 3),
    ("Event day", "Plan the hand-out order and who hosts", 1),
    ("Event day", "Arrange photos for the internal newsletter", 1),
    ("After", "Send the feedback request", -1),
    ("After", "Share a thank-you note and photos", -2),
    ("After", "Archive the event and delete exported reports", -7),
]


def _task_out(t: EventTask) -> dict:
    today = date.today()
    return {"id": t.id, "title": t.title, "category": t.category, "owner": t.owner, "due_date": t.due_date,
            "status": t.status, "notes": t.notes, "sort": t.sort,
            "overdue": bool(t.due_date and t.due_date < today and t.status != TaskStatus.DONE)}


def _seed(db: Session, event: Event) -> None:
    for i, (cat, title, days) in enumerate(DEFAULT_TASKS):
        due = event.event_date - timedelta(days=days) if (event.event_date and days is not None) else None
        db.add(EventTask(event_id=event.id, title=title, category=cat, due_date=due, sort=i, owner="HR"))
    db.flush()


@router.get("/events/{event_id}/tasks")
def list_tasks(event_id: int, ctx: AdminContext = Depends(any_admin), db: Session = Depends(get_db)):
    event = get_event(db, event_id)
    tasks = list(db.scalars(select(EventTask).where(EventTask.event_id == event.id).order_by(EventTask.sort, EventTask.id)))
    if not tasks and ctx.user.role != "hr_viewer":
        _seed(db, event)
        db.commit()
        tasks = list(db.scalars(select(EventTask).where(EventTask.event_id == event.id).order_by(EventTask.sort, EventTask.id)))
    items = [_task_out(t) for t in tasks]
    done = sum(1 for t in items if t["status"] == TaskStatus.DONE)
    return {"items": items, "done": done, "total": len(items), "overdue": sum(1 for t in items if t["overdue"])}


class TaskIn(BaseModel):
    title: str | None = Field(None, min_length=2, max_length=200)
    category: str | None = Field(None, max_length=60)
    owner: str | None = Field(None, max_length=120)
    due_date: date | None = None
    status: str | None = None
    notes: str | None = Field(None, max_length=4000)


@router.post("/events/{event_id}/tasks")
def create_task(event_id: int, body: TaskIn, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    event = get_event(db, event_id)
    if not body.title:
        raise HTTPException(400, "Give the task a title.")
    last = db.scalar(select(EventTask.sort).where(EventTask.event_id == event.id).order_by(EventTask.sort.desc()).limit(1)) or 0
    t = EventTask(event_id=event.id, title=body.title.strip(), category=body.category, owner=body.owner,
                  due_date=body.due_date, notes=body.notes, sort=last + 1)
    db.add(t)
    db.flush()
    audit(db, "task.created", entity="task", entity_id=t.id, details={"title": t.title}, **ctx.audit_kwargs)
    db.commit()
    return _task_out(t)


@router.put("/events/{event_id}/tasks/{task_id}")
def update_task(event_id: int, task_id: int, body: TaskIn, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    t = db.get(EventTask, task_id)
    if t is None or t.event_id != event_id:
        raise HTTPException(404, "Task not found.")
    data = body.model_dump(exclude_unset=True)
    if "status" in data and data["status"] not in TaskStatus.ALL:
        raise HTTPException(400, "Unknown status.")
    for k, v in data.items():
        setattr(t, k, v.strip() if isinstance(v, str) else v)
    audit(db, "task.updated", entity="task", entity_id=t.id, details={"fields": sorted(data)}, **ctx.audit_kwargs)
    db.commit()
    return _task_out(t)


@router.delete("/events/{event_id}/tasks/{task_id}")
def delete_task(event_id: int, task_id: int, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    t = db.get(EventTask, task_id)
    if t is None or t.event_id != event_id:
        raise HTTPException(404, "Task not found.")
    audit(db, "task.deleted", entity="task", entity_id=t.id, details={"title": t.title}, **ctx.audit_kwargs)
    db.delete(t)
    db.commit()
    return {"ok": True}


# Announcements -------------------------------------------------------------------------------

class AnnouncementIn(BaseModel):
    title: str = Field(min_length=2, max_length=200)
    body: str | None = Field(None, max_length=4000)
    published: bool = True


def _ann_out(a: Announcement) -> dict:
    return {"id": a.id, "title": a.title, "body": a.body, "published": a.published, "created_at": a.created_at}


@router.get("/events/{event_id}/announcements")
def list_announcements(event_id: int, ctx: AdminContext = Depends(any_admin), db: Session = Depends(get_db)):
    get_event(db, event_id)
    rows = db.scalars(select(Announcement).where(Announcement.event_id == event_id).order_by(Announcement.created_at.desc()))
    return [_ann_out(a) for a in rows]


@router.post("/events/{event_id}/announcements")
def create_announcement(event_id: int, body: AnnouncementIn, ctx: AdminContext = Depends(hr_admin),
                        db: Session = Depends(get_db)):
    get_event(db, event_id)
    a = Announcement(event_id=event_id, title=body.title.strip(), body=(body.body or "").strip() or None,
                     published=body.published, created_by=ctx.user.id)
    db.add(a)
    db.flush()
    audit(db, "announcement.created", entity="announcement", entity_id=a.id, details={"title": a.title}, **ctx.audit_kwargs)
    db.commit()
    return _ann_out(a)


@router.put("/events/{event_id}/announcements/{ann_id}")
def update_announcement(event_id: int, ann_id: int, body: AnnouncementIn, ctx: AdminContext = Depends(hr_admin),
                        db: Session = Depends(get_db)):
    a = db.get(Announcement, ann_id)
    if a is None or a.event_id != event_id:
        raise HTTPException(404, "Announcement not found.")
    a.title, a.body, a.published = body.title.strip(), (body.body or "").strip() or None, body.published
    audit(db, "announcement.updated", entity="announcement", entity_id=a.id, **ctx.audit_kwargs)
    db.commit()
    return _ann_out(a)


@router.delete("/events/{event_id}/announcements/{ann_id}")
def delete_announcement(event_id: int, ann_id: int, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    a = db.get(Announcement, ann_id)
    if a is None or a.event_id != event_id:
        raise HTTPException(404, "Announcement not found.")
    audit(db, "announcement.deleted", entity="announcement", entity_id=a.id, details={"title": a.title}, **ctx.audit_kwargs)
    db.delete(a)
    db.commit()
    return {"ok": True}


# Gift register -------------------------------------------------------------------------------
# Lists each participant as a giver only. It never shows who gives to whom.

@router.get("/events/{event_id}/gifts")
def gift_register(event_id: int, ctx: AdminContext = Depends(any_admin), db: Session = Depends(get_db)):
    get_event(db, event_id)
    rows = db.execute(
        select(Registration, Employee).join(Employee, Employee.id == Registration.employee_id)
        .where(Registration.event_id == event_id, Registration.status == RegStatus.REGISTERED, Registration.approved.is_(True))
        .order_by(Employee.name)
    ).all()
    items = [{"employee_id": e.id, "employee_code": e.employee_code, "name": e.name, "department": e.department,
              "gift_ready": r.gift_ready_at is not None, "gift_ready_at": r.gift_ready_at,
              "gift_dropped": r.gift_dropped_at is not None, "gift_dropped_at": r.gift_dropped_at} for r, e in rows]
    return {"items": items, "total": len(items), "ready": sum(1 for i in items if i["gift_ready"]),
            "dropped": sum(1 for i in items if i["gift_dropped"])}


class DroppedIn(BaseModel):
    dropped: bool


@router.post("/events/{event_id}/gifts/{employee_id}")
def mark_dropped(event_id: int, employee_id: int, body: DroppedIn, ctx: AdminContext = Depends(hr_admin),
                 db: Session = Depends(get_db)):
    reg = db.scalar(select(Registration).where(Registration.event_id == event_id, Registration.employee_id == employee_id))
    if reg is None or not reg.approved:
        raise HTTPException(404, "Participant not found.")
    reg.gift_dropped_at = utcnow() if body.dropped else None
    if body.dropped and reg.gift_ready_at is None:
        reg.gift_ready_at = reg.gift_dropped_at
    audit(db, "gift.dropped" if body.dropped else "gift.drop_undone", entity="registration", entity_id=reg.id,
          **ctx.audit_kwargs)
    db.commit()
    return {"ok": True, "gift_dropped": body.dropped}
