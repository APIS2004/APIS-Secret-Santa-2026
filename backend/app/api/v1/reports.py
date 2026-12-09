from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.api.v1.common import current_event_or_none, xlsx_response
from app.core.config import get_settings
from app.core.ratelimit import limit
from app.core.security import tokens_equal
from app.database import get_db
from app.deps import AdminContext, any_admin, hr_admin, super_admin
from app.models import AuditLog, EmailJob, EmailStatus, Employee, Feedback, Registration, RegStatus
from app.services.eligibility import is_eligible
from app.services.email.service import process_email_queue
from app.services.event_flow import assignment_validation, run_due_campaigns

router = APIRouter(tags=["reports"])


@router.get("/reports/dashboard")
def dashboard(event_id: int | None = None, ctx: AdminContext = Depends(any_admin), db: Session = Depends(get_db)):
    event = current_event_or_none(db, event_id)
    employees = list(db.scalars(select(Employee)))
    if event is None:
        return {"event": None, "employees_total": len(employees)}
    from app.api.v1.events import event_out

    eligible = [e for e in employees if is_eligible(e, event)]
    regs = list(db.scalars(select(Registration).where(Registration.event_id == event.id)))
    by_status: dict[str, int] = {}
    for r in regs:
        by_status[r.status] = by_status.get(r.status, 0) + 1
    registered = by_status.get(RegStatus.REGISTERED, 0)
    eligible_ids = {e.id for e in eligible}
    reg_ids = {r.employee_id for r in regs if r.status == RegStatus.REGISTERED}

    dept: dict[str, dict[str, int]] = {}
    for e in eligible:
        d = e.department or "Unassigned"
        row = dept.setdefault(d, {"eligible": 0, "registered": 0})
        row["eligible"] += 1
        row["registered"] += e.id in reg_ids
    trend: dict[str, int] = {}
    for r in regs:
        if r.status == RegStatus.REGISTERED and r.registered_at:
            day = r.registered_at.date().isoformat()
            trend[day] = trend.get(day, 0) + 1

    email_counts = dict(db.execute(select(EmailJob.status, func.count()).where(EmailJob.event_id == event.id)
                                   .group_by(EmailJob.status)).all())
    submitted = sum(v for k, v in email_counts.items() if k != EmailStatus.CANCELLED)
    accepted = email_counts.get(EmailStatus.ACCEPTED, 0)
    fb = list(db.scalars(select(Feedback).where(Feedback.event_id == event.id)))
    ratings = [f.rating for f in fb if f.rating]
    return {
        "event": event_out(event),
        "employees_total": len(employees),
        "eligible": len(eligible),
        "invited": sum(1 for r in regs if r.invited_at),
        "registered": registered,
        "pending": len(eligible_ids - {r.employee_id for r in regs if r.status != RegStatus.INVITED}),
        "withdrawn": by_status.get(RegStatus.WITHDRAWN, 0),
        "ineligible": by_status.get(RegStatus.INELIGIBLE, 0),
        "approved_participants": sum(1 for r in regs if r.approved),
        "participation_rate": round(registered / len(eligible) * 100, 1) if eligible else 0.0,
        "departments": [{"department": k, **v} for k, v in sorted(dept.items())],
        "registration_trend": [{"date": k, "count": v} for k, v in sorted(trend.items())],
        "emails": {"by_status": email_counts, "submitted": submitted, "accepted": accepted,
                   "failed": email_counts.get(EmailStatus.FAILED, 0),
                   "pending": email_counts.get(EmailStatus.PENDING, 0) + email_counts.get(EmailStatus.SENDING, 0),
                   "acceptance_rate": round(accepted / submitted * 100, 1) if submitted else 0.0},
        "assignments": assignment_validation(db, event),
        "feedback": {"responses": len(fb), "average_rating": round(sum(ratings) / len(ratings), 2) if ratings else None,
                     "exchanged": sum(1 for f in fb if f.exchanged_gift),
                     "participate_next_year": sum(1 for f in fb if f.participate_next_year)},
    }


@router.get("/reports/feedback")
def feedback_report(event_id: int | None = None, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    event = current_event_or_none(db, event_id)
    if event is None:
        return {"items": []}
    rows = db.scalars(select(Feedback).where(Feedback.event_id == event.id).order_by(Feedback.created_at))
    # Feedback is shown without names to encourage honesty.
    return {"items": [{"rating": f.rating, "exchanged_gift": f.exchanged_gift, "budget_ok": f.budget_ok,
                       "participate_next_year": f.participate_next_year, "comments": f.comments,
                       "created_at": f.created_at} for f in rows]}


@router.get("/reports/email.xlsx")
def email_report(event_id: int | None = None, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    event = current_event_or_none(db, event_id)
    stmt = select(EmailJob).order_by(EmailJob.id)
    if event:
        stmt = stmt.where(EmailJob.event_id == event.id)
    rows = [[j.id, j.template, j.to_email, j.status, j.attempts, str(j.sent_at or ""), j.last_error or ""]
            for j in db.scalars(stmt)]
    return xlsx_response("email_report.xlsx", "Emails", ["ID", "Template", "To", "Status", "Attempts", "Sent (UTC)", "Error"], rows)


@router.get("/audit-logs")
def audit_logs(action: str | None = None, limit_: int = Query(300, alias="limit"), ctx: AdminContext = Depends(super_admin),
               db: Session = Depends(get_db)):
    stmt = select(AuditLog).order_by(AuditLog.id.desc()).limit(min(limit_, 2000))
    if action:
        stmt = stmt.where(AuditLog.action.like(f"{action}%"))
    return [{"id": a.id, "created_at": a.created_at, "actor_type": a.actor_type, "actor": a.actor_label, "action": a.action,
             "entity": a.entity, "entity_id": a.entity_id, "details": a.details, "ip": a.ip} for a in db.scalars(stmt)]


# ------------------------------------------------------------------ scheduler trigger


@router.post("/internal/tick")
def tick(request: Request, db: Session = Depends(get_db)):
    """Run due campaigns and send queued email. For an external scheduler; needs X-Cron-Secret."""
    limit(request, "tick", 30, 60)
    secret = get_settings().cron_secret
    sent = request.headers.get("x-cron-secret", "")
    if not secret or not sent or not tokens_equal(sent, secret):
        raise HTTPException(403, "Forbidden.")
    campaigns = run_due_campaigns(db)
    emails = process_email_queue(db)
    return {"campaigns": campaigns, "emails": emails}
