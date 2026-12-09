import os
import tempfile
from pathlib import Path

_tmp = Path(tempfile.mkdtemp(prefix="santa-test-"))
os.environ.update(
    {
        "ENVIRONMENT": "test",
        "DATABASE_URL": f"sqlite:///{(_tmp / 'test.db').as_posix()}",
        "PUBLIC_BASE_URL": "http://testserver",
        "BOOTSTRAP_ADMIN_EMAIL": "root@apistest.in",
        "BOOTSTRAP_ADMIN_PASSWORD": "RootPassw0rd!x",
    }
)

import pytest  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.core import ratelimit  # noqa: E402
from app.database import Base, engine  # noqa: E402
from app.main import app  # noqa: E402

ROOT_PW = "RootPassw0rd!x"


@pytest.fixture()
def db_reset():
    Base.metadata.drop_all(engine)
    Base.metadata.create_all(engine)
    ratelimit.reset()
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
