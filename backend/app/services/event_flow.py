"""Event lifecycle, participant validation, assignment generation/release and email campaigns."""

from dataclasses import dataclass, field
from datetime import datetime

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.models import (
    Assignment,
    EmailJob,
    EmailStatus,
    Employee,
    Event,
    EventStatus as S,
    PairExclusion,
    Registration,
    RegStatus,
    ScheduledCampaign,
    as_utc,
    utcnow,
)
from app.services.allocation import (
    AllocationError,
    Exclusions,
    Participant,
    exclusion_set,
    generate_assignments,
    minimum_participants,
    repair_after_withdrawal,
    validate_assignments,
)
from app.services.eligibility import ineligibility_reasons, is_eligible
from app.services.email.service import enqueue


class FlowError(ValueError):
    """A business rule blocked the requested action."""


# action -> (allowed from states, target state)
TRANSITIONS: dict[str, tuple[tuple[str, ...], str]] = {
    "approve": ((S.DRAFT,), S.APPROVED),
    "unapprove": ((S.APPROVED,), S.DRAFT),
    "open_registration": ((S.APPROVED, S.REGISTRATION_CLOSED), S.REGISTRATION_OPEN),
    "close_registration": ((S.REGISTRATION_OPEN,), S.REGISTRATION_CLOSED),
    "approve_participants": ((S.REGISTRATION_CLOSED,), S.PARTICIPANTS_APPROVED),
    "revoke_participants": ((S.PARTICIPANTS_APPROVED,), S.REGISTRATION_CLOSED),
    "generate_assignments": ((S.PARTICIPANTS_APPROVED, S.ASSIGNMENTS_GENERATED), S.ASSIGNMENTS_GENERATED),
    "discard_assignments": ((S.ASSIGNMENTS_GENERATED,), S.PARTICIPANTS_APPROVED),
    "release_assignments": ((S.ASSIGNMENTS_GENERATED,), S.ASSIGNMENTS_RELEASED),
    "complete": ((S.ASSIGNMENTS_RELEASED,), S.EVENT_COMPLETED),
    "archive": ((S.EVENT_COMPLETED,), S.ARCHIVED),
}

EDITABLE_STATES = (S.DRAFT, S.APPROVED, S.REGISTRATION_OPEN, S.REGISTRATION_CLOSED)
# Fields that would change who is eligible or how allocation works: locked once participants are approved.
ALLOCATION_FIELDS = {"eligible_locations", "active_statuses", "allow_mutual_pairs", "avoid_same_department",
                     "require_separate_approver",
                     "require_email_verification", "require_master_match", "allowed_email_domains"}


def check_transition(event: Event, action: str) -> str:
    allowed, target = TRANSITIONS[action]
    if event.status not in allowed:
        raise FlowError(f"Cannot {action.replace('_', ' ')} while the event is {event.status}.")
    return target


def registration_is_open(event: Event, now: datetime | None = None) -> bool:
    now = now or utcnow()
    if event.status != S.REGISTRATION_OPEN:
        return False
    start, end = as_utc(event.registration_start), as_utc(event.registration_end)
    if start and now < start:
        return False
    if end and now > end:
        return False
    return True


# ---------------------------------------------------------------- invitations


def ensure_registration(db: Session, event: Event, employee: Employee) -> Registration:
    reg = db.scalar(select(Registration).where(Registration.event_id == event.id, Registration.employee_id == employee.id))
    if reg is None:
        reg = Registration(event_id=event.id, employee_id=employee.id, status=RegStatus.INVITED)
        db.add(reg)
        db.flush()
    return reg


def send_invitations(db: Session, event: Event, *, resend: bool = False, employee_ids: list[int] | None = None) -> dict:
    if event.status != S.REGISTRATION_OPEN:
        raise FlowError("Open registration before sending invitations.")
    q = select(Employee)
    if employee_ids:
        q = q.where(Employee.id.in_(employee_ids))
    queued = skipped = 0
    stamp = utcnow().strftime("%Y%m%d%H%M%S")
    for emp in db.scalars(q):
        if not is_eligible(emp, event):
            continue
        reg = ensure_registration(db, event, emp)
        if reg.status in (RegStatus.REGISTERED, RegStatus.WITHDRAWN) and not employee_ids:
            skipped += 1
            continue
        key = f"invitation:{event.id}:{emp.id}" + (f":resend:{stamp}" if resend else "")
        if enqueue(db, key=key, template="invitation", to_email=emp.email, event_id=event.id, employee_id=emp.id):
            reg.invited_at = utcnow()
            queued += 1
        else:
            skipped += 1
    return {"queued": queued, "skipped": skipped}


def _participants_query(event: Event):
    return (
        select(Registration)
        .where(Registration.event_id == event.id, Registration.status == RegStatus.REGISTERED, Registration.approved.is_(True))
    )


def send_campaign(db: Session, event: Event, campaign: str, run_key: str) -> dict:
    """Bulk campaigns. run_key makes each run idempotent (e.g. scheduled campaign id)."""
    queued = 0
    if campaign == "registration_reminder":
        if not registration_is_open(event):
            raise FlowError("Registration is not open.")
        regs = db.scalars(
            select(Registration).where(Registration.event_id == event.id, Registration.status == RegStatus.INVITED)
        )
        for reg in regs:
            emp = reg.employee
            if not is_eligible(emp, event):
                continue
            queued += enqueue(db, key=f"registration_reminder:{event.id}:{emp.id}:{run_key}", template="registration_reminder",
                              to_email=emp.email, event_id=event.id, employee_id=emp.id)
    elif campaign in ("gift_reminder", "final_reminder", "celebration", "feedback_request"):
        if event.status not in (S.ASSIGNMENTS_RELEASED, S.EVENT_COMPLETED):
            raise FlowError("Reminders go out only after assignments are released.")
        for reg in db.scalars(_participants_query(event)):
            emp = reg.employee
            queued += enqueue(db, key=f"{campaign}:{event.id}:{emp.id}:{run_key}", template=campaign,
                              to_email=emp.email, event_id=event.id, employee_id=emp.id)
    elif campaign == "invitations":
        return send_invitations(db, event)
    elif campaign == "close_registration":
        if event.status == S.REGISTRATION_OPEN:
            event.status = S.REGISTRATION_CLOSED
        return {"queued": 0, "status": event.status}
    else:
        raise FlowError(f"Unknown campaign {campaign}.")
    return {"queued": queued}


CAMPAIGNS = {
    "invitations": "Send invitations to eligible employees not yet invited",
    "registration_reminder": "Remind invited employees who have not registered",
    "close_registration": "Close registration",
    "gift_reminder": "Gift preparation reminder to participants",
    "final_reminder": "Final reminder to participants",
    "celebration": "Event-day email to participants",
    "feedback_request": "Feedback request to participants",
}


def run_due_campaigns(db: Session) -> list[dict]:
    out = []
    due = db.scalars(
        select(ScheduledCampaign)
        .where(ScheduledCampaign.status == "scheduled", ScheduledCampaign.run_at <= utcnow())
        .order_by(ScheduledCampaign.run_at)
        .with_for_update(skip_locked=True)
    ).all()
    for sc in due:
        event = db.get(Event, sc.event_id)
        try:
            result = send_campaign(db, event, sc.campaign, run_key=f"sched{sc.id}")
            sc.status, sc.result = "done", str(result)[:1000]
        except FlowError as e:
            sc.status, sc.result = "failed", str(e)[:1000]
        sc.executed_at = utcnow()
        out.append({"id": sc.id, "campaign": sc.campaign, "status": sc.status, "result": sc.result})
    db.commit()
    return out


# ---------------------------------------------------------------- participants


@dataclass
class ValidationReport:
    eligible_employees: int = 0
    invited: int = 0
    registered: int = 0
    withdrawn: int = 0
    unverified: list[dict] = field(default_factory=list)
    ineligible_registrations: list[dict] = field(default_factory=list)
    duplicate_emails: list[str] = field(default_factory=list)
    final_participants: int = 0
    minimum_required: int = 2
    blocking: list[str] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return not self.blocking


def validate_participants(db: Session, event: Event) -> ValidationReport:
    r = ValidationReport(minimum_required=minimum_participants(event.allow_mutual_pairs))
    employees = list(db.scalars(select(Employee)))
    r.eligible_employees = sum(1 for e in employees if is_eligible(e, event))
    regs = list(db.scalars(select(Registration).where(Registration.event_id == event.id)))
    r.invited = sum(1 for g in regs if g.invited_at is not None)
    r.withdrawn = sum(1 for g in regs if g.status == RegStatus.WITHDRAWN)
    registered = [g for g in regs if g.status == RegStatus.REGISTERED]
    r.registered = len(registered)
    valid = []
    seen_emails: dict[str, int] = {}
    for g in registered:
        if not counts_as_participant(event, g):
            r.unverified.append({"registration_id": g.id, "employee_code": g.employee.employee_code, "name": g.employee.name})
            continue
        reasons = ineligibility_reasons(g.employee, event)
        if reasons:
            r.ineligible_registrations.append(
                {"registration_id": g.id, "employee_code": g.employee.employee_code, "name": g.employee.name, "reasons": reasons}
            )
            continue
        email = (g.employee.email or "").lower()
        seen_emails[email] = seen_emails.get(email, 0) + 1
        valid.append(g)
    r.duplicate_emails = [e for e, c in seen_emails.items() if c > 1]
    r.final_participants = len(valid)
    if r.ineligible_registrations:
        r.blocking.append(f"{len(r.ineligible_registrations)} registered employee(s) are no longer eligible; mark them ineligible first.")
    if r.duplicate_emails:
        r.blocking.append("Two or more participants share an email address.")
    if r.final_participants < r.minimum_required:
        r.blocking.append(f"At least {r.minimum_required} valid participants are required (have {r.final_participants}).")
    return r


def remind_unconfirmed(db: Session, event: Event, run_key: str) -> int:
    """Email everyone who registered but has not clicked their confirmation link. Once per run_key."""
    if not event.require_email_verification:
        return 0
    regs = db.scalars(select(Registration).where(Registration.event_id == event.id, Registration.status == RegStatus.REGISTERED,
                                                 Registration.email_verified_at.is_(None))).all()
    n = 0
    for g in regs:
        if g.employee.email:
            n += enqueue(db, key=f"confirmation_reminder:{event.id}:{g.employee_id}:{run_key}", template="confirmation_reminder",
                         to_email=g.employee.email, event_id=event.id, employee_id=g.employee_id)
    return n


def counts_as_participant(event: Event, reg: Registration) -> bool:
    """Registered, and (when required) the email address has been confirmed."""
    if reg.status != RegStatus.REGISTERED:
        return False
    return reg.email_verified_at is not None or not event.require_email_verification


def mark_ineligible_registrations(db: Session, event: Event) -> int:
    count = 0
    for g in db.scalars(select(Registration).where(Registration.event_id == event.id, Registration.status == RegStatus.REGISTERED)):
        if ineligibility_reasons(g.employee, event):
            g.status = RegStatus.INELIGIBLE
            g.approved = False
            count += 1
    db.flush()
    return count


def approve_participants(db: Session, event: Event) -> ValidationReport:
    target = check_transition(event, "approve_participants")
    report = validate_participants(db, event)
    if not report.ok:
        raise FlowError(" ".join(report.blocking))
    for g in db.scalars(select(Registration).where(Registration.event_id == event.id)):
        g.approved = counts_as_participant(event, g) and not ineligibility_reasons(g.employee, event)
    event.status = target
    event.participants_approved_at = utcnow()
    db.flush()  # sessions do not autoflush; later queries in this transaction must see the flags
    return report


def revoke_participants(db: Session, event: Event) -> None:
    event.status = check_transition(event, "revoke_participants")
    event.participants_approved_at = None
    for g in db.scalars(select(Registration).where(Registration.event_id == event.id)):
        g.approved = False


# ---------------------------------------------------------------- assignments


def approved_participants(db: Session, event: Event) -> list[Registration]:
    return list(db.scalars(_participants_query(event)))


def event_exclusions(db: Session, event: Event) -> Exclusions:
    return exclusion_set(db.execute(select(PairExclusion.employee_low_id, PairExclusion.employee_high_id)
                                    .where(PairExclusion.event_id == event.id)).all())


def withdraw_after_draw(db: Session, event: Event, employee_id: int) -> dict:
    """Take one participant out after the draw, re-matching as few colleagues as possible.

    Before release only the draft changes, and the draw needs approving again. After release the
    one or two Santas whose match changed get a new assignment email. Returns how many changed,
    and whether one of them had already handed in a gift (meant for the old person).
    """
    if event.status not in (S.ASSIGNMENTS_GENERATED, S.ASSIGNMENTS_RELEASED):
        raise FlowError("Use this only after the draw. Before the draw, withdraw the employee from Registrations.")
    reg = db.scalar(select(Registration).where(Registration.event_id == event.id, Registration.employee_id == employee_id))
    if reg is None or not reg.approved or reg.status != RegStatus.REGISTERED:
        raise FlowError("This employee is not in the draw.")
    rows = list(db.scalars(select(Assignment).where(Assignment.event_id == event.id, Assignment.version == event.assignment_version)))
    mapping = {a.santa_employee_id: a.recipient_employee_id for a in rows}
    people = [Participant(id=g.employee_id, department=g.employee.department) for g in approved_participants(db, event)]
    try:
        new = repair_after_withdrawal(people, mapping, employee_id, allow_mutual_pairs=event.allow_mutual_pairs,
                                      avoid_same_department=event.avoid_same_department, excluded=event_exclusions(db, event))
    except AllocationError as e:
        raise FlowError(str(e)) from e
    changed = [s for s, r in new.items() if mapping.get(s) != r]
    by_santa = {a.santa_employee_id: a for a in rows}
    # Remove the leaver's row and the changed rows first (frees the unique recipient slots), then add the new ones.
    for s in [employee_id, *changed]:
        db.delete(by_santa[s])
    db.flush()
    for s in changed:
        db.add(Assignment(event_id=event.id, version=event.assignment_version, santa_employee_id=s, recipient_employee_id=new[s]))
    reg.status, reg.withdrawn_at, reg.approved = RegStatus.WITHDRAWN, utcnow(), False
    gift_was_dropped = False
    for s in changed:
        sreg = db.scalar(select(Registration).where(Registration.event_id == event.id, Registration.employee_id == s))
        gift_was_dropped = gift_was_dropped or sreg.gift_dropped_at is not None
        sreg.gift_ready_at, sreg.gift_dropped_at = None, None  # their gift was for someone else
    emails = 0
    if event.status == S.ASSIGNMENTS_GENERATED:
        event.assignments_approved_by, event.assignments_approved_at = None, None
    else:
        for s in changed:
            emp = db.get(Employee, s)
            emails += enqueue(db, key=f"assignment:{event.id}:{s}:v{event.assignment_version}:repair:{employee_id}",
                              template="assignment", to_email=emp.email, event_id=event.id, employee_id=s,
                              context={"version": event.assignment_version, "changed": True})
    db.flush()
    return {"changed": len(changed), "emails": emails, "gift_was_dropped": gift_was_dropped,
            "needs_approval": event.status == S.ASSIGNMENTS_GENERATED}


def generate(db: Session, event: Event, admin_id: int | None = None) -> dict:
    target = check_transition(event, "generate_assignments")
    regs = approved_participants(db, event)
    people = [Participant(id=g.employee_id, department=g.employee.department) for g in regs]
    try:
        mapping = generate_assignments(
            people, allow_mutual_pairs=event.allow_mutual_pairs, avoid_same_department=event.avoid_same_department,
            excluded=event_exclusions(db, event),
        )
    except AllocationError as e:
        raise FlowError(str(e)) from e
    # Unreleased drafts are replaced, not kept: only released versions need history.
    if event.status == S.ASSIGNMENTS_GENERATED:
        db.execute(delete(Assignment).where(Assignment.event_id == event.id, Assignment.version == event.assignment_version))
        version = event.assignment_version
    else:
        version = event.assignment_version + 1
    for santa, recipient in mapping.items():
        db.add(Assignment(event_id=event.id, version=version, santa_employee_id=santa, recipient_employee_id=recipient))
    event.assignment_version = version
    event.status = target
    event.assignments_generated_by = admin_id
    event.assignments_approved_by = None
    event.assignments_approved_at = None
    db.flush()
    return {"version": version, "count": len(mapping)}


def assignment_validation(db: Session, event: Event) -> dict:
    if event.assignment_version == 0:
        return {"version": 0, "count": 0, "participants": 0, "valid": False, "problems": ["No assignments generated."]}
    rows = list(db.scalars(select(Assignment).where(Assignment.event_id == event.id, Assignment.version == event.assignment_version)))
    regs = approved_participants(db, event)
    people = [Participant(id=g.employee_id, department=g.employee.department) for g in regs]
    mapping = {a.santa_employee_id: a.recipient_employee_id for a in rows}
    problems = validate_assignments(
        people, mapping, allow_mutual_pairs=event.allow_mutual_pairs, avoid_same_department=event.avoid_same_department,
        excluded=event_exclusions(db, event),
    )
    if len(rows) != len(mapping):
        problems.append("Duplicate Santa rows found.")
    return {
        "version": event.assignment_version,
        "count": len(rows),
        "participants": len(people),
        "valid": not problems,
        "problems": problems,
        "self_assignments": sum(1 for s, r in mapping.items() if s == r),
        "duplicate_recipients": len(mapping) - len(set(mapping.values())),
        "approved_by": event.assignments_approved_by,
        "approved_at": event.assignments_approved_at,
    }


def approve_release(db: Session, event: Event, admin_id: int) -> None:
    if event.status != S.ASSIGNMENTS_GENERATED:
        raise FlowError("Generate assignments before approving release.")
    v = assignment_validation(db, event)
    if not v["valid"]:
        raise FlowError("Assignments failed validation: " + "; ".join(v["problems"]))
    if event.require_separate_approver and event.assignments_generated_by == admin_id:
        raise FlowError("A different HR admin must approve the draw. The person who generated it cannot approve it.")
    event.assignments_approved_by = admin_id
    event.assignments_approved_at = utcnow()


def discard(db: Session, event: Event) -> None:
    event.status = check_transition(event, "discard_assignments")
    db.execute(delete(Assignment).where(Assignment.event_id == event.id, Assignment.version == event.assignment_version))
    event.assignment_version -= 1
    event.assignments_approved_by = None
    event.assignments_approved_at = None


def release(db: Session, event: Event) -> dict:
    target = check_transition(event, "release_assignments")
    if not event.assignments_approved_at:
        raise FlowError("An authorised HR user must approve the assignments before release.")
    v = assignment_validation(db, event)
    if not v["valid"]:
        raise FlowError("Assignments failed validation: " + "; ".join(v["problems"]))
    event.status = target
    event.released_at = utcnow()
    queued = 0
    for a in db.scalars(select(Assignment).where(Assignment.event_id == event.id, Assignment.version == event.assignment_version)):
        emp = db.get(Employee, a.santa_employee_id)
        queued += enqueue(
            db,
            key=f"assignment:{event.id}:{emp.id}:v{event.assignment_version}",
            template="assignment",
            to_email=emp.email,
            event_id=event.id,
            employee_id=emp.id,
            context={"version": event.assignment_version},
        )
    return {"queued": queued, "version": event.assignment_version}


def resend_assignment(db: Session, event: Event, employee_id: int) -> bool:
    """Authorised manual resend for one participant (e.g. email not received). New key, same version."""
    if event.status not in (S.ASSIGNMENTS_RELEASED, S.EVENT_COMPLETED):
        raise FlowError("Assignments are not released.")
    emp = db.get(Employee, employee_id)
    exists = db.scalar(select(Assignment.id).where(
        Assignment.event_id == event.id, Assignment.version == event.assignment_version, Assignment.santa_employee_id == employee_id))
    if emp is None or exists is None:
        raise FlowError("This employee has no current assignment.")
    n = db.scalar(select(func.count(EmailJob.id)).where(EmailJob.event_id == event.id, EmailJob.employee_id == employee_id,
                                                        EmailJob.template == "assignment"))
    return enqueue(db, key=f"assignment:{event.id}:{emp.id}:v{event.assignment_version}:resend{n}", template="assignment",
                   to_email=emp.email, event_id=event.id, employee_id=emp.id, context={"version": event.assignment_version})


def pending_assignment_jobs(db: Session, event: Event) -> int:
    return db.scalar(select(func.count(EmailJob.id)).where(
        EmailJob.event_id == event.id, EmailJob.template == "assignment", EmailJob.status.in_((EmailStatus.PENDING, EmailStatus.SENDING))
    )) or 0
