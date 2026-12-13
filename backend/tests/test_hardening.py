"""Release 1 hardening: SQLite time zones and settings, spoofed client addresses."""

from datetime import datetime, timedelta, timezone

from sqlalchemy import text

from app.core import ratelimit
from app.database import SessionLocal, engine
from app.models import Event

IST = timezone(timedelta(hours=5, minutes=30))


def test_timestamps_round_trip_as_utc_on_sqlite(client):
    six_pm_ist = datetime(2026, 12, 18, 18, 0, tzinfo=IST)
    with SessionLocal() as db:
        ev = Event(name="TZ check", registration_end=six_pm_ist)
        db.add(ev)
        db.commit()
        eid = ev.id
    with SessionLocal() as db:
        back = db.get(Event, eid).registration_end
        assert back.tzinfo is not None
        assert back == six_pm_ist  # same instant, not shifted by 5.5 hours
        assert back.astimezone(IST).hour == 18


def test_sqlite_enforces_foreign_keys(client):
    with engine.connect() as c:
        assert c.execute(text("PRAGMA foreign_keys")).scalar() == 1
        assert c.execute(text("PRAGMA busy_timeout")).scalar() == 15000


def test_forwarded_header_cannot_dodge_login_limit(client):
    ratelimit.reset()
    codes = []
    for i in range(15):
        r = client.post("/api/v1/auth/login", json={"email": f"nobody{i}@apistest.in", "password": "wrong-password-1"},
                        headers={"x-forwarded-for": f"10.0.0.{i}"})
        codes.append(r.status_code)
    assert 429 in codes  # a fresh fake address per request does not reset the limit


def test_backup_script_makes_a_verified_copy(client, tmp_path):
    import importlib.util
    from pathlib import Path

    spec = importlib.util.spec_from_file_location("backup_db", Path(__file__).resolve().parents[1] / "scripts" / "backup_db.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    with SessionLocal() as db:
        db.add(Event(name="Backup check"))
        db.commit()
    out = mod.backup(tmp_path, keep=2)
    import sqlite3
    with sqlite3.connect(out) as c:
        assert c.execute("select name from events").fetchone()[0] == "Backup check"
    labelled = mod.backup(tmp_path, keep=2, label="before-draw")
    assert labelled.name.endswith("-before-draw.db") and labelled.exists()
