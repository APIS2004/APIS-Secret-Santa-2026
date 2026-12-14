"""Email queue: enqueue idempotent jobs, render at send time, deliver with retries."""

import logging
from pathlib import Path
from datetime import timedelta

from jinja2 import Environment, FileSystemLoader, StrictUndefined, select_autoescape
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.core.security import hash_token, new_token
from app.core.timefmt import fmt_date, fmt_datetime
from app.models import (
    AccessToken,
    Assignment,
    EmailJob,
    EmailStatus,
    Employee,
    Event,
    EventStatus,
    Registration,
    utcnow,
)
from app.services.email.providers import EmailSendError, OutgoingEmail, get_provider

log = logging.getLogger("santa.email")

_TEMPLATE_DIR = Path(__file__).resolve().parents[2] / "email_templates"
_html_env = Environment(
    loader=FileSystemLoader(_TEMPLATE_DIR), autoescape=select_autoescape(["html"]), undefined=StrictUndefined
)
_text_env = Environment(loader=FileSystemLoader(_TEMPLATE_DIR), autoescape=False, undefined=StrictUndefined)

SUBJECTS = {
    "invitation": "You're invited: {event}",
    "registration_reminder": "Reminder: join {event} before registration closes",
    "registration_confirmation": "You are in the draw: {event}",
    "assignment": "Your {event} assignment is here!",
    "gift_reminder": "Gift reminder: {event}",
    "final_reminder": "Final reminder: {event} gift exchange",
    "test": "Test email: {event}",
    "registration_received": "Confirm your registration: {event}",
    "confirmation_reminder": "Reminder: confirm your place in {event}",
    "celebration": "Today is the day: {event}",
    "feedback_request": "How was {event}? Share your feedback",
    "hr_summary": "[HR] {event}: {title}",
    "login_link": "Your Secret Santa page: {event}",
}
# Templates that carry a personal single-use link: (token purpose, page it opens).
LINK_TEMPLATES = {
    "registration_received": ("confirm", "/confirm"),
    "confirmation_reminder": ("confirm", "/confirm"),
    "feedback_request": ("feedback", "/feedback"),
    # Personal page link: reusable until it expires, so it works from phone and desktop.
    "login_link": ("login", "/santa/open"),
    "registration_confirmation": ("login", "/santa/open"),
    "assignment": ("login", "/santa/open"),
    "gift_reminder": ("login", "/santa/open"),
    "final_reminder": ("login", "/santa/open"),
    "celebration": ("login", "/santa/open"),
}
RETRY_DELAYS = [timedelta(minutes=2), timedelta(minutes=10), timedelta(minutes=30)]
STUCK_AFTER = timedelta(minutes=10)


def enqueue(
    db: Session,
    *,
    key: str,
    template: str,
    to_email: str,
    event_id: int | None = None,
    employee_id: int | None = None,
    context: dict | None = None,
) -> bool:
    """Insert a job unless one with the same idempotency key exists. Returns True if created."""
    if template not in SUBJECTS:
        raise ValueError(f"Unknown email template {template}")
    if db.scalar(select(EmailJob.id).where(EmailJob.idempotency_key == key)) is not None:
        return False
    try:
        with db.begin_nested():
            db.add(
                EmailJob(
                    idempotency_key=key,
                    template=template,
                    to_email=to_email,
                    event_id=event_id,
                    employee_id=employee_id,
                    context=context or {},
                    status=EmailStatus.PENDING,
                    next_attempt_at=utcnow(),
                )
            )
    except IntegrityError:
        return False
    return True


def _event_context(event: Event | None, settings: Settings) -> dict:
    if event is None:
        return {"event_name": settings.app_name, "event_date": "", "gift_budget": "", "venue": "",
                "registration_end": "", "assignment_date": ""}
    return {
        "event_name": event.name,
        "event_date": fmt_date(event.event_date),
        "gift_budget": event.gift_budget or "",
        "venue": event.venue or "",
        "registration_end": fmt_datetime(event.registration_end),
        "assignment_date": fmt_date(event.assignment_date),
    }


def _mint_link(db: Session, job: EmailJob, settings: Settings) -> dict:
    purpose, page = LINK_TEMPLATES[job.template]
    raw = new_token()
    expires = utcnow() + timedelta(days=settings.invite_token_days)
    db.add(
        AccessToken(
            token_hash=hash_token(raw),
            purpose=purpose,
            event_id=job.event_id,
            employee_id=job.employee_id,
            expires_at=expires,
        )
    )
    return {
        "link": f"{settings.public_base_url.rstrip('/')}{page}?token={raw}",
        "link_expires": fmt_datetime(expires),
    }


class SkipJob(Exception):
    """Job should not be sent (state changed since it was queued)."""


def render_job(db: Session, job: EmailJob, settings: Settings) -> OutgoingEmail:
    event = db.get(Event, job.event_id) if job.event_id else None
    employee = db.get(Employee, job.employee_id) if job.employee_id else None
    ctx: dict = {**_event_context(event, settings), "reply_to": settings.email_reply_to}
    images: list[tuple[str, bytes, str]] = []
    ctx["name"] = employee.name if employee else ""
    ctx["register_url"] = f"{settings.public_base_url.rstrip('/')}/register"
    if job.template in ("invitation", "registration_reminder"):
        ctx["link"] = ctx["register_url"]
    ctx["portal_url"] = f"{settings.public_base_url.rstrip('/')}/admin"
    ctx["require_verification"] = bool(event.require_email_verification) if event else False
    ctx.update(job.context or {})

    if job.template in LINK_TEMPLATES:
        if employee is None or event is None:
            raise SkipJob("Link email without employee/event.")
        ctx.update(_mint_link(db, job, settings))

    if job.template == "assignment":
        version = (job.context or {}).get("version")
        if event is None or employee is None:
            raise SkipJob("Assignment email without employee/event.")
        if event.status not in (EventStatus.ASSIGNMENTS_RELEASED, EventStatus.EVENT_COMPLETED):
            raise SkipJob("Assignments are not released.")
        if version != event.assignment_version:
            raise SkipJob("Assignment version superseded.")
        a = db.scalar(
            select(Assignment).where(
                Assignment.event_id == event.id,
                Assignment.version == version,
                Assignment.santa_employee_id == employee.id,
            )
        )
        if a is None:
            raise SkipJob("No assignment for this participant.")
        recipient = db.get(Employee, a.recipient_employee_id)
        reg = db.scalar(
            select(Registration).where(Registration.event_id == event.id, Registration.employee_id == recipient.id)
        )
        ctx.update(
            recipient_name=recipient.name,
            recipient_department=recipient.department or "",
            recipient_wishlist=(reg.wishlist if reg else "") or "",
            recipient_links=(reg.wishlist_links if reg else None) or [],
            recipient_gift_preference=(reg.gift_preference if reg else "") or "",
            recipient_interests=(reg.interests if reg else "") or "",
            recipient_avoid=(reg.avoid if reg else "") or "",
            recipient_has_image=False,
        )
        if reg is not None and reg.gift_image_type:
            image = db.scalar(select(Registration.gift_image).where(Registration.id == reg.id))
            if image:
                images.append(("gift-image", image, reg.gift_image_type.split("/")[-1]))
                ctx["recipient_has_image"] = True

    ctx.setdefault("title", "")
    ctx.setdefault("lines", [])
    subject = SUBJECTS[job.template].format(event=ctx["event_name"], title=ctx["title"])
    ctx["subject"] = subject
    html = _html_env.get_template(f"{job.template}.html").render(**ctx)
    text = _text_env.get_template(f"{job.template}.txt").render(**ctx)

    to = job.to_email
    if settings.email_redirect_to:
        subject = f"[TEST for {to}] {subject}"
        to = settings.email_redirect_to
    return OutgoingEmail(to=to, subject=subject, html=html, text=text, idempotency_key=job.idempotency_key, images=images)


def preview(db: Session, template: str, event: Event | None) -> dict:
    """Render a template with sample values for HR preview. Never uses real assignment data."""
    settings = get_settings()
    ctx = {**_event_context(event, settings), "reply_to": settings.email_reply_to, "name": "Sample Employee",
           "link": f"{settings.public_base_url.rstrip('/')}/confirm?token=SAMPLE", "recipient_has_image": False,
           "register_url": f"{settings.public_base_url.rstrip('/')}/register", "link_expires": "(expiry date)",
           "recipient_name": "Sample Colleague",
           "recipient_department": "Sample Department", "recipient_wishlist": "Books, plants, coffee", "recipient_links": ["https://www.example.com/gift-idea"],
           "recipient_gift_preference": "Something for the desk", "recipient_interests": "Reading, cricket",
           "recipient_avoid": "No chocolates (allergy)", "require_verification": True,
           "portal_url": f"{settings.public_base_url.rstrip('/')}/admin", "title": "Registration closed", "lines": ["Registered: 42", "Eligible: 60"]}
    subject = SUBJECTS[template].format(event=ctx["event_name"], title=ctx["title"])
    ctx["subject"] = subject
    return {
        "subject": subject,
        "html": _html_env.get_template(f"{template}.html").render(**ctx),
        "text": _text_env.get_template(f"{template}.txt").render(**ctx),
    }


def recover_stuck_jobs(db: Session) -> int:
    """Jobs left in 'sending' after a crash. Assignment emails are failed (outcome unknown, never auto-resent)."""
    cutoff = utcnow() - STUCK_AFTER
    stuck = list(db.scalars(select(EmailJob).where(EmailJob.status == EmailStatus.SENDING, EmailJob.updated_at < cutoff)))
    for job in stuck:
        if job.template == "assignment":
            job.status = EmailStatus.FAILED
            job.last_error = "Interrupted while sending; delivery unknown. Check the inbox before resending."
        else:
            job.status = EmailStatus.PENDING
            job.next_attempt_at = utcnow()
    db.commit()
    return len(stuck)


def claim_jobs(db: Session, limit: int) -> list[int]:
    now = utcnow()
    q = (
        select(EmailJob.id)
        .where(EmailJob.status == EmailStatus.PENDING, EmailJob.next_attempt_at <= now)
        .order_by(EmailJob.id)
        .limit(limit)
        .with_for_update(skip_locked=True)
    )
    ids = list(db.scalars(q))
    if ids:
        db.execute(
            update(EmailJob)
            .where(EmailJob.id.in_(ids))
            .values(status=EmailStatus.SENDING, attempts=EmailJob.attempts + 1, updated_at=now)
        )
    db.commit()
    return ids


def send_job(db: Session, job_id: int, settings: Settings | None = None) -> str:
    settings = settings or get_settings()
    job = db.get(EmailJob, job_id)
    if job is None or job.status != EmailStatus.SENDING:
        return "skipped"
    try:
        mail = render_job(db, job, settings)
    except SkipJob as e:
        db.rollback()
        job = db.get(EmailJob, job_id)
        job.status = EmailStatus.CANCELLED
        job.last_error = str(e)
        db.commit()
        return "cancelled"
    # Persist any minted link token before sending so the link works when it arrives.
    db.commit()
    try:
        message_id = get_provider(settings).send(mail)
    except EmailSendError as e:
        job = db.get(EmailJob, job_id)
        job.last_error = str(e)[:1000]
        if e.permanent or job.attempts >= settings.email_max_attempts:
            job.status = EmailStatus.FAILED
        else:
            job.status = EmailStatus.PENDING
            delay = RETRY_DELAYS[min(job.attempts - 1, len(RETRY_DELAYS) - 1)]
            job.next_attempt_at = utcnow() + delay
        db.commit()
        log.warning("email job %s failed: %s", job_id, e)
        return job.status
    except Exception as e:  # unexpected: treat as transient but never loop forever
        job = db.get(EmailJob, job_id)
        job.last_error = f"Unexpected error: {type(e).__name__}"
        job.status = EmailStatus.FAILED if job.attempts >= settings.email_max_attempts else EmailStatus.PENDING
        job.next_attempt_at = utcnow() + RETRY_DELAYS[-1]
        db.commit()
        log.exception("email job %s unexpected failure", job_id)
        return job.status
    job = db.get(EmailJob, job_id)
    job.status = EmailStatus.ACCEPTED
    job.provider_message_id = message_id
    job.sent_at = utcnow()
    job.last_error = None
    db.commit()
    return EmailStatus.ACCEPTED


def process_email_queue(db: Session, limit: int | None = None) -> dict:
    settings = get_settings()
    recovered = recover_stuck_jobs(db)
    ids = claim_jobs(db, limit or settings.email_send_per_tick)
    results: dict[str, int] = {}
    for job_id in ids:
        status = send_job(db, job_id, settings)
        results[status] = results.get(status, 0) + 1
    return {"recovered": recovered, "processed": len(ids), "results": results}


def retry_failed(db: Session, event_id: int | None, include_assignment: bool = False) -> int:
    q = select(EmailJob).where(EmailJob.status == EmailStatus.FAILED)
    if event_id is not None:
        q = q.where(EmailJob.event_id == event_id)
    count = 0
    for job in db.scalars(q):
        if job.template == "assignment" and not include_assignment:
            continue
        job.status = EmailStatus.PENDING
        job.attempts = 0
        job.next_attempt_at = utcnow()
        count += 1
    return count

