"""Anonymous Santa chat: a Santa and their recipient can exchange short notes without the recipient
learning who the Santa is.

Rules:
- Off until HR switches it on; open only while the draw is out (read-only once the event is completed).
- Each employee has at most two threads: as a Santa (with their recipient) and as a recipient (with
  their anonymous Santa). Threads follow the current draw, so a re-match closes the old pair.
- The API never returns the other person's identity in the recipient thread.
- Abuse controls: length limit, a per-sender limit counted in the database (office staff share one
  public IP, so an IP limit would throttle everyone), "report" on received messages, and HR can hide
  any message. HR moderation shows the message only, never who wrote it or to whom.
"""

import re
from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from app.api.v1.common import get_event
from app.database import get_db
from app.deps import AdminContext, EmployeeContext, current_employee, hr_admin
from app.models import Assignment, ChatMessage, Event, EventStatus as S, Registration, utcnow
from app.services.audit import audit

router = APIRouter(tags=["santa chat"])

MAX_PER_WINDOW = 20
WINDOW = timedelta(minutes=10)
MAX_PER_THREAD = 300
HIDDEN_TEXT = "This message was removed by HR."


def _approved(db: Session, ctx: EmployeeContext) -> bool:
    reg = db.scalar(select(Registration).where(Registration.event_id == ctx.event.id, Registration.employee_id == ctx.employee.id))
    return bool(reg and reg.approved)


def chat_state(event: Event) -> str:
    """off | open | closed (read-only after the event)."""
    if not event.chat_enabled or event.status not in (S.ASSIGNMENTS_RELEASED, S.EVENT_COMPLETED):
        return "off"
    return "open" if event.status == S.ASSIGNMENTS_RELEASED else "closed"


def _pair(db: Session, event: Event, emp_id: int, role: str) -> Assignment | None:
    col = Assignment.santa_employee_id if role == "santa" else Assignment.recipient_employee_id
    return db.scalar(select(Assignment).where(Assignment.event_id == event.id, Assignment.version == event.assignment_version, col == emp_id))


def _thread_query(event_id: int, a: Assignment):
    return select(ChatMessage).where(ChatMessage.event_id == event_id, ChatMessage.santa_employee_id == a.santa_employee_id,
                                     ChatMessage.recipient_employee_id == a.recipient_employee_id)


def _msg_out(m: ChatMessage, my_role: str) -> dict:
    return {"id": m.id, "mine": m.sender_role == my_role, "body": HIDDEN_TEXT if m.hidden_at else m.body,
            "hidden": m.hidden_at is not None, "reported": m.reported_at is not None, "created_at": m.created_at}


def _threads(db: Session, ctx: EmployeeContext) -> dict:
    state = chat_state(ctx.event)
    out = {"state": state, "threads": []}
    if state == "off" or not _approved(db, ctx):
        out["state"] = "off"
        return out
    for role in ("santa", "recipient"):
        a = _pair(db, ctx.event, ctx.employee.id, role)
        if a is None:
            continue
        msgs = db.scalars(_thread_query(ctx.event.id, a).order_by(ChatMessage.created_at, ChatMessage.id)).all()
        out["threads"].append({"role": role, "messages": [_msg_out(m, role) for m in msgs]})
    return out


@router.get("/portal/chat")
def my_chat(ctx: EmployeeContext = Depends(current_employee), db: Session = Depends(get_db)):
    return _threads(db, ctx)


class ChatIn(BaseModel):
    role: str = Field(pattern="^(santa|recipient)$")
    body: str = Field(min_length=1, max_length=500)


@router.post("/portal/chat")
def send_chat(body: ChatIn, ctx: EmployeeContext = Depends(current_employee), db: Session = Depends(get_db)):
    text = re.sub(r"\n{3,}", "\n\n", "\n".join(line.strip() for line in body.body.strip().splitlines()))
    if not text:
        raise HTTPException(422, "Write a message first.")
    if chat_state(ctx.event) != "open" or not _approved(db, ctx):
        raise HTTPException(409, "The Santa chat is not open.")
    a = _pair(db, ctx.event, ctx.employee.id, body.role)
    if a is None:
        raise HTTPException(404, "There is no one to chat with here.")
    me = ctx.employee.id
    sent_recently = db.scalar(select(func.count(ChatMessage.id)).where(
        ChatMessage.event_id == ctx.event.id, ChatMessage.created_at > utcnow() - WINDOW,
        or_(and_(ChatMessage.sender_role == "santa", ChatMessage.santa_employee_id == me),
            and_(ChatMessage.sender_role == "recipient", ChatMessage.recipient_employee_id == me))))
    if sent_recently >= MAX_PER_WINDOW:
        raise HTTPException(429, "You are sending messages very quickly. Please wait a few minutes.")
    in_thread = db.scalar(select(func.count()).select_from(_thread_query(ctx.event.id, a).subquery()))
    if in_thread >= MAX_PER_THREAD:
        raise HTTPException(409, "This chat is full.")
    db.add(ChatMessage(event_id=ctx.event.id, santa_employee_id=a.santa_employee_id, recipient_employee_id=a.recipient_employee_id,
                       sender_role=body.role, body=text))
    db.commit()
    return _threads(db, ctx)


@router.post("/portal/chat/{message_id}/report")
def report_chat(message_id: int, ctx: EmployeeContext = Depends(current_employee), db: Session = Depends(get_db)):
    """Flag a message you received for HR. Only messages in your own threads, written by the other person."""
    m = db.get(ChatMessage, message_id)
    me = ctx.employee.id
    received = m is not None and m.event_id == ctx.event.id and (
        (m.sender_role == "santa" and m.recipient_employee_id == me) or (m.sender_role == "recipient" and m.santa_employee_id == me))
    if not received or chat_state(ctx.event) == "off":
        raise HTTPException(404, "Message not found.")
    if m.reported_at is None:
        m.reported_at = utcnow()
        audit(db, "chat.reported", entity="chat_message", entity_id=m.id, **ctx.audit_kwargs)
        db.commit()
    return _threads(db, ctx)


# ---------- HR ----------

class ChatToggleIn(BaseModel):
    enabled: bool


@router.post("/events/{event_id}/chat")
def toggle_chat(event_id: int, body: ChatToggleIn, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    e = get_event(db, event_id, lock=True)
    e.chat_enabled = body.enabled
    audit(db, "chat.enabled" if body.enabled else "chat.disabled", entity="event", entity_id=e.id, **ctx.audit_kwargs)
    db.commit()
    return chat_overview(db, e)


def chat_overview(db: Session, e: Event) -> dict:
    base = select(ChatMessage).where(ChatMessage.event_id == e.id)
    count = lambda q: db.scalar(select(func.count()).select_from(q.subquery()))  # noqa: E731
    reported = db.scalars(base.where(ChatMessage.reported_at.is_not(None)).order_by(ChatMessage.reported_at.desc()).limit(200)).all()
    return {
        "enabled": e.chat_enabled, "state": chat_state(e),
        "messages": count(base), "threads": db.scalar(select(func.count()).select_from(
            select(ChatMessage.santa_employee_id, ChatMessage.recipient_employee_id).where(ChatMessage.event_id == e.id).distinct().subquery())),
        "hidden": count(base.where(ChatMessage.hidden_at.is_not(None))),
        # No names: moderation needs the words, not who is whose Santa.
        "reported": [{"id": m.id, "body": m.body, "from": "Santa" if m.sender_role == "santa" else "Recipient",
                      "created_at": m.created_at, "reported_at": m.reported_at, "hidden": m.hidden_at is not None} for m in reported],
    }


@router.get("/events/{event_id}/chat")
def chat_admin(event_id: int, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    return chat_overview(db, get_event(db, event_id))


class HideIn(BaseModel):
    hidden: bool


@router.post("/events/{event_id}/chat/{message_id}/hide")
def hide_chat(event_id: int, message_id: int, body: HideIn, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    e = get_event(db, event_id)
    m = db.get(ChatMessage, message_id)
    if m is None or m.event_id != e.id:
        raise HTTPException(404, "Message not found.")
    m.hidden_at, m.hidden_by = (utcnow(), ctx.user.id) if body.hidden else (None, None)
    audit(db, "chat.hidden" if body.hidden else "chat.unhidden", entity="chat_message", entity_id=m.id, **ctx.audit_kwargs)
    db.commit()
    return chat_overview(db, e)
