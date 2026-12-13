import ssl
from collections.abc import Iterator

from urllib.parse import unquote

from sqlalchemy import create_engine, event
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
        kwargs["connect_args"] = {"check_same_thread": False, "timeout": 15}
    else:
        # TLS with certificate and hostname verification (equivalent to sslmode=verify-full).
        kwargs["connect_args"] = {"ssl_context": ssl.create_default_context() if settings.database_tls else None, "timeout": 30}
        # Neon pooled endpoint: keep the local pool small and recycle idle connections.
        kwargs.update(pool_size=5, max_overflow=5, pool_recycle=300)
    engine = create_engine(url, **kwargs)
    if url.drivername.startswith("sqlite"):
        _sqlite_pragmas(engine, wal=settings.sqlite_wal and url.database not in (None, "", ":memory:"))
    return engine


def _sqlite_pragmas(engine, *, wal: bool) -> None:
    """Per-connection SQLite settings for a single-server deployment.

    foreign_keys: enforce relationships (off by default in SQLite).
    busy_timeout: wait for a short write lock instead of failing at once.
    WAL: readers never block the single writer. The database must be on a local disk, not a network share.
    """

    @event.listens_for(engine, "connect")
    def _on_connect(dbapi_conn, _record):
        cur = dbapi_conn.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.execute("PRAGMA busy_timeout=15000")
        if wal:
            cur.execute("PRAGMA journal_mode=WAL")
            cur.execute("PRAGMA synchronous=NORMAL")
        cur.close()


engine = make_engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
