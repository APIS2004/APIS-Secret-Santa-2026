from datetime import date, datetime, timezone

from sqlalchemy import (
    LargeBinary,
    JSON,
    Index,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy import false, true, text
from sqlalchemy.types import TypeDecorator
from sqlalchemy.orm import deferred, Mapped, mapped_column, relationship

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def as_utc(dt: datetime | None) -> datetime | None:
    """SQLite drops tzinfo; normalise everything read back to aware UTC."""
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


class UTCDateTime(TypeDecorator):
    """Timestamps are always stored in UTC and read back as aware UTC.

    SQLite has no time zone type: without this, a value like 18:00+05:30 would be stored as
    18:00 and read back as 18:00 UTC (5.5 hours wrong).
    """

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is None:
            return None
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        value = value.astimezone(timezone.utc)
        return value.replace(tzinfo=None) if dialect.name == "sqlite" else value

    def process_result_value(self, value, dialect):
        return as_utc(value)


TS = UTCDateTime()


class Role:
    SUPER_ADMIN = "super_admin"
    HR_ADMIN = "hr_admin"
    HR_VIEWER = "hr_viewer"
    ALL = (SUPER_ADMIN, HR_ADMIN, HR_VIEWER)


class EventStatus:
    DRAFT = "DRAFT"
    APPROVED = "APPROVED"
    REGISTRATION_OPEN = "REGISTRATION_OPEN"
    REGISTRATION_CLOSED = "REGISTRATION_CLOSED"
    PARTICIPANTS_APPROVED = "PARTICIPANTS_APPROVED"
    ASSIGNMENTS_GENERATED = "ASSIGNMENTS_GENERATED"
    ASSIGNMENTS_RELEASED = "ASSIGNMENTS_RELEASED"
    EVENT_COMPLETED = "EVENT_COMPLETED"
    ARCHIVED = "ARCHIVED"


class RegStatus:
    INVITED = "invited"
    REGISTERED = "registered"
    WITHDRAWN = "withdrawn"
    INELIGIBLE = "ineligible"


class EmailStatus:
    PENDING = "pending"
    SENDING = "sending"
    ACCEPTED = "accepted"
    FAILED = "failed"
    CANCELLED = "cancelled"


class Employee(Base):
    __tablename__ = "employees"

    id: Mapped[int] = mapped_column(primary_key=True)
    employee_code: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(200))
    email: Mapped[str | None] = mapped_column(String(254), index=True)
    department: Mapped[str | None] = mapped_column(String(120))
    designation: Mapped[str | None] = mapped_column(String(120))
    location: Mapped[str | None] = mapped_column(String(120))
    reporting_manager: Mapped[str | None] = mapped_column(String(200))
    employment_status: Mapped[str | None] = mapped_column(String(40))
    # master = HR employee master import, self = created from the public registration form
    source: Mapped[str] = mapped_column(String(16), default="master", server_default="master")
    # master = email came from the HR master; employee = typed by the employee because the master had none (HR to check)
    email_source: Mapped[str] = mapped_column(String(16), default="master", server_default="master")
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(TS, default=utcnow, onupdate=utcnow)


class AdminUser(Base):
    __tablename__ = "admin_users"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(200))
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(32), default=Role.HR_ADMIN)
    # Separate grant: only these admins may view the full assignment mapping.
    can_view_assignments: Mapped[bool] = mapped_column(Boolean, default=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    failed_logins: Mapped[int] = mapped_column(Integer, default=0)
    locked_until: Mapped[datetime | None] = mapped_column(TS)
    last_login_at: Mapped[datetime | None] = mapped_column(TS)
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class AuthSession(Base):
    """Server-side session for both HR admins and employees."""

    __tablename__ = "auth_sessions"

    id: Mapped[int] = mapped_column(primary_key=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    kind: Mapped[str] = mapped_column(String(16))  # admin | employee
    admin_user_id: Mapped[int | None] = mapped_column(ForeignKey("admin_users.id", ondelete="CASCADE"))
    employee_id: Mapped[int | None] = mapped_column(ForeignKey("employees.id", ondelete="CASCADE"))
    event_id: Mapped[int | None] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"))
    csrf_token: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(TS)
    ip: Mapped[str | None] = mapped_column(String(64))
    user_agent: Mapped[str | None] = mapped_column(String(300))


class Event(Base):
    __tablename__ = "events"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200))
    event_date: Mapped[date | None] = mapped_column(Date)
    # Free text shown to employees on the day, e.g. "4:00 pm".
    event_time: Mapped[str | None] = mapped_column(String(40))
    registration_start: Mapped[datetime | None] = mapped_column(TS)
    registration_end: Mapped[datetime | None] = mapped_column(TS)
    assignment_date: Mapped[date | None] = mapped_column(Date)
    gift_budget: Mapped[str | None] = mapped_column(String(100))
    venue: Mapped[str | None] = mapped_column(String(200))
    instructions: Mapped[str | None] = mapped_column(Text)
    # Comma-separated list of location values that count as eligible (case-insensitive).
    eligible_locations: Mapped[str] = mapped_column(String(500), default="Head Office")
    # Comma-separated list of employment status values that count as active.
    active_statuses: Mapped[str] = mapped_column(String(200), default="Active")
    allow_mutual_pairs: Mapped[bool] = mapped_column(Boolean, default=False)
    avoid_same_department: Mapped[bool] = mapped_column(Boolean, default=False)
    # Public self-registration
    allowed_email_domains: Mapped[str] = mapped_column(String(300), default="apisindia.com", server_default="apisindia.com")
    departments: Mapped[str | None] = mapped_column(Text)  # comma-separated choices for the form
    require_email_verification: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())
    require_master_match: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    # Automation: when armed, the system runs each step at its configured time
    assignment_release_at: Mapped[datetime | None] = mapped_column(TS)
    send_gift_reminder: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())
    gift_reminder_days: Mapped[int] = mapped_column(Integer, default=3, server_default=text("3"))
    send_final_reminder: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())
    send_event_day_email: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())
    send_feedback_request: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())
    automation_enabled: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    automation_armed_by: Mapped[int | None] = mapped_column(ForeignKey("admin_users.id"))
    automation_armed_at: Mapped[datetime | None] = mapped_column(TS)
    automation_done: Mapped[dict | None] = mapped_column(JSON)  # step -> ISO timestamp / outcome
    automation_error: Mapped[str | None] = mapped_column(String(1000))
    status: Mapped[str] = mapped_column(String(32), default=EventStatus.DRAFT)
    assignment_version: Mapped[int] = mapped_column(Integer, default=0)
    # Separation of duties: the admin who generates the draw may not approve it (when required).
    require_separate_approver: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())
    assignments_generated_by: Mapped[int | None] = mapped_column(ForeignKey("admin_users.id"))
    assignments_approved_by: Mapped[int | None] = mapped_column(ForeignKey("admin_users.id"))
    assignments_approved_at: Mapped[datetime | None] = mapped_column(TS)
    released_at: Mapped[datetime | None] = mapped_column(TS)
    # After the exchange HR may let each employee see who their Secret Santa was. Off until HR turns it on.
    santas_revealed_at: Mapped[datetime | None] = mapped_column(TS)
    # Anonymous Santa chat (HR switches it on; off by default so HR decides whether to moderate).
    chat_enabled: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    santas_revealed_by: Mapped[int | None] = mapped_column(ForeignKey("admin_users.id"))
    participants_approved_at: Mapped[datetime | None] = mapped_column(TS)
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(TS, default=utcnow, onupdate=utcnow)


class Registration(Base):
    __tablename__ = "registrations"
    __table_args__ = (UniqueConstraint("event_id", "employee_id", name="uq_registration_event_employee"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), index=True)
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(String(16), default=RegStatus.INVITED)
    approved: Mapped[bool] = mapped_column(Boolean, default=False)
    gift_preference: Mapped[str | None] = mapped_column(String(500))  # preferred gift type
    interests: Mapped[str | None] = mapped_column(Text)  # hobbies, likes
    avoid: Mapped[str | None] = mapped_column(Text)  # dislikes, allergies
    wishlist: Mapped[str | None] = mapped_column(Text)
    # Up to three validated http(s) links to gift ideas; shown as simple cards (no scraping).
    wishlist_links: Mapped[list | None] = mapped_column(JSON)
    source: Mapped[str] = mapped_column(String(16), default="invite", server_default="invite")  # self | invite | hr
    email_verified_at: Mapped[datetime | None] = mapped_column(TS)
    # Optional photo of the gift idea (validated JPEG/PNG/WebP, compressed in the browser). Loaded only on request.
    gift_image: Mapped[bytes | None] = deferred(mapped_column(LargeBinary))
    gift_image_type: Mapped[str | None] = mapped_column(String(32))
    invited_at: Mapped[datetime | None] = mapped_column(TS)
    registered_at: Mapped[datetime | None] = mapped_column(TS)
    withdrawn_at: Mapped[datetime | None] = mapped_column(TS)
    rules_accepted_at: Mapped[datetime | None] = mapped_column(TS)
    # Gift register (about this person as a Secret Santa, never about who they give to)
    gift_ready_at: Mapped[datetime | None] = mapped_column(TS)  # the Santa says the gift is bought and wrapped
    gift_dropped_at: Mapped[datetime | None] = mapped_column(TS)  # HR received it at the collection desk
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(TS, default=utcnow, onupdate=utcnow)

    employee: Mapped[Employee] = relationship(lazy="joined")


class AccessToken(Base):
    """Single-use employee link token (invitation or sign-in link). Only the hash is stored."""

    __tablename__ = "access_tokens"

    id: Mapped[int] = mapped_column(primary_key=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    purpose: Mapped[str] = mapped_column(String(16))  # invite | login
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"))
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id", ondelete="CASCADE"))
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(TS)
    used_at: Mapped[datetime | None] = mapped_column(TS)


class Assignment(Base):
    __tablename__ = "assignments"
    __table_args__ = (
        UniqueConstraint("event_id", "version", "santa_employee_id", name="uq_assignment_santa"),
        UniqueConstraint("event_id", "version", "recipient_employee_id", name="uq_assignment_recipient"),
        CheckConstraint("santa_employee_id <> recipient_employee_id", name="ck_assignment_not_self"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), index=True)
    version: Mapped[int] = mapped_column(Integer)
    santa_employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id"))
    recipient_employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id"))
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class EmailJob(Base):
    __tablename__ = "email_jobs"

    id: Mapped[int] = mapped_column(primary_key=True)
    idempotency_key: Mapped[str] = mapped_column(String(200), unique=True)
    event_id: Mapped[int | None] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), index=True)
    employee_id: Mapped[int | None] = mapped_column(ForeignKey("employees.id", ondelete="SET NULL"))
    template: Mapped[str] = mapped_column(String(64), index=True)
    to_email: Mapped[str] = mapped_column(String(254))
    # Non-sensitive render context only. Assignment details are looked up at send time.
    context: Mapped[dict] = mapped_column(JSON, default=dict)
    status: Mapped[str] = mapped_column(String(16), default=EmailStatus.PENDING, index=True)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    next_attempt_at: Mapped[datetime] = mapped_column(TS, default=utcnow)
    last_error: Mapped[str | None] = mapped_column(String(1000))
    provider_message_id: Mapped[str | None] = mapped_column(String(300))
    sent_at: Mapped[datetime | None] = mapped_column(TS)
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(TS, default=utcnow, onupdate=utcnow)


class ScheduledCampaign(Base):
    __tablename__ = "scheduled_campaigns"

    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), index=True)
    campaign: Mapped[str] = mapped_column(String(64))
    run_at: Mapped[datetime] = mapped_column(TS)
    status: Mapped[str] = mapped_column(String(16), default="scheduled")  # scheduled | done | failed | cancelled
    result: Mapped[str | None] = mapped_column(String(1000))
    created_by: Mapped[int | None] = mapped_column(ForeignKey("admin_users.id"))
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)
    executed_at: Mapped[datetime | None] = mapped_column(TS)


class Feedback(Base):
    __tablename__ = "feedback"
    __table_args__ = (UniqueConstraint("event_id", "employee_id", name="uq_feedback_event_employee"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"))
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id", ondelete="CASCADE"))
    rating: Mapped[int | None] = mapped_column(Integer)
    exchanged_gift: Mapped[bool | None] = mapped_column(Boolean)
    budget_ok: Mapped[bool | None] = mapped_column(Boolean)
    participate_next_year: Mapped[bool | None] = mapped_column(Boolean)
    comments: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class ChatMessage(Base):
    """One message in the anonymous chat between a Santa and their recipient.

    The pair is stored by employee, so a re-matched leaver's old thread is simply no longer reachable.
    The recipient never learns who the Santa is from the API; only HR, with assignment-view
    permission and an audit entry, sees names, and only for reported messages.
    """

    __tablename__ = "chat_messages"
    __table_args__ = (
        CheckConstraint("sender_role in ('santa', 'recipient')", name="ck_chat_sender_role"),
        Index("ix_chat_messages_pair", "event_id", "santa_employee_id", "recipient_employee_id"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), index=True)
    santa_employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id", ondelete="CASCADE"))
    recipient_employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id", ondelete="CASCADE"))
    sender_role: Mapped[str] = mapped_column(String(10))
    body: Mapped[str] = mapped_column(String(500))
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)
    reported_at: Mapped[datetime | None] = mapped_column(TS)
    hidden_at: Mapped[datetime | None] = mapped_column(TS)
    hidden_by: Mapped[int | None] = mapped_column(ForeignKey("admin_users.id"))


class WallNote(Base):
    """Exchange-day thank-you wall: short public notes, signed with the writer's name, seen only by participants."""

    __tablename__ = "wall_notes"

    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), index=True)
    employee_id: Mapped[int] = mapped_column(ForeignKey("employees.id", ondelete="CASCADE"))
    body: Mapped[str] = mapped_column(String(280))
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)
    hidden_at: Mapped[datetime | None] = mapped_column(TS)
    hidden_by: Mapped[int | None] = mapped_column(ForeignKey("admin_users.id"))


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(primary_key=True)
    actor_type: Mapped[str] = mapped_column(String(16))  # admin | employee | system
    actor_id: Mapped[int | None] = mapped_column(Integer)
    actor_label: Mapped[str | None] = mapped_column(String(254))
    action: Mapped[str] = mapped_column(String(64), index=True)
    entity: Mapped[str | None] = mapped_column(String(64))
    entity_id: Mapped[int | None] = mapped_column(Integer)
    details: Mapped[dict | None] = mapped_column(JSON)
    ip: Mapped[str | None] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow, index=True)


class TaskStatus:
    TODO = "todo"
    DOING = "doing"
    DONE = "done"
    BLOCKED = "blocked"
    ALL = (TODO, DOING, DONE, BLOCKED)


class EventTask(Base):
    """Event readiness checklist: every item has an owner, a due date and a status."""

    __tablename__ = "event_tasks"

    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(200))
    category: Mapped[str | None] = mapped_column(String(60))
    owner: Mapped[str | None] = mapped_column(String(120))
    due_date: Mapped[date | None] = mapped_column(Date)
    status: Mapped[str] = mapped_column(String(16), default=TaskStatus.TODO, server_default=TaskStatus.TODO)
    notes: Mapped[str | None] = mapped_column(Text)
    sort: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    updated_at: Mapped[datetime] = mapped_column(TS, default=utcnow, onupdate=utcnow)


class PairExclusion(Base):
    """HR rule: these two employees must not be matched, in either direction (e.g. family, manager and report)."""
    __tablename__ = "pair_exclusions"
    __table_args__ = (
        UniqueConstraint("event_id", "employee_low_id", "employee_high_id", name="uq_pair_exclusion"),
        CheckConstraint("employee_low_id < employee_high_id", name="ck_pair_exclusion_order"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), index=True)
    employee_low_id: Mapped[int] = mapped_column(ForeignKey("employees.id"))
    employee_high_id: Mapped[int] = mapped_column(ForeignKey("employees.id"))
    reason: Mapped[str | None] = mapped_column(String(200))
    created_by: Mapped[int | None] = mapped_column(ForeignKey("admin_users.id"))
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)


class Announcement(Base):
    """Short notices from HR shown on every participant's personal page."""

    __tablename__ = "announcements"

    id: Mapped[int] = mapped_column(primary_key=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(200))
    body: Mapped[str | None] = mapped_column(Text)
    published: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())
    created_by: Mapped[int | None] = mapped_column(ForeignKey("admin_users.id"))
    created_at: Mapped[datetime] = mapped_column(TS, default=utcnow)
