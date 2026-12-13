"""Session cookies, CSRF and role checks."""

from datetime import timedelta

from fastapi import Depends, HTTPException, Request, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import hash_token, new_token, tokens_equal
from app.database import get_db
from app.models import AdminUser, AuthSession, Employee, Event, Role, as_utc, utcnow

ADMIN_COOKIE = "santa_admin"
EMPLOYEE_COOKIE = "santa_emp"
CSRF_HEADER = "x-csrf-token"
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}


def client_ip(request: Request) -> str | None:
    """The caller's address as resolved by the server.

    X-Forwarded-For is never read here: a client can write anything in it. Uvicorn/Gunicorn
    replace request.client with the forwarded address only when the direct peer is a trusted
    proxy (FORWARDED_ALLOW_IPS, e.g. 127.0.0.1 for Nginx on the same machine).
    """
    return request.client.host[:64] if request.client else None


def _set_cookie(response: Response, name: str, value: str, max_age: int) -> None:
    settings = get_settings()
    response.set_cookie(
        name,
        value,
        max_age=max_age,
        httponly=True,
        secure=settings.is_production,
        samesite="lax",
        path="/",
    )


def create_session(
    db: Session,
    response: Response,
    request: Request,
    *,
    kind: str,
    admin_user_id: int | None = None,
    employee_id: int | None = None,
    event_id: int | None = None,
) -> AuthSession:
    settings = get_settings()
    lifetime = (
        timedelta(hours=settings.admin_session_hours) if kind == "admin" else timedelta(days=settings.employee_session_days)
    )
    raw = new_token()
    sess = AuthSession(
        token_hash=hash_token(raw),
        kind=kind,
        admin_user_id=admin_user_id,
        employee_id=employee_id,
        event_id=event_id,
        csrf_token=new_token(),
        expires_at=utcnow() + lifetime,
        ip=client_ip(request),
        user_agent=(request.headers.get("user-agent") or "")[:300],
    )
    db.add(sess)
    _set_cookie(response, ADMIN_COOKIE if kind == "admin" else EMPLOYEE_COOKIE, raw, int(lifetime.total_seconds()))
    return sess


def clear_session(db: Session, request: Request, response: Response, kind: str) -> None:
    name = ADMIN_COOKIE if kind == "admin" else EMPLOYEE_COOKIE
    raw = request.cookies.get(name)
    if raw:
        sess = db.scalar(select(AuthSession).where(AuthSession.token_hash == hash_token(raw)))
        if sess:
            db.delete(sess)
    response.delete_cookie(name, path="/")


def _load_session(db: Session, request: Request, kind: str) -> AuthSession | None:
    raw = request.cookies.get(ADMIN_COOKIE if kind == "admin" else EMPLOYEE_COOKIE)
    if not raw:
        return None
    sess = db.scalar(select(AuthSession).where(AuthSession.token_hash == hash_token(raw), AuthSession.kind == kind))
    if sess is None or as_utc(sess.expires_at) < utcnow():
        return None
    if request.method not in SAFE_METHODS:
        sent = request.headers.get(CSRF_HEADER, "")
        if not sent or not tokens_equal(sent, sess.csrf_token):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "CSRF token missing or invalid.")
    return sess


class AdminContext:
    def __init__(self, user: AdminUser, session: AuthSession, ip: str | None):
        self.user = user
        self.session = session
        self.ip = ip

    @property
    def audit_kwargs(self) -> dict:
        return {"actor_type": "admin", "actor_id": self.user.id, "actor_label": self.user.email, "ip": self.ip}


def current_admin(request: Request, db: Session = Depends(get_db)) -> AdminContext:
    sess = _load_session(db, request, "admin")
    if sess is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not signed in.")
    user = db.get(AdminUser, sess.admin_user_id)
    if user is None or not user.is_active:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Account disabled.")
    return AdminContext(user, sess, client_ip(request))


def require_roles(*roles: str):
    def dep(ctx: AdminContext = Depends(current_admin)) -> AdminContext:
        if ctx.user.role not in roles:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "You do not have permission for this action.")
        return ctx

    return dep


any_admin = require_roles(*Role.ALL)
hr_admin = require_roles(Role.SUPER_ADMIN, Role.HR_ADMIN)
super_admin = require_roles(Role.SUPER_ADMIN)


def assignment_viewer(ctx: AdminContext = Depends(hr_admin)) -> AdminContext:
    if not (ctx.user.can_view_assignments or ctx.user.role == Role.SUPER_ADMIN):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You are not authorised to view assignments.")
    return ctx


class EmployeeContext:
    def __init__(self, employee: Employee, event: Event, session: AuthSession, ip: str | None):
        self.employee = employee
        self.event = event
        self.session = session
        self.ip = ip

    @property
    def audit_kwargs(self) -> dict:
        return {"actor_type": "employee", "actor_id": self.employee.id, "actor_label": self.employee.email, "ip": self.ip}


def current_employee(request: Request, db: Session = Depends(get_db)) -> EmployeeContext:
    sess = _load_session(db, request, "employee")
    if sess is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not signed in.")
    emp = db.get(Employee, sess.employee_id)
    event = db.get(Event, sess.event_id)
    if emp is None or event is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Session no longer valid.")
    return EmployeeContext(emp, event, sess, client_ip(request))
