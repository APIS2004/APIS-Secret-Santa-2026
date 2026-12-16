"""Double clicks: the same HR action fired several times at once (audit findings CON-01 and CON-02).

SQLite ignores SELECT ... FOR UPDATE, so these tests run on the real SQLite file the test suite uses.
"""

from concurrent.futures import ThreadPoolExecutor

from sqlalchemy import func, select

from app.database import SessionLocal
from app.models import Assignment, AuditLog
from tests.conftest import approve_draw, extract_token, outbox_file
from tests.test_flow import confirm, register, setup_event, tick


def _ready_for_draw(client) -> int:
    eid = setup_event(client)
    emps = {e["employee_code"]: e["id"] for e in client.get(f"/api/v1/employees?event_id={eid}").json()["items"]}
    for code in ("E001", "E002", "E003", "E004"):
        assert register(code).status_code == 200
    tick(client)
    for code in ("E001", "E002", "E003", "E004"):
        confirm(extract_token(outbox_file(f"registration_received_{eid}_{emps[code]}_")))
    assert client.post(f"/api/v1/events/{eid}/actions/close_registration").status_code == 200
    assert client.post(f"/api/v1/events/{eid}/participants/approve").status_code == 200
    return eid


def _at_once(client, path: str, n: int = 6) -> list[int]:
    with ThreadPoolExecutor(n) as pool:
        return sorted(f.result().status_code for f in [pool.submit(client.post, path) for _ in range(n)])


def test_simultaneous_generate_never_fails_with_a_server_error(client):
    eid = _ready_for_draw(client)
    codes = _at_once(client, f"/api/v1/events/{eid}/assignments/generate")
    assert 500 not in codes and 200 in codes, codes
    with SessionLocal() as db:
        versions = db.scalars(select(Assignment.version).where(Assignment.event_id == eid).distinct()).all()
        assert len(versions) == 1  # one draft draw, never a mix
        assert db.scalar(select(func.count()).select_from(Assignment).where(Assignment.event_id == eid)) == 4


def test_simultaneous_release_is_recorded_once(client):
    eid = _ready_for_draw(client)
    assert client.post(f"/api/v1/events/{eid}/assignments/generate").status_code == 200
    approve_draw(client, eid)
    codes = _at_once(client, f"/api/v1/events/{eid}/assignments/release")
    assert codes.count(200) == 1 and 500 not in codes, codes
    with SessionLocal() as db:
        released = db.scalar(select(func.count()).select_from(AuditLog).where(AuditLog.action == "assignments.released"))
        assert released == 1
