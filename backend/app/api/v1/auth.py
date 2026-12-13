from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, EmailStr
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.ratelimit import limit
from app.core.security import hash_password, password_problem, verify_password
from app.database import get_db
from app.deps import AdminContext, any_admin, clear_session, client_ip, create_session, super_admin
from app.models import AdminUser, AuthSession, Role, as_utc, utcnow
from app.services.audit import audit

router = APIRouter(tags=["auth"])


class LoginIn(BaseModel):
    email: EmailStr
    password: str


def admin_out(u: AdminUser) -> dict:
    return {
        "id": u.id,
        "email": u.email,
        "name": u.name,
        "role": u.role,
        "can_view_assignments": u.can_view_assignments or u.role == Role.SUPER_ADMIN,
        "is_active": u.is_active,
        "last_login_at": u.last_login_at,
    }


@router.post("/auth/login")
def login(body: LoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    limit(request, "login", 10, 300)
    settings = get_settings()
    email = body.email.lower()
    user = db.scalar(select(AdminUser).where(func.lower(AdminUser.email) == email))
    ip = client_ip(request)
    generic = HTTPException(401, "Invalid email or password.")
    if user and user.locked_until and as_utc(user.locked_until) > utcnow():
        audit(db, "auth.login_locked", actor_type="admin", actor_id=user.id, actor_label=email, ip=ip)
        db.commit()
        raise HTTPException(423, "Account temporarily locked after failed attempts. Try again later.")
    ok = verify_password(user.password_hash if user else None, body.password)
    if not user or not ok or not user.is_active:
        if user:
            user.failed_logins += 1
            if user.failed_logins >= settings.max_failed_logins:
                user.locked_until = utcnow() + timedelta(minutes=settings.lockout_minutes)
                user.failed_logins = 0
        audit(db, "auth.login_failed", actor_type="admin", actor_id=user.id if user else None, actor_label=email, ip=ip)
        db.commit()
        raise generic
    user.failed_logins = 0
    user.locked_until = None
    user.last_login_at = utcnow()
    sess = create_session(db, response, request, kind="admin", admin_user_id=user.id)
    audit(db, "auth.login", actor_type="admin", actor_id=user.id, actor_label=email, ip=ip)
    db.commit()
    return {"user": admin_out(user), "csrf_token": sess.csrf_token}


@router.post("/auth/logout")
def logout(request: Request, response: Response, ctx: AdminContext = Depends(any_admin), db: Session = Depends(get_db)):
    clear_session(db, request, response, "admin")
    audit(db, "auth.logout", **ctx.audit_kwargs)
    db.commit()
    return {"ok": True}


@router.get("/auth/me")
def me(ctx: AdminContext = Depends(any_admin)):
    return {"user": admin_out(ctx.user), "csrf_token": ctx.session.csrf_token}


class PasswordChangeIn(BaseModel):
    current_password: str
    new_password: str


@router.post("/auth/change-password")
def change_password(body: PasswordChangeIn, request: Request, ctx: AdminContext = Depends(any_admin), db: Session = Depends(get_db)):
    limit(request, "pwchange", 5, 300)
    if not verify_password(ctx.user.password_hash, body.current_password):
        raise HTTPException(400, "Current password is incorrect.")
    if problem := password_problem(body.new_password):
        raise HTTPException(400, problem)
    user = db.get(AdminUser, ctx.user.id)
    user.password_hash = hash_password(body.new_password)
    # Sign out other sessions.
    for s in db.scalars(select(AuthSession).where(AuthSession.admin_user_id == user.id, AuthSession.id != ctx.session.id)):
        db.delete(s)
    audit(db, "auth.password_changed", **ctx.audit_kwargs)
    db.commit()
    return {"ok": True}


# ------------------------------------------------------------------ admin users (super admin)


class AdminCreateIn(BaseModel):
    email: EmailStr
    name: str
    role: str = Role.HR_ADMIN
    password: str
    can_view_assignments: bool = False


class AdminUpdateIn(BaseModel):
    name: str | None = None
    role: str | None = None
    is_active: bool | None = None
    can_view_assignments: bool | None = None
    password: str | None = None


@router.get("/admin-users")
def list_admins(ctx: AdminContext = Depends(super_admin), db: Session = Depends(get_db)):
    return [admin_out(u) for u in db.scalars(select(AdminUser).order_by(AdminUser.id))]


@router.post("/admin-users")
def create_admin(body: AdminCreateIn, ctx: AdminContext = Depends(super_admin), db: Session = Depends(get_db)):
    if body.role not in Role.ALL:
        raise HTTPException(400, "Unknown role.")
    if problem := password_problem(body.password):
        raise HTTPException(400, problem)
    email = body.email.lower()
    if db.scalar(select(AdminUser.id).where(func.lower(AdminUser.email) == email)):
        raise HTTPException(409, "An account with this email already exists.")
    u = AdminUser(email=email, name=body.name.strip(), role=body.role, password_hash=hash_password(body.password),
                  can_view_assignments=body.can_view_assignments)
    db.add(u)
    db.flush()
    audit(db, "admin_user.created", entity="admin_user", entity_id=u.id,
          details={"email": email, "role": body.role, "can_view_assignments": body.can_view_assignments}, **ctx.audit_kwargs)
    db.commit()
    return admin_out(u)


@router.patch("/admin-users/{user_id}")
def update_admin(user_id: int, body: AdminUpdateIn, ctx: AdminContext = Depends(super_admin), db: Session = Depends(get_db)):
    u = db.get(AdminUser, user_id)
    if u is None:
        raise HTTPException(404, "User not found.")
    changes = body.model_dump(exclude_unset=True)
    if "role" in changes and changes["role"] not in Role.ALL:
        raise HTTPException(400, "Unknown role.")
    if u.id == ctx.user.id and (changes.get("is_active") is False or changes.get("role", Role.SUPER_ADMIN) != Role.SUPER_ADMIN):
        raise HTTPException(400, "You cannot demote or disable your own account.")
    if "password" in changes:
        if problem := password_problem(changes["password"]):
            raise HTTPException(400, problem)
        u.password_hash = hash_password(changes.pop("password"))
        u.failed_logins = 0
        u.locked_until = None
        changes["password"] = "(reset)"
    for k, v in changes.items():
        if k != "password":
            setattr(u, k, v.strip() if isinstance(v, str) else v)
    if changes.get("is_active") is False or "password" in changes:
        for s in db.scalars(select(AuthSession).where(AuthSession.admin_user_id == u.id)):
            db.delete(s)
    audit(db, "admin_user.updated", entity="admin_user", entity_id=u.id, details=changes, **ctx.audit_kwargs)
    db.commit()
    return admin_out(u)
