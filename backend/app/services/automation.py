"""Date-driven event automation.

When HR arms automation, the system runs each step at the time configured on the event. The plan is
computed from the event's current settings on every tick, so changing a date moves the step. Each
step runs at most once (recorded in event.automation_done) and every email uses an idempotency key.

Arming is the HR approval for the whole schedule, including releasing assignments at
assignment_release_at. A failed check stops automation and emails HR instead of guessing.
"""

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.timefmt import IST, fmt_datetime
from app.models import AdminUser, Event, EventStatus as S, Registration, Role, as_utc, utcnow
from app.services.audit import audit
from app.services.email.service import enqueue
from app.services.event_flow import (
    FlowError,
    approve_participants,
    approve_release,
    generate,
    mark_ineligible_registrations,
    release,
    remind_unconfirmed,
    send_campaign,
    validate_participants,
)

ACTIVE = (S.APPROVED, S.REGISTRATION_OPEN, S.REGISTRATION_CLOSED, S.PARTICIPANTS_APPROVED, S.ASSIGNMENTS_GENERATED,
          S.ASSIGNMENTS_RELEASED)


def _at(d: date | None, hh: int, mm: int = 0, days: int = 0) -> datetime | None:
    if d is None:
        return None
    return datetime.combine(d - timedelta(days=days), time(hh, mm), tzinfo=IST)


@dataclass
class Step:
    key: str
    label: str
    at: datetime | None
    enabled: bool = True


def plan(event: Event) -> list[Step]:
    """The automation schedule derived from the event settings (times in IST)."""
    return [
        Step("open_registration", "Open registration", as_utc(event.registration_start)),
        Step("confirmation_reminder", "Remind people who have not confirmed their email (a day before close)",
             (as_utc(event.registration_end) - timedelta(hours=24)) if event.registration_end else None,
             event.require_email_verification),
        Step("close_registration", "Close registration and email HR a summary", as_utc(event.registration_end)),
        Step("release_assignments", "Approve participants, generate, validate and email assignments",
             as_utc(event.assignment_release_at)),
        Step("gift_reminder", f"Gift reminder ({event.gift_reminder_days} days before)",
             _at(event.event_date, 10, days=event.gift_reminder_days), event.send_gift_reminder),
        Step("final_reminder", "Final reminder (day before)", _at(event.event_date, 10, days=1), event.send_final_reminder),
        Step("celebration", "Event-day email", _at(event.event_date, 9), event.send_event_day_email),
        Step("feedback_request", "Feedback request and final HR report", _at(event.event_date, 17), event.send_feedback_request),
    ]


# Lifecycle order, used to tell which steps the event has already moved past.
ORDER = [S.DRAFT, S.APPROVED, S.REGISTRATION_OPEN, S.REGISTRATION_CLOSED, S.PARTICIPANTS_APPROVED,
         S.ASSIGNMENTS_GENERATED, S.ASSIGNMENTS_RELEASED, S.EVENT_COMPLETED, S.ARCHIVED]
# A step is behind the event once its status has reached this point (whoever moved it there).
PASSED_AT = {
    "open_registration": S.REGISTRATION_OPEN,
    "confirmation_reminder": S.REGISTRATION_CLOSED,
    "close_registration": S.REGISTRATION_CLOSED,
    "release_assignments": S.ASSIGNMENTS_RELEASED,
    "gift_reminder": S.EVENT_COMPLETED,
    "final_reminder": S.EVENT_COMPLETED,
    "celebration": S.EVENT_COMPLETED,
    "feedback_request": S.EVENT_COMPLETED,
}


def _reached(event: Event, status: str) -> bool:
    try:
        return ORDER.index(event.status) >= ORDER.index(status)
    except ValueError:
        return False


def plan_view(event: Event) -> list[dict]:
    """The schedule as HR should read it. A step the event has already moved past (for example because
    HR opened registration by hand) is shown as done by HR or not needed, never as still scheduled."""
    done = event.automation_done or {}
    out = []
    for st in plan(event):
        rec = done.get(st.key)
        if rec:
            state = rec.get("outcome", "done")
        elif _reached(event, PASSED_AT[st.key]):
            # Moved past by hand. Status changes are HR actions; reminders were simply not sent.
            state = "manual" if st.key in ("open_registration", "close_registration", "release_assignments") else "passed"
        elif not st.enabled:
            state = "off"
        elif st.at is None:
            state = "not_set"
        elif not event.automation_enabled:
            state = "paused"
        else:
            state = "scheduled"
        out.append({"key": st.key, "label": st.label, "at": st.at, "at_ist": fmt_datetime(st.at), "state": state,
                    "done_at": rec.get("at") if rec else None, "detail": rec.get("detail") if rec else None})
    return out


def validate_schedule(event: Event) -> list[str]:
    """Problems that must be fixed before automation can be armed."""
    p: list[str] = []
    rs, re_, ra = as_utc(event.registration_start), as_utc(event.registration_end), as_utc(event.assignment_release_at)
    if not re_:
        p.append("Set when registration closes.")
    if not ra:
        p.append("Set when assignments are emailed.")
    if not event.event_date:
        p.append("Set the gift exchange date.")
    if rs and re_ and re_ <= rs:
        p.append("Registration must close after it opens.")
    if re_ and ra and ra <= re_:
        p.append("Assignments must be emailed after registration closes.")
    if ra and event.event_date and ra >= _at(event.event_date, 0):
        p.append("Assignments must be emailed before the gift exchange day.")
    return p


def _mark(event: Event, key: str, outcome: str = "done", detail: str | None = None) -> None:
    done = dict(event.automation_done or {})
    done[key] = {"at": utcnow().isoformat(), "outcome": outcome, "detail": detail}
    event.automation_done = done  # reassign so the JSON change is persisted


def notify_hr(db: Session, event: Event, title: str, lines: list[str], key: str) -> int:
    admins = db.scalars(select(AdminUser).where(AdminUser.is_active.is_(True),
                                                AdminUser.role.in_((Role.SUPER_ADMIN, Role.HR_ADMIN))))
    n = 0
    for a in admins:
        n += enqueue(db, key=f"hr_summary:{event.id}:{key}:{a.id}", template="hr_summary", to_email=a.email,
                     event_id=event.id, context={"title": title, "lines": lines, "name": a.name})
    return n


def _summary_lines(db: Session, event: Event) -> list[str]:
    r = validate_participants(db, event)
    return [
        f"Eligible employees: {r.eligible_employees}",
        f"Registered: {r.registered}",
        f"Not yet confirmed by email (excluded): {len(r.unverified)}",
        f"Withdrawn: {r.withdrawn}",
        f"Final participants: {r.final_participants}",
    ]


def _halt(db: Session, event: Event, step: str, error: str) -> None:
    event.automation_enabled = False
    event.automation_error = f"{step}: {error}"
    _mark(event, step, "failed", error)
    audit(db, "automation.halted", entity="event", entity_id=event.id, details={"step": step, "error": error})
    notify_hr(db, event, "Automation stopped: action needed",
              [f"Step: {step}", f"Reason: {error}", "Fix the issue in the HR portal, then arm automation again."],
              key=f"halt:{step}:{utcnow().strftime('%Y%m%d%H%M')}")


def run_event(db: Session, event: Event, now: datetime | None = None) -> list[str]:
    """Advance one event as far as its schedule allows. Caller commits."""
    now = now or utcnow()
    ran: list[str] = []
    if not event.automation_enabled or event.status not in ACTIVE:
        return ran
    done = event.automation_done or {}
    steps = {s.key: s for s in plan(event)}

    def due(key: str) -> bool:
        st = steps[key]
        return st.enabled and st.at is not None and now >= st.at and key not in done

    if due("open_registration") and event.status == S.APPROVED:
        event.status = S.REGISTRATION_OPEN
        _mark(event, "open_registration")
        audit(db, "automation.open_registration", entity="event", entity_id=event.id)
        ran.append("open_registration")
    elif event.status == S.APPROVED and steps["open_registration"].at is None and "open_registration" not in done:
        # No start time: registration opens as soon as automation is armed.
        event.status = S.REGISTRATION_OPEN
        _mark(event, "open_registration", detail="opened immediately")
        ran.append("open_registration")

    if due("confirmation_reminder") and event.status == S.REGISTRATION_OPEN and not due("close_registration"):
        n = remind_unconfirmed(db, event, run_key="auto")
        _mark(event, "confirmation_reminder", detail=f"{n} reminders queued")
        ran.append("confirmation_reminder")

    if due("close_registration") and event.status == S.REGISTRATION_OPEN:
        if "confirmation_reminder" not in (event.automation_done or {}):
            _mark(event, "confirmation_reminder", "skipped", "registration closed first")
        event.status = S.REGISTRATION_CLOSED
        marked = mark_ineligible_registrations(db, event)
        _mark(event, "close_registration", detail=f"{marked} marked ineligible")
        audit(db, "automation.close_registration", entity="event", entity_id=event.id)
        notify_hr(db, event, "Registration closed", _summary_lines(db, event)
                  + [f"Assignments will be emailed at {fmt_datetime(steps['release_assignments'].at)}."], key="close")
        ran.append("close_registration")

    if due("release_assignments") and event.status in (S.REGISTRATION_CLOSED, S.PARTICIPANTS_APPROVED, S.ASSIGNMENTS_GENERATED):
        try:
            with db.begin_nested():
                if event.status == S.REGISTRATION_CLOSED:
                    approve_participants(db, event)
                if event.status == S.PARTICIPANTS_APPROVED:
                    generate(db, event)  # generated by the system, not by an admin
                if not event.assignments_approved_at:
                    if event.require_separate_approver:
                        # Never release a draw no person has approved: hold until an HR admin approves.
                        notify_hr(db, event, "Draw ready for approval",
                                  ["The Secret Santa draw has been generated and validated.",
                                   "An HR admin must approve it on the Allocation page before emails go out.",
                                   "Emails are sent automatically within a minute of approval."],
                                  key=f"await_approval_v{event.assignment_version}")
                        ran.append("release_assignments:awaiting_approval")
                        return ran
                    approve_release(db, event, event.automation_armed_by)
                result = release(db, event)
        except FlowError as e:
            db.refresh(event)
            _halt(db, event, "release_assignments", str(e))
            ran.append("release_assignments:failed")
            return ran
        _mark(event, "release_assignments", detail=f"{result['queued']} assignment emails queued")
        audit(db, "automation.release_assignments", entity="event", entity_id=event.id, details=result)
        notify_hr(db, event, "Assignments released",
                  [f"Assignment emails queued: {result['queued']}", f"Version: {result['version']}",
                   "Monitor delivery on the Email Automailer page."], key="release")
        ran.append("release_assignments")

    if event.status == S.ASSIGNMENTS_RELEASED:
        # Send only the latest reminder that is due, so a late release never sends a burst of emails.
        later_first = ["feedback_request", "celebration", "final_reminder", "gift_reminder"]
        due_now = [k for k in later_first if due(k)]
        if due_now:
            latest = due_now[0]
            for k in due_now[1:]:
                _mark(event, k, "skipped", f"superseded by {latest}")
            res = send_campaign(db, event, latest, run_key="auto")
            _mark(event, latest, detail=f"{res.get('queued', 0)} emails queued")
            audit(db, f"automation.{latest}", entity="event", entity_id=event.id, details=res)
            ran.append(latest)
            if latest == "feedback_request":
                event.status = S.EVENT_COMPLETED
                regs = db.scalars(select(Registration).where(Registration.event_id == event.id,
                                                             Registration.approved.is_(True))).all()
                notify_hr(db, event, "Final event summary",
                          [f"Participants: {len(regs)}", f"Gift exchange: {event.event_date}",
                           "Feedback requests sent. Results appear on the Feedback page."], key="final")
    return ran


def run_due_automation(db: Session) -> list[dict]:
    out = []
    events = db.scalars(select(Event).where(Event.automation_enabled.is_(True), Event.status.in_(ACTIVE))
                        .with_for_update(skip_locked=True)).all()
    for event in events:
        ran = run_event(db, event)
        if ran:
            out.append({"event_id": event.id, "ran": ran})
    db.commit()
    return out


def arm(db: Session, event: Event, admin_id: int) -> None:
    if event.status not in ACTIVE:
        raise FlowError(f"Automation cannot be armed while the event is {event.status}.")
    if event.status == S.DRAFT:
        raise FlowError("Approve the event first.")
    if problems := validate_schedule(event):
        raise FlowError(" ".join(problems))
    event.automation_enabled = True
    event.automation_armed_by = admin_id
    event.automation_armed_at = utcnow()
    event.automation_error = None
    # A previously failed step may be retried once the cause is fixed.
    done = {k: v for k, v in (event.automation_done or {}).items() if v.get("outcome") != "failed"}
    event.automation_done = done


def disarm(event: Event) -> None:
    event.automation_enabled = False

