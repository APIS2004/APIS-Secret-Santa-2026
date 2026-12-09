"""End-to-end flow through the HTTP API with the outbox email provider."""

from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.main import app
from tests.conftest import extract_token, login, outbox_file, outbox_messages

CSV = """Employee ID,Employee Name,Official Email,Department,Designation,Location,Reporting Manager,Employment Status
E001,Asha Rao,asha@apistest.in,Finance,Manager,Head Office,Boss,Active
E002,Vikram Singh,vikram@apistest.in,Sales,Executive,Head Office,Boss,Active
E003,Neha Gupta,neha@apistest.in,IT,Engineer,Head Office,Boss,Active
E004,Rahul Mehta,rahul@apistest.in,HR,Executive,Head Office,Boss,Active
E005,Old Timer,old@apistest.in,Finance,Clerk,Head Office,Boss,Inactive
E006,Plant Person,plant@apistest.in,Ops,Operator,Roorkee Plant,Boss,Active
E007,No Email,,IT,Engineer,Head Office,Boss,Active
"""


def tick(c: TestClient):
    r = c.post("/api/v1/internal/tick", headers={"x-cron-secret": "cron-secret-for-tests-123456"})
    assert r.status_code == 200, r.text
    return r.json()


def setup_event(c: TestClient) -> int:
    login(c)
    r = c.post("/api/v1/employees/import", files={"file": ("master.csv", CSV.encode(), "text/csv")})
    assert r.status_code == 200, r.text
    assert r.json()["created"] == 7
    now = datetime.now(timezone.utc)
    r = c.post("/api/v1/events", json={
        "name": "APIS Secret Santa 2026", "event_date": "2026-12-25", "gift_budget": "Rs 300-500",
        "registration_start": (now - timedelta(hours=1)).isoformat(), "registration_end": (now + timedelta(days=3)).isoformat(),
        "eligible_locations": "Head Office", "active_statuses": "Active",
    })
    assert r.status_code == 200, r.text
    eid = r.json()["id"]
    for action in ("approve", "open_registration"):
        r = c.post(f"/api/v1/events/{eid}/actions/{action}")
        assert r.status_code == 200, r.text
    return eid


def employee_session(token: str) -> TestClient:
    ec = TestClient(app)
    r = ec.post("/api/v1/portal/session", json={"token": token})
    assert r.status_code == 200, r.text
    ec.headers["x-csrf-token"] = r.json()["csrf_token"]
    return ec


def test_login_and_csrf(client):
    r = client.post("/api/v1/auth/login", json={"email": "root@apistest.in", "password": "wrong-password"})
    assert r.status_code == 401
    login(client)
    assert client.get("/api/v1/auth/me").status_code == 200
    # Missing CSRF header on a write is rejected.
    del client.headers["x-csrf-token"]
    assert client.post("/api/v1/events", json={"name": "x"}).status_code == 403


def test_lockout_after_failed_logins(client):
    for _ in range(5):
        client.post("/api/v1/auth/login", json={"email": "root@apistest.in", "password": "nope-nope-nope"})
    r = client.post("/api/v1/auth/login", json={"email": "root@apistest.in", "password": "RootPassw0rd!x"})
    assert r.status_code == 423


def test_full_event_flow(client):
    eid = setup_event(client)

    # Eligibility: only E001-E004 are eligible.
    emps = client.get(f"/api/v1/employees?event_id={eid}").json()["items"]
    eligible = {e["employee_code"] for e in emps if e["eligible"]}
    assert eligible == {"E001", "E002", "E003", "E004"}

    r = client.post(f"/api/v1/events/{eid}/invitations", json={})
    assert r.json()["queued"] == 4
    # Idempotent: second call queues nothing.
    assert client.post(f"/api/v1/events/{eid}/invitations", json={}).json()["queued"] == 0
    tick(client)
    assert len(outbox_messages()) == 4

    # Each employee registers through their own link.
    sessions = {}
    for code, emp_id in [(e["employee_code"], e["id"]) for e in emps if e["eligible"]]:
        msg = outbox_file(f"invitation_{eid}_{emp_id}")
        token = extract_token(msg)
        ec = employee_session(token)
        # Token is single-use.
        assert TestClient(app).post("/api/v1/portal/session", json={"token": token}).status_code == 400
        r = ec.post("/api/v1/portal/register", json={"wishlist": f"Wishlist of {code}"})
        assert r.status_code == 200, r.text
        assert r.json()["registration"]["status"] == "registered"
        sessions[code] = ec

    # Withdraw and re-register works while open; employees cannot reach admin APIs.
    assert sessions["E004"].post("/api/v1/portal/withdraw").json()["registration"]["status"] == "withdrawn"
    assert sessions["E004"].post("/api/v1/portal/register", json={}).status_code == 200
    assert sessions["E001"].get("/api/v1/employees").status_code == 401

    # Cannot approve participants while registration is open.
    assert client.post(f"/api/v1/events/{eid}/participants/approve").status_code == 409
    assert client.post(f"/api/v1/events/{eid}/actions/close_registration").status_code == 200
    # Registration closed: employees can no longer change.
    assert sessions["E001"].post("/api/v1/portal/withdraw").status_code == 409

    v = client.get(f"/api/v1/events/{eid}/participants/validation").json()
    assert v["ok"] and v["final_participants"] == 4
    assert client.post(f"/api/v1/events/{eid}/participants/approve").status_code == 200

    # Release must follow generate + approval.
    assert client.post(f"/api/v1/events/{eid}/assignments/release").status_code == 409
    r = client.post(f"/api/v1/events/{eid}/assignments/generate")
    assert r.status_code == 200, r.text
    assert r.json()["validation"]["valid"] and r.json()["count"] == 4
    assert client.post(f"/api/v1/events/{eid}/assignments/release").status_code == 409  # not approved
    assert client.post(f"/api/v1/events/{eid}/assignments/approve").status_code == 200
    # Regenerating clears the approval.
    client.post(f"/api/v1/events/{eid}/assignments/generate")
    assert client.post(f"/api/v1/events/{eid}/assignments/release").status_code == 409
    client.post(f"/api/v1/events/{eid}/assignments/approve")

    preview = client.get(f"/api/v1/events/{eid}/assignments/preview").json()["items"]
    mapping = {p["santa_code"]: p["recipient_name"] for p in preview}

    r = client.post(f"/api/v1/events/{eid}/assignments/release")
    assert r.status_code == 200 and r.json()["queued"] == 4
    # Released: no regeneration, no second release.
    assert client.post(f"/api/v1/events/{eid}/assignments/generate").status_code == 409
    assert client.post(f"/api/v1/events/{eid}/assignments/release").status_code == 409
    tick(client)

    # Each participant sees only their own assignment, and the email matches.
    for code, ec in sessions.items():
        me = ec.get("/api/v1/portal/me").json()
        assert me["assignment"]["recipient_name"] == mapping[code]
    emp_ids = {e["employee_code"]: e["id"] for e in emps}
    for code in sessions:
        msg = outbox_file(f"assignment_{eid}_{emp_ids[code]}_v1")
        assert mapping[code] in msg
        names = {e["employee_code"]: e["name"] for e in emps}
        # No other participant's name appears (own name is in the greeting).
        others = {names[c] for c in sessions} - {mapping[code], names[code]}
        assert not any(n in msg for n in others)

    # Audit trail recorded the mapping view.
    actions = {a["action"] for a in client.get("/api/v1/audit-logs").json()}
    assert {"assignments.viewed", "assignments.released", "participants.approved"} <= actions

    # Dashboard numbers come from the database.
    d = client.get(f"/api/v1/reports/dashboard?event_id={eid}").json()
    assert d["eligible"] == 4 and d["registered"] == 4 and d["participation_rate"] == 100.0


def test_viewer_cannot_see_assignments(client):
    eid = setup_event(client)
    r = client.post("/api/v1/admin-users", json={"email": "viewer@apistest.in", "name": "Viewer", "role": "hr_viewer",
                                                  "password": "ViewerPassw0rd!"})
    assert r.status_code == 200, r.text
    r = client.post("/api/v1/admin-users", json={"email": "hr@apistest.in", "name": "HR", "role": "hr_admin",
                                                  "password": "HrAdminPassw0rd!"})
    viewer = TestClient(app)
    login(viewer, "viewer@apistest.in", "ViewerPassw0rd!")
    assert viewer.get(f"/api/v1/events/{eid}/assignments/preview").status_code == 403
    assert viewer.post(f"/api/v1/events/{eid}/actions/close_registration").status_code == 403
    assert viewer.get("/api/v1/reports/dashboard").status_code == 200
    hr = TestClient(app)
    login(hr, "hr@apistest.in", "HrAdminPassw0rd!")
    # HR admin without the explicit grant cannot view mappings either.
    assert hr.get(f"/api/v1/events/{eid}/assignments/preview").status_code == 403
    assert hr.get("/api/v1/audit-logs").status_code == 403


def test_request_link_does_not_leak(client):
    setup_event(client)
    ec = TestClient(app)
    a = ec.post("/api/v1/portal/request-link", json={"email": "asha@apistest.in"}).json()
    b = ec.post("/api/v1/portal/request-link", json={"email": "nobody@apistest.in"}).json()
    assert a == b
    tick(client)
    msgs = [m for m in outbox_messages() if "login_link" in m]
    assert len(msgs) == 1
    ec2 = employee_session(extract_token(msgs[0]))
    assert ec2.get("/api/v1/portal/me").json()["employee"]["employee_code"] == "E001"


def test_ineligible_employee_cannot_register(client):
    eid = setup_event(client)
    # Inactive employee obtains no invitation; HR cannot register them either.
    emps = {e["employee_code"]: e["id"] for e in client.get("/api/v1/employees").json()["items"]}
    r = client.post(f"/api/v1/events/{eid}/employees/{emps['E005']}/registration", json={"action": "register"})
    assert r.status_code == 409


def test_template_previews_render(client):
    login(client)
    for t in client.get("/api/v1/emails/templates").json():
        r = client.get(f"/api/v1/emails/templates/{t['key']}/preview")
        assert r.status_code == 200, t
        assert "<html" in r.json()["html"]


def test_tick_requires_secret(client):
    assert client.post("/api/v1/internal/tick").status_code == 403
    assert client.post("/api/v1/internal/tick", headers={"x-cron-secret": "wrong"}).status_code == 403
