import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError

from app.api.v1 import assignments, auth, chat, emails, employees, events, operations, portal, public, registrations, reports, wall
from app.core.config import get_settings
from app.core.security import hash_password, password_problem
from app.database import SessionLocal
from app.models import AdminUser, Role
from app.services.audit import audit
from app.worker import Worker

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("santa")


def bootstrap_admin() -> None:
    s = get_settings()
    if not (s.bootstrap_admin_email and s.bootstrap_admin_password):
        return
    with SessionLocal() as db:
        if db.scalar(select(func.count(AdminUser.id))):
            return
        if problem := password_problem(s.bootstrap_admin_password):
            log.error("BOOTSTRAP_ADMIN_PASSWORD rejected: %s", problem)
            return
        db.add(AdminUser(email=s.bootstrap_admin_email.lower(), name=s.bootstrap_admin_name, role=Role.SUPER_ADMIN,
                         password_hash=hash_password(s.bootstrap_admin_password), can_view_assignments=True))
        audit(db, "admin_user.bootstrapped", details={"email": s.bootstrap_admin_email.lower()})
        db.commit()
        log.info("Created bootstrap super admin")


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    if problem := settings.public_url_problem():
        # Fail the deploy instead of emailing links and printing QR codes that point nowhere.
        log.error(problem)
        raise RuntimeError(problem)
    if settings.is_production and not settings.public_base_url.startswith("https://"):
        log.warning("PUBLIC_BASE_URL is not https: links work, but sign-in cookies are sent unencrypted.")
    bootstrap_admin()
    worker = None
    if settings.run_worker:
        worker = Worker()
        worker.start()
    yield
    if worker:
        worker.stop()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="APIS Secret Santa API",
        version="1.0.0",
        lifespan=lifespan,
        docs_url=None if settings.is_production else "/api/docs",
        redoc_url=None,
        openapi_url=None if settings.is_production else "/api/openapi.json",
    )

    @app.middleware("http")
    async def security_headers(request: Request, call_next):
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
        if request.url.path.startswith("/api/"):
            response.headers.setdefault("Cache-Control", "no-store")
        else:
            response.headers.setdefault(
                "Content-Security-Policy",
                "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; worker-src 'self' blob:; "
                "connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
            )
        if settings.is_production:
            response.headers.setdefault("Strict-Transport-Security", "max-age=31536000")
        return response

    for r in (auth, employees, events, registrations, assignments, emails, reports, public, portal, operations, chat, wall):
        app.include_router(r.router, prefix="/api/v1")

    @app.get("/api/health")
    def health():
        with SessionLocal() as db:
            db.execute(text("select 1"))
        return {"status": "ok"}

    @app.exception_handler(IntegrityError)
    async def conflict(request: Request, exc: IntegrityError):
        # A database rule stopped a duplicate (for example two people pressing the same button at once).
        # Nothing was saved by this request; say so plainly instead of "Internal Server Error".
        log.warning("Integrity conflict on %s %s: %s", request.method, request.url.path, exc.orig)
        return JSONResponse({"detail": "Someone else changed this at the same moment. Refresh the page and try again."}, status_code=409)

    @app.exception_handler(404)
    async def not_found(request: Request, exc):
        if request.url.path.startswith("/api/"):
            detail = getattr(exc, "detail", "Not found.")
            return JSONResponse({"detail": detail}, status_code=404)
        return _spa_index()

    dist = Path(settings.frontend_dist)

    def _spa_index():
        index = dist / "index.html"
        if index.exists():
            return FileResponse(index, headers={"Cache-Control": "no-cache"})
        return JSONResponse({"detail": "Frontend not built."}, status_code=404)

    if (dist / "assets").exists():
        app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        if path.startswith("api/"):
            return JSONResponse({"detail": "Not found."}, status_code=404)
        candidate = (dist / path).resolve()
        if path and candidate.is_file() and dist.resolve() in candidate.parents:
            return FileResponse(candidate)
        return _spa_index()

    return app


app = create_app()
