import ssl
from collections.abc import Iterator

from urllib.parse import unquote

from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import get_settings


class Base(DeclarativeBase):
    pass


def make_engine(url: str | None = None):
    settings = get_settings()
    url = make_url(url or settings.sqlalchemy_url)
    if url.database and not url.drivername.startswith("sqlite"):
        # Database names may be percent-encoded in the URL (e.g. spaces as %20).
        url = url.set(database=unquote(url.database))
    kwargs: dict = {"pool_pre_ping": True}
    if url.drivername.startswith("sqlite"):
        kwargs["connect_args"] = {"check_same_thread": False}
    else:
        # TLS with certificate and hostname verification (equivalent to sslmode=verify-full).
        kwargs["connect_args"] = {"ssl_context": ssl.create_default_context(), "timeout": 30}
        # Neon pooled endpoint: keep the local pool small and recycle idle connections.
        kwargs.update(pool_size=5, max_overflow=5, pool_recycle=300)
    return create_engine(url, **kwargs)


engine = make_engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
