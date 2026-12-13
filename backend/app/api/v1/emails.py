from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, EmailStr
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.v1.common import current_event_or_none, get_event
from app.core.config import get_settings
from app.core.timefmt import fmt_datetime
from app.database import get_db
from app.deps import AdminContext, any_admin, hr_admin
from app.models import EmailJob, EmailStatus, ScheduledCampaign, as_utc, utcnow
from app.services.audit import audit
from app.services.email.service import SUBJECTS, enqueue, preview, process_email_queue, retry_failed
from app.services.event_flow import CAMPAIGNS, FlowError, send_campaign

router = APIRouter(tags=["emails"])


def job_out(j: EmailJob) -> dict:
    return {
        "id": j.id,
        "template": j.template,
        "to_email": j.to_email,
        "employee_id": j.employee_id,
        "status": j.status,
        "attempts": j.attempts,
        "next_attempt_at": j.next_attempt_at,
        "last_error": j.last_error,
        "sent_at": j.sent_at,
        "created_at": j.created_at,
    }


@router.get("/emails/jobs")
def list_jobs(event_id: int | None = None, status: str | None = None, template: str | None = None, limit: int = 500,
              ctx: AdminContext = Depends(any_admin), db: Session = Depends(get_db)):
    stmt = select(EmailJob).order_by(EmailJob.id.desc()).limit(min(limit, 2000))
    if event_id:
        stmt = stmt.where(EmailJob.event_id == event_id)
    if status:
        stmt = stmt.where(EmailJob.status == status)
    if template:
        stmt = stmt.where(EmailJob.template == template)
    return [job_out(j) for j in db.scalars(stmt)]


@router.get("/emails/stats")
def stats(event_id: int | None = None, ctx: AdminContext = Depends(any_admin), db: Session = Depends(get_db)):
    stmt = select(EmailJob.template, EmailJob.status, func.count()).group_by(EmailJob.template, EmailJob.status)
    if event_id:
        stmt = stmt.where(EmailJob.event_id == event_id)
    out: dict[str, dict[str, int]] = {}
    for template, status, n in db.execute(stmt):
        out.setdefault(template, {})[status] = n
    settings = get_settings()
    return {"by_template": out, "provider": settings.email_provider, "redirect_to": settings.email_redirect_to or None,
            "from_address": settings.email_from_address}


@router.get("/emails/templates")
def templates(ctx: AdminContext = Depends(any_admin)):
    return [{"key": k, "subject": v} for k, v in SUBJECTS.items()]


@router.get("/emails/templates/{key}/preview")
def template_preview(key: str, event_id: int | None = None, ctx: AdminContext = Depends(any_admin), db: Session = Depends(get_db)):
    if key not in SUBJECTS:
        raise HTTPException(404, "Unknown template.")
    return preview(db, key, current_event_or_none(db, event_id))


class TestEmailIn(BaseModel):
    to: EmailStr
    event_id: int | None = None


@router.post("/emails/test")
def send_test(body: TestEmailIn, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    event = current_event_or_none(db, body.event_id)
    key = f"test:{ctx.user.id}:{utcnow().strftime('%Y%m%d%H%M%S%f')}"
    enqueue(db, key=key, template="test", to_email=body.to.lower(), event_id=event.id if event else None)
    audit(db, "email.test_queued", details={"to": body.to}, **ctx.audit_kwargs)
    db.commit()
    result = process_email_queue(db)
    job = db.scalar(select(EmailJob).where(EmailJob.idempotency_key == key))
    return {"job": job_out(job), "queue": result}


class RetryIn(BaseModel):
    event_id: int | None = None
    include_assignment: bool = False


@router.post("/emails/retry")
def retry(body: RetryIn, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    n = retry_failed(db, body.event_id, include_assignment=body.include_assignment)
    audit(db, "email.retry_failed", details={"count": n, "include_assignment": body.include_assignment}, **ctx.audit_kwargs)
    db.commit()
    return {"requeued": n}


@router.post("/emails/jobs/{job_id}/cancel")
def cancel_job(job_id: int, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    j = db.get(EmailJob, job_id)
    if j is None:
        raise HTTPException(404, "Job not found.")
    if j.status != EmailStatus.PENDING:
        raise HTTPException(409, "Only pending jobs can be cancelled.")
    j.status = EmailStatus.CANCELLED
    j.last_error = f"Cancelled by {ctx.user.email}"
    audit(db, "email.cancelled", entity="email_job", entity_id=j.id, **ctx.audit_kwargs)
    db.commit()
    return job_out(j)


@router.post("/emails/process")
def process_now(ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    return process_email_queue(db)


# ------------------------------------------------------------------ campaigns


def campaign_out(c: ScheduledCampaign) -> dict:
    return {"id": c.id, "campaign": c.campaign, "label": CAMPAIGNS.get(c.campaign, c.campaign), "run_at": c.run_at,
            "run_at_ist": fmt_datetime(c.run_at), "status": c.status, "result": c.result, "executed_at": c.executed_at}


@router.get("/events/{event_id}/campaigns")
def list_campaigns(event_id: int, ctx: AdminContext = Depends(any_admin), db: Session = Depends(get_db)):
    rows = db.scalars(select(ScheduledCampaign).where(ScheduledCampaign.event_id == event_id).order_by(ScheduledCampaign.run_at))
    return {"items": [campaign_out(c) for c in rows], "available": CAMPAIGNS}


class CampaignIn(BaseModel):
    campaign: str
    run_at: datetime


@router.post("/events/{event_id}/campaigns")
def schedule_campaign(event_id: int, body: CampaignIn, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    event = get_event(db, event_id)
    if body.campaign not in CAMPAIGNS:
        raise HTTPException(400, "Unknown campaign.")
    run_at = as_utc(body.run_at)
    if run_at < utcnow():
        raise HTTPException(400, "Choose a time in the future.")
    c = ScheduledCampaign(event_id=event.id, campaign=body.campaign, run_at=run_at, created_by=ctx.user.id)
    db.add(c)
    db.flush()
    audit(db, "campaign.scheduled", entity="campaign", entity_id=c.id,
          details={"campaign": body.campaign, "run_at": run_at.isoformat()}, **ctx.audit_kwargs)
    db.commit()
    return campaign_out(c)


@router.post("/events/{event_id}/campaigns/{campaign_id}/cancel")
def cancel_campaign(event_id: int, campaign_id: int, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    c = db.get(ScheduledCampaign, campaign_id)
    if c is None or c.event_id != event_id:
        raise HTTPException(404, "Not found.")
    if c.status != "scheduled":
        raise HTTPException(409, "Only scheduled campaigns can be cancelled.")
    c.status = "cancelled"
    audit(db, "campaign.cancelled", entity="campaign", entity_id=c.id, **ctx.audit_kwargs)
    db.commit()
    return campaign_out(c)


class RunCampaignIn(BaseModel):
    campaign: str


@router.post("/events/{event_id}/campaigns/run-now")
def run_now(event_id: int, body: RunCampaignIn, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    event = get_event(db, event_id, lock=True)
    if body.campaign not in CAMPAIGNS:
        raise HTTPException(400, "Unknown campaign.")
    try:
        result = send_campaign(db, event, body.campaign, run_key=f"manual{utcnow().strftime('%Y%m%d%H%M%S')}")
    except FlowError as e:
        raise HTTPException(409, str(e)) from e
    audit(db, "campaign.run_now", entity="event", entity_id=event.id, details={"campaign": body.campaign, **result},
          **ctx.audit_kwargs)
    db.commit()
    return result
