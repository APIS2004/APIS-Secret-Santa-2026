from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT_DIR = Path(__file__).resolve().parents[3]
BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(ROOT_DIR / ".env", BACKEND_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "APIS Secret Santa"
    environment: str = "development"  # development | production | test
    # Production: an absolute path on local disk outside the application folder,
    # e.g. sqlite:///D:/apis-santa/data/santa.db or sqlite:////var/lib/apis-santa/santa.db
    database_url: str = "sqlite:///./dev.db"
    sqlite_wal: bool = True
    # Postgres only: TLS with certificate checks. Turn off only for a private network address (e.g. Render internal URL).
    database_tls: bool = True

    # Public base URL used in email links, e.g. https://santa.example.com
    public_base_url: str = "http://localhost:5173"

    # Sessions
    admin_session_hours: int = 8
    employee_session_days: int = 14
    invite_token_days: int = 10
    login_link_minutes: int = 60

    # Login protection
    max_failed_logins: int = 5
    lockout_minutes: int = 15

    # Email
    email_provider: str = "outbox"  # outbox | smtp | gmail
    gmail_client_id: str = ""
    gmail_client_secret: str = ""
    gmail_refresh_token: str = ""
    email_outbox_dir: str = str(BACKEND_DIR / "outbox")
    email_from_address: str = "secretsanta@example.com"
    email_from_name: str = "APIS HR Team"
    email_reply_to: str = ""
    # When set, every outgoing email is redirected here (UAT / testing safety).
    email_redirect_to: str = ""
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_use_starttls: bool = True
    email_send_per_tick: int = 40
    email_max_attempts: int = 4

    # Background worker
    run_worker: bool = True
    worker_interval_seconds: int = 30
    # Shared secret for an external scheduler to trigger /api/v1/internal/tick
    cron_secret: str = ""

    # First admin, created at startup when no admin exists
    bootstrap_admin_email: str = ""
    bootstrap_admin_password: str = ""
    bootstrap_admin_name: str = "Super Admin"

    # Path to built frontend (served by FastAPI in production)
    frontend_dist: str = str(ROOT_DIR / "frontend" / "dist")

    @property
    def registration_url(self) -> str:
        """The one public registration address: emails, the share card and the QR code all use it."""
        return self.public_base_url.rstrip("/") + "/register"

    def public_url_problem(self) -> str | None:
        """Production must never hand out a localhost link (it would be useless on anyone else's phone)."""
        host = self.public_base_url.split("://", 1)[-1].split("/", 1)[0].split(":", 1)[0].lower()
        if self.is_production and host in ("localhost", "127.0.0.1", "0.0.0.0", "::1", ""):
            return f"PUBLIC_BASE_URL must be the address employees open, not {self.public_base_url!r}, in production."
        return None

    @property
    def is_production(self) -> bool:
        return self.environment == "production"

    @property
    def sqlalchemy_url(self) -> str:
        """Use the pure-Python pg8000 driver; libpq query options (sslmode etc.) are dropped
        because TLS is configured explicitly in database.make_engine."""
        url = self.database_url
        for prefix in ("postgres://", "postgresql://", "postgresql+psycopg://"):
            if url.startswith(prefix):
                url = "postgresql+pg8000://" + url[len(prefix):]
                return url.split("?", 1)[0]
        return url


@lru_cache
def get_settings() -> Settings:
    return Settings()
