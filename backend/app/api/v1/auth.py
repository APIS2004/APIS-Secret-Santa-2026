from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, EmailStr
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.ratelimit import limit
from app.core.security import hash_password, password_problem, verify_password
from app.database import get_db
from app.deps import AdminContext, any_admin, clear_session, client_ip, create_session
from app.models import AdminUser, AuthSession, as_utc, utcnow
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
    sess = create_session(db, response, request, admin_user_id=user.id)
    audit(db, "auth.login", actor_type="admin", actor_id=user.id, actor_label=email, ip=ip)
    db.commit()
    return {"user": admin_out(user), "csrf_token": sess.csrf_token}


@router.post("/auth/logout")
def logout(request: Request, response: Response, ctx: AdminContext = Depends(any_admin), db: Session = Depends(get_db)):
    clear_session(db, request, response)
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
