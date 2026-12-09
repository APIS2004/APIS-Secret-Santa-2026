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
    database_url: str = "sqlite:///./dev.db"

    # Public address of the site (shown to HR as the link to share)
    public_base_url: str = "http://localhost:5173"

    # Sessions
    admin_session_hours: int = 8

    # Login protection
    max_failed_logins: int = 5
    lockout_minutes: int = 15

    # First admin, created at startup when no admin exists
    bootstrap_admin_email: str = ""
    bootstrap_admin_password: str = ""
    bootstrap_admin_name: str = "Super Admin"

    # Path to built frontend (served by FastAPI in production)
    frontend_dist: str = str(ROOT_DIR / "frontend" / "dist")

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
