import os
import re
import tempfile
from pathlib import Path

_tmp = Path(tempfile.mkdtemp(prefix="santa-test-"))
os.environ.update(
    {
        "ENVIRONMENT": "test",
        "DATABASE_URL": f"sqlite:///{(_tmp / 'test.db').as_posix()}",
        "RUN_WORKER": "false",
        "EMAIL_PROVIDER": "outbox",
        "EMAIL_OUTBOX_DIR": str(_tmp / "outbox"),
        "EMAIL_REDIRECT_TO": "",
        "PUBLIC_BASE_URL": "http://testserver",
        "BOOTSTRAP_ADMIN_EMAIL": "root@apistest.in",
        "BOOTSTRAP_ADMIN_PASSWORD": "RootPassw0rd!x",
        "CRON_SECRET": "cron-secret-for-tests-123456",
    }
)

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.core import ratelimit  # noqa: E402
from app.database import Base, engine  # noqa: E402
from app.main import app  # noqa: E402

OUTBOX = _tmp / "outbox"
ROOT_PW = "RootPassw0rd!x"


@pytest.fixture()
def db_reset():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    ratelimit.reset()
    if OUTBOX.exists():
        for f in OUTBOX.iterdir():
            f.unlink()
    yield


@pytest.fixture()
def client(db_reset):
    with TestClient(app) as c:
        yield c


def login(c: TestClient, email="root@apistest.in", password=ROOT_PW) -> str:
    r = c.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    token = r.json()["csrf_token"]
    c.headers["x-csrf-token"] = token
    return token


def outbox_messages() -> list[str]:
    if not OUTBOX.exists():
        return []
    return [f.read_text(encoding="utf-8", errors="replace") for f in sorted(OUTBOX.iterdir())]


def outbox_file(prefix: str) -> str:
    for f in sorted(OUTBOX.iterdir()):
        if f.name.startswith(prefix):
            return f.read_text(encoding="utf-8", errors="replace")
    raise AssertionError(f"no outbox file starting with {prefix}")


def extract_token(message: str) -> str:
    # Quoted-printable may wrap lines; undo soft breaks first.
    flat = message.replace("=\n", "").replace("=3D", "=")
    m = re.search(r"\?token=([A-Za-z0-9_\-]+)", flat)
    assert m, "no token link in message"
    return m.group(1)


APPROVER_EMAIL = "approver@apistest.in"
APPROVER_PW = "ApproverPassw0rd!x"


def approver(c: TestClient) -> TestClient:
    """A second HR admin (created by the super admin on `c`) for separation-of-duties steps."""
    r = c.post("/api/v1/admin-users", json={"email": APPROVER_EMAIL, "name": "Second Approver", "role": "hr_admin",
                                            "password": APPROVER_PW, "can_view_assignments": False})
    assert r.status_code in (200, 409), r.text
    a = TestClient(c.app)
    login(a, APPROVER_EMAIL, APPROVER_PW)
    return a


def approve_draw(c: TestClient, eid: int) -> None:
    """The admin who generated the draw is refused; a second HR admin approves it."""
    r = c.post(f"/api/v1/events/{eid}/assignments/approve")
    assert r.status_code == 409 and "different HR admin" in r.json()["detail"], r.text
    r = approver(c).post(f"/api/v1/events/{eid}/assignments/approve")
    assert r.status_code == 200, r.text
