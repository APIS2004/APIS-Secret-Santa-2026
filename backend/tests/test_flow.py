"""End-to-end flow through the HTTP API with the outbox email provider."""

from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient

from app.main import app
from tests.conftest import approve_draw, extract_token, login, outbox_file, outbox_messages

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
    r = c.post("/api/v1/employees/import", files={"file": ("master.csv", CSV.encode(), "text/csv")}, data={"commit": "true"})
    assert r.status_code == 200, r.text
    assert r.json()["created"] == 7
    now = datetime.now(timezone.utc)
    r = c.post("/api/v1/events", json={
        "name": "APIS Secret Santa 2026", "event_date": "2026-12-25", "gift_budget": "Rs 300-500",
        "registration_start": (now - timedelta(hours=1)).isoformat(), "registration_end": (now + timedelta(days=3)).isoformat(),
        "eligible_locations": "Head Office", "active_statuses": "Active", "allowed_email_domains": "apistest.in",
    })
    assert r.status_code == 200, r.text
    eid = r.json()["id"]
    for action in ("approve", "open_registration"):
        r = c.post(f"/api/v1/events/{eid}/actions/{action}")
        assert r.status_code == 200, r.text
    return eid


NAMES = {"E001": ("Asha Rao", "asha@apistest.in", "Finance"), "E002": ("Vikram Singh", "vikram@apistest.in", "Sales"),
         "E003": ("Neha Gupta", "neha@apistest.in", "IT"), "E004": ("Rahul Mehta", "rahul@apistest.in", "HR")}


def register(code: str, **extra):
    name, email, dept = NAMES[code]
    body = {"employee_code": code, "name": name, "email": email, "department": dept, "consent": True,
            "wishlist": f"Wishlist of {code}"}
    body.update(extra)
    return TestClient(app).post("/api/v1/public/register", json=body)


def confirm(token: str):
    return TestClient(app).post("/api/v1/public/confirm", json={"token": token})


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
    # Invitations point to the shared registration form; there is no employee login.
    assert "/register" in outbox_file(f"invitation_{eid}_")

    # Each employee fills the form once and confirms from their inbox.
    emp_ids = {e["employee_code"]: e["id"] for e in emps}
    for code in ("E001", "E002", "E003", "E004"):
        r = register(code)
        assert r.status_code == 200 and r.json()["status"] == "registered", r.text
    tick(client)
    for code in ("E001", "E002", "E003", "E004"):
        token = extract_token(outbox_file(f"registration_received_{eid}_{emp_ids[code]}_"))
        assert confirm(token).json()["status"] == "confirmed"
        assert confirm(token).json()["status"] == "already_confirmed"  # safe to click twice
    # Master records are never overwritten by the form, and nobody can register twice.
    assert register("E001", name="Someone Else").json()["status"] == "already_registered"
    # HR withdraws and re-registers on an employee's behalf; anonymous callers cannot reach admin APIs.
    regs = {r["employee_code"]: r for r in client.get(f"/api/v1/events/{eid}/registrations").json()["items"]}
    assert regs["E001"]["name"] == "Asha Rao"
    r = client.post(f"/api/v1/events/{eid}/employees/{emp_ids['E004']}/registration", json={"action": "withdraw"})
    assert r.status_code == 200, r.text
    r = client.post(f"/api/v1/events/{eid}/employees/{emp_ids['E004']}/registration", json={"action": "register"})
    assert r.status_code == 200, r.text
    assert TestClient(app).get("/api/v1/employees").status_code == 401
    sessions = {"E001": 1, "E002": 1, "E003": 1, "E004": 1}

    # Cannot approve participants while registration is open.
    assert client.post(f"/api/v1/events/{eid}/participants/approve").status_code == 409
    assert client.post(f"/api/v1/events/{eid}/actions/close_registration").status_code == 200
    # Registration closed: the form refuses.
    assert register("E002").status_code == 409

    v = client.get(f"/api/v1/events/{eid}/participants/validation").json()
    assert v["ok"] and v["final_participants"] == 4
    assert client.post(f"/api/v1/events/{eid}/participants/approve").status_code == 200

    # Release must follow generate + approval.
    assert client.post(f"/api/v1/events/{eid}/assignments/release").status_code == 409
    r = client.post(f"/api/v1/events/{eid}/assignments/generate")
    assert r.status_code == 200, r.text
    assert r.json()["validation"]["valid"] and r.json()["count"] == 4
    assert client.post(f"/api/v1/events/{eid}/assignments/release").status_code == 409  # not approved
    approve_draw(client, eid)
    # Regenerating clears the approval.
    client.post(f"/api/v1/events/{eid}/assignments/generate")
    assert client.post(f"/api/v1/events/{eid}/assignments/release").status_code == 409
    approve_draw(client, eid)

    assert client.get(f"/api/v1/events/{eid}/assignments/preview").status_code == 400  # no reason given
    preview = client.get(f"/api/v1/events/{eid}/assignments/preview", params={"reason": "Flow test check of the draw"}).json()["items"]
    mapping = {p["santa_code"]: p["recipient_name"] for p in preview}

    r = client.post(f"/api/v1/events/{eid}/assignments/release")
    assert r.status_code == 200 and r.json()["queued"] == 4
    # Released: no regeneration, no second release.
    assert client.post(f"/api/v1/events/{eid}/assignments/generate").status_code == 409
    assert client.post(f"/api/v1/events/{eid}/assignments/release").status_code == 409
    tick(client)

    # Each participant's email names exactly their own colleague.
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


def test_lost_confirmation_email_is_resent_not_duplicated(client):
    eid = setup_event(client)
    assert register("E001").json()["status"] == "registered"
    r = register("E001")
    assert r.json()["status"] == "already_registered" and "again" in r.json()["message"]
    assert register("E001").json()["status"] == "already_registered"
    tick(client)
    msgs = [m for m in outbox_messages() if "registration_received" in m]
    assert len(msgs) == 2  # original + one resend this hour
    regs = client.get(f"/api/v1/events/{eid}/registrations").json()["items"]
    assert len([r for r in regs if r["employee_code"] == "E001"]) == 1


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
