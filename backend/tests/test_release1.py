"""Release 1 journey: master import preview, prefilled registration, personal page, Golden Gift, gift register, HR ops.

The master below is synthetic but has the same shape as the real HO list: the same headers, no location or status
columns, one employee with a personal address and one with no email.
"""

import io
from datetime import datetime, timedelta, timezone

from fastapi.testclient import TestClient
from openpyxl import Workbook
from sqlalchemy import select

from app.database import SessionLocal
from app.main import app
from app.models import Assignment, Employee
from tests.conftest import approve_draw, extract_token, login, outbox_file, outbox_messages

NOW = datetime.now(timezone.utc)
HEADERS = ["Sr. no.", "Employee Code", "Employee Name", "Department ", "Designation", "Category", "Cadre", "Grade", "Email Id"]
ROWS = [
    [1, "HO0001", "Asha Rao", "Finance & Accounts", "Manager", "HO", "M", "M2", "asha.rao@apisindia.com"],
    [2, "HO0002", "Vikram Singh", "Marketing", "Executive", "HO", "O", "O5", "Vikram.Singh@apisindia.com"],
    [3, "HO0003", "Neha Gupta", "Information Technology", "Engineer", "HO", "O", "O4", "neha.personal@gmail.com"],
    [4, "NA0004", "RAHUL MEHTA", "Admin & Facilities", None, "HO", None, None, None],
    [5, "SL00005", "Kiran Das", "Sales", "Area Manager", "Sales", "M", "M1", "kiran.das@apisindia.com"],
]


def master_xlsx() -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.append(HEADERS)
    for r in ROWS:
        ws.append(r)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def upload(c: TestClient, commit: bool):
    return c.post("/api/v1/employees/import", data={"commit": str(commit).lower()},
                  files={"file": ("HO manpower list.xlsx", master_xlsx(),
                                  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")})


def tick(c):
    assert c.post("/api/v1/internal/tick", headers={"x-cron-secret": "cron-secret-for-tests-123456"}).status_code == 200


def open_event(c: TestClient) -> int:
    r = c.post("/api/v1/events", json={
        "name": "APIS Secret Santa 2026", "event_date": (NOW + timedelta(days=10)).date().isoformat(),
        "registration_start": (NOW - timedelta(hours=1)).isoformat(), "registration_end": (NOW + timedelta(days=2)).isoformat(),
        "assignment_release_at": (NOW + timedelta(days=3)).isoformat(), "gift_budget": "Rs 500",
        "allowed_email_domains": "apisindia.com", "require_master_match": True,
    })
    assert r.status_code == 200, r.text
    eid = r.json()["id"]
    for action in ("approve", "open_registration"):
        assert c.post(f"/api/v1/events/{eid}/actions/{action}").status_code == 200
    return eid


def register(code: str, **extra):
    body = {"employee_code": code, "consent": True, "gift_preference": "Books", "interests": "Music", "avoid": "Perfume"}
    body.update(extra)
    return TestClient(app).post("/api/v1/public/register", json=body)


def confirm(eid: int, emp_id: int) -> TestClient:
    """Clicks the emailed link in a fresh browser; returns that browser, now signed in to the personal page."""
    browser = TestClient(app)
    token = extract_token(outbox_file(f"registration_received_{eid}_{emp_id}_"))
    r = browser.post("/api/v1/public/confirm", json={"token": token})
    assert r.status_code == 200, r.text
    browser.headers["x-csrf-token"] = browser.get("/api/v1/portal/me").json()["csrf_token"]
    return browser


def ids() -> dict[str, int]:
    with SessionLocal() as db:
        return {e.employee_code: e.id for e in db.scalars(select(Employee))}


def test_master_import_preview_then_commit(client):
    login(client)
    open_event(client)
    r = upload(client, commit=False)
    assert r.status_code == 200, r.text
    p = r.json()
    assert not p["committed"] and p["total_rows"] == 5 and p["created"] == 5
    assert p["columns"]["email"] == "Email Id" and p["columns"]["department"] == "Department"
    assert p["defaults_applied"] == {"location": "Head Office", "employment_status": "Active"}
    assert p["missing_email"] == ["NA0004 RAHUL MEHTA"]
    assert p["personal_email"] == ["HO0003 Neha Gupta"]
    assert client.get("/api/v1/employees").json()["total"] == 0  # preview saved nothing

    r = upload(client, commit=True)
    assert r.json()["committed"] and r.json()["created"] == 5
    emps = {e["employee_code"]: e for e in client.get("/api/v1/employees").json()["items"]}
    assert emps["HO0002"]["email"] == "vikram.singh@apisindia.com"
    assert emps["HO0001"]["eligible"] and emps["HO0003"]["eligible"]
    assert emps["NA0004"]["ineligible_reasons"] == ["Missing email"]
    # Importing the same file again changes nothing.
    again = upload(client, commit=True).json()
    assert again["created"] == 0 and again["unchanged"] == 5


def test_employee_journey_end_to_end(client):
    login(client)
    eid = open_event(client)
    upload(client, commit=True)
    emp = ids()

    # Step 1: find yourself. Only the first name and a masked email come back (PRV-01):
    # an anonymous caller must not learn a colleague's full name, department or designation.
    anon = TestClient(app)
    found = anon.post("/api/v1/public/lookup", json={"employee_code": "ho0001"}).json()
    assert found["found"] and found["first_name"] == "Asha" and found["email_masked"] == "a******o@apisindia.com"
    assert not found["needs_email"] and found["registration_status"] is None
    assert not {"name", "department", "designation", "reasons"} & set(found)
    assert anon.post("/api/v1/public/lookup", json={"employee_code": "XX999"}).json() == {"found": False, "require_master_match": True}
    assert anon.post("/api/v1/public/lookup", json={"employee_code": "NA0004"}).json()["needs_email"]

    # Unknown codes are refused when the master is required.
    assert register("XX999", name="Stranger", email="x@apisindia.com", department="IT").status_code == 409
    # Someone cannot redirect a colleague's confirmation to their own inbox.
    assert register("HO0001", email="someone.else@apisindia.com").status_code == 409

    # Master email is used without typing it; a personal address from the master is accepted as is.
    for code in ("HO0001", "HO0002", "HO0003", "SL00005"):
        r = register(code)
        assert r.status_code == 200 and r.json()["status"] == "registered", r.text
    # The employee with no email in the master gives one; HR sees it flagged.
    assert register("NA0004").status_code == 400
    assert register("NA0004", email="rahul.m@gmail.com").json()["status"] == "registered"
    emps = {e["employee_code"]: e for e in client.get("/api/v1/employees").json()["items"]}
    assert emps["NA0004"]["email_source"] == "employee" and emps["HO0001"]["email_source"] == "master"
    # No duplicates.
    assert register("HO0001").json()["status"] == "already_registered"
    tick(client)

    # Clicking the confirmation link opens the personal page.
    pages = {code: confirm(eid, emp[code]) for code in ("HO0001", "HO0002", "HO0003", "NA0004", "SL00005")}
    me = pages["HO0001"].get("/api/v1/portal/me").json()
    assert me["stage"] == "waiting" and me["employee"]["first_name"] == "Asha" and me["can_edit_wishes"]
    assert me["registration"]["gift_preference"] == "Books"
    assert TestClient(app).get("/api/v1/portal/me").status_code == 401

    # Wishes can change before the draw; the CSRF header is required.
    r = pages["HO0002"].put("/api/v1/portal/wishes", json={"gift_preference": "Indoor plant", "avoid": "Sweets"})
    assert r.status_code == 200 and r.json()["registration"]["gift_preference"] == "Indoor plant"
    nocsrf = TestClient(app, cookies=pages["HO0002"].cookies)
    assert nocsrf.put("/api/v1/portal/wishes", json={"gift_preference": "x"}).status_code == 403

    # One person withdraws while registration is open.
    assert pages["SL00005"].post("/api/v1/portal/withdraw").json()["stage"] == "not_registered"

    # HR posts an announcement; it shows on every personal page.
    a = client.post(f"/api/v1/events/{eid}/announcements", json={"title": "Gift desk opens 22 Dec", "body": "Reception, 10 to 6."})
    assert a.status_code == 200
    assert pages["HO0003"].get("/api/v1/portal/me").json()["announcements"][0]["title"] == "Gift desk opens 22 Dec"

    # Before release nobody can open a match.
    assert pages["HO0001"].get("/api/v1/portal/assignment").status_code == 404

    client.post(f"/api/v1/events/{eid}/actions/close_registration")
    assert client.post(f"/api/v1/events/{eid}/participants/approve").status_code == 200
    assert client.post(f"/api/v1/events/{eid}/assignments/generate").status_code == 200
    approve_draw(client, eid)
    assert client.post(f"/api/v1/events/{eid}/assignments/release").json()["queued"] == 4
    assert pages["HO0002"].put("/api/v1/portal/wishes", json={"gift_preference": "late"}).status_code == 409

    # The Golden Gift: each Santa sees exactly one colleague, never themselves, all different.
    recipients = {}
    names = {"HO0001": "Asha Rao", "HO0002": "Vikram Singh", "HO0003": "Neha Gupta", "NA0004": "RAHUL MEHTA"}
    for code in names:
        me = pages[code].get("/api/v1/portal/me").json()
        assert me["stage"] == "revealed" and me["assignment_available"]
        g = pages[code].get("/api/v1/portal/assignment").json()
        assert g["recipient_name"] in names.values() and g["recipient_name"] != names[code]
        recipients[code] = g["recipient_name"]
        if g["recipient_name"] == "Vikram Singh":
            assert g["gift_preference"] == "Indoor plant" and g["avoid"] == "Sweets"
    assert len(set(recipients.values())) == 4
    # The withdrawn employee has no match.
    assert pages["SL00005"].get("/api/v1/portal/assignment").status_code == 404

    # Gift register: Santa marks ready, HR marks dropped; it never names recipients.
    assert pages["HO0001"].post("/api/v1/portal/gift-ready", json={"ready": True}).json()["registration"]["gift_ready"]
    reg = client.get(f"/api/v1/events/{eid}/gifts").json()
    assert reg["total"] == 4 and reg["ready"] == 1
    assert not any(n in str(reg) for n in ("recipient",))
    assert client.post(f"/api/v1/events/{eid}/gifts/{emp['HO0002']}", json={"dropped": True}).status_code == 200
    reg = client.get(f"/api/v1/events/{eid}/gifts").json()
    assert reg["dropped"] == 1 and reg["ready"] == 2

    # Match emails carry a personal link back to the page.
    tick(client)
    mail = outbox_file(f"assignment_{eid}_{emp['HO0001']}_v1")
    assert "/santa/open?token=" in mail.replace("=\n", "").replace("=3D", "=")

    # Event day: before the exchange day there is no event-day screen and Santas cannot be revealed.
    assert pages["HO0001"].get("/api/v1/portal/me").json()["event_day"] is None
    assert client.post(f"/api/v1/events/{eid}/reveal-santas", json={"revealed": True}).status_code == 409
    assert client.get(f"/api/v1/events/{eid}").json()["can_reveal_santas"] is False

    from app.api.v1.events import ist_today
    r = client.put(f"/api/v1/events/{eid}", json={"event_date": ist_today().isoformat(), "event_time": "4:00 pm"})
    assert r.status_code == 200 and r.json()["can_reveal_santas"] is True
    me = pages["HO0001"].get("/api/v1/portal/me").json()
    assert me["event_day"] == "today" and me["event"]["event_time"] == "4:00 pm" and me["santa_revealed"] is False
    assert pages["HO0001"].get("/api/v1/portal/my-santa").status_code == 404

    # HR reveals: each participant sees only who gave to them, which is the inverse of the draw.
    assert client.post(f"/api/v1/events/{eid}/reveal-santas", json={"revealed": True}).json()["santas_revealed_at"]
    for code in names:
        me = pages[code].get("/api/v1/portal/me").json()
        assert me["santa_revealed"] is True
        santa = pages[code].get("/api/v1/portal/my-santa").json()["santa_name"]
        santa_code = next(k for k, v in names.items() if v == santa)
        assert recipients[santa_code] == names[code]
    # The withdrawn employee learns nothing.
    assert pages["SL00005"].get("/api/v1/portal/my-santa").status_code == 404
    # HR can hide it again.
    assert client.post(f"/api/v1/events/{eid}/reveal-santas", json={"revealed": False}).json()["santas_revealed_at"] is None
    assert pages["HO0002"].get("/api/v1/portal/my-santa").status_code == 404


def test_request_link_and_open_page(client):
    login(client)
    eid = open_event(client)
    upload(client, commit=True)
    emp = ids()
    register("HO0001")
    tick(client)
    anon = TestClient(app)
    generic = anon.post("/api/v1/portal/request-link", json={"employee_code": "HO0002"}).json()
    assert "email_masked" not in generic  # not registered: nothing revealed, nothing sent
    r = anon.post("/api/v1/portal/request-link", json={"employee_code": "ho0001"}).json()
    assert r["email_masked"] == "a******o@apisindia.com"
    anon.post("/api/v1/portal/request-link", json={"employee_code": "HO0001"})  # pressing twice sends one email
    tick(client)
    links = [m for m in outbox_messages() if "Your Secret Santa page" in m]
    assert len(links) == 1
    token = extract_token(links[0])
    phone, desk = TestClient(app), TestClient(app)
    assert phone.post("/api/v1/portal/session", json={"token": token}).status_code == 200
    assert desk.post("/api/v1/portal/session", json={"token": token}).status_code == 200  # works on two devices
    me = desk.get("/api/v1/portal/me").json()
    assert me["employee"]["employee_code"] == "HO0001" and me["registration"]["confirmed"]  # the link proved the inbox
    assert anon.post("/api/v1/portal/session", json={"token": "x" * 43}).status_code == 400
    assert eid


def test_readiness_checklist(client):
    login(client)
    eid = open_event(client)
    t = client.get(f"/api/v1/events/{eid}/tasks").json()
    assert t["total"] >= 20 and t["done"] == 0
    first = t["items"][0]
    assert first["due_date"] is not None and first["owner"] == "HR"
    r = client.put(f"/api/v1/events/{eid}/tasks/{first['id']}", json={"status": "done", "owner": "Abhay", "notes": "Agreed"})
    assert r.status_code == 200 and r.json()["status"] == "done"
    assert client.put(f"/api/v1/events/{eid}/tasks/{first['id']}", json={"status": "maybe"}).status_code == 400
    new = client.post(f"/api/v1/events/{eid}/tasks", json={"title": "Order the cake", "category": "Event day"}).json()
    assert client.get(f"/api/v1/events/{eid}/tasks").json()["total"] == t["total"] + 1
    assert client.delete(f"/api/v1/events/{eid}/tasks/{new['id']}").status_code == 200
    assert client.get(f"/api/v1/events/{eid}/tasks").json()["done"] == 1


def test_do_not_pair_rules_and_withdrawal_after_the_draw(client):
    login(client)
    eid = open_event(client)
    upload(client, commit=True)
    emp = ids()
    codes = ("HO0001", "HO0002", "HO0003", "SL00005")
    for code in codes:
        assert register(code).status_code == 200
    assert register("NA0004", email="rahul.m@gmail.com").status_code == 200
    codes = (*codes, "NA0004")
    tick(client)
    pages = {c: confirm(eid, emp[c]) for c in codes}

    # HR adds a "do not pair" rule; duplicates and self-pairs are refused.
    r = client.post(f"/api/v1/events/{eid}/exclusions", json={"employee_a_id": emp["HO0002"], "employee_b_id": emp["HO0001"], "reason": "Same family"})
    assert r.status_code == 200 and {p["employee_code"] for p in r.json()["people"]} == {"HO0001", "HO0002"}
    assert client.post(f"/api/v1/events/{eid}/exclusions", json={"employee_a_id": emp["HO0001"], "employee_b_id": emp["HO0002"]}).status_code == 409
    assert client.post(f"/api/v1/events/{eid}/exclusions", json={"employee_a_id": emp["HO0001"], "employee_b_id": emp["HO0001"]}).status_code == 400
    assert len(client.get(f"/api/v1/events/{eid}/exclusions").json()["items"]) == 1

    # Before the draw, withdrawing "after the draw" is refused.
    assert client.post(f"/api/v1/events/{eid}/participants/{emp['HO0003']}/withdraw-after-draw",
                       json={"reason": "Leaving the company"}).status_code == 409

    client.post(f"/api/v1/events/{eid}/actions/close_registration")
    assert client.post(f"/api/v1/events/{eid}/participants/approve").status_code == 200
    for _ in range(10):  # the rule holds on every draw
        assert client.post(f"/api/v1/events/{eid}/assignments/generate").json()["validation"]["valid"]
        with SessionLocal() as db:
            pairs = {(a.santa_employee_id, a.recipient_employee_id) for a in db.scalars(select(Assignment).where(Assignment.event_id == eid))}
        assert (emp["HO0001"], emp["HO0002"]) not in pairs and (emp["HO0002"], emp["HO0001"]) not in pairs
    approve_draw(client, eid)
    assert client.post(f"/api/v1/events/{eid}/assignments/release").json()["queued"] == 5
    # Rules are frozen once the draw is out.
    assert client.post(f"/api/v1/events/{eid}/exclusions", json={"employee_a_id": emp["HO0003"], "employee_b_id": emp["SL00005"]}).status_code == 409

    before = {c: pages[c].get("/api/v1/portal/assignment").json()["recipient_name"] for c in codes}
    leaver = "HO0003"
    santa_of_leaver = next(c for c, r in before.items() if r == "Neha Gupta")
    pages[santa_of_leaver].post("/api/v1/portal/gift-ready", json={"ready": True})

    # A reason is required.
    assert client.post(f"/api/v1/events/{eid}/participants/{emp[leaver]}/withdraw-after-draw", json={"reason": "x"}).status_code == 422
    r = client.post(f"/api/v1/events/{eid}/participants/{emp[leaver]}/withdraw-after-draw", json={"reason": "Leaving the company on 20 Dec"})
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["validation"]["valid"] and out["validation"]["count"] == 4 and out["changed"] >= 1 and out["emails"] == out["changed"]

    # The leaver is out; nobody is matched with them; everyone else still has exactly one colleague.
    assert pages[leaver].get("/api/v1/portal/assignment").status_code == 404
    after = {c: pages[c].get("/api/v1/portal/assignment").json()["recipient_name"] for c in codes if c != leaver}
    assert "Neha Gupta" not in after.values() and len(set(after.values())) == 4
    changed = [c for c in after if after[c] != before[c]]
    assert santa_of_leaver in changed and len(changed) == out["changed"]
    # The Santa whose match changed starts again on "gift ready".
    assert pages[santa_of_leaver].get("/api/v1/portal/me").json()["registration"]["gift_ready"] is False

    # Only the affected Santas get a new email, which says the match changed.
    tick(client)
    for c in changed:
        mail = outbox_file(f"assignment_{eid}_{emp[c]}_v1_repair_{emp[leaver]}").replace("=\n", "")
        assert "has changed" in mail
    # Withdrawing the same person twice is refused.
    assert client.post(f"/api/v1/events/{eid}/participants/{emp[leaver]}/withdraw-after-draw",
                       json={"reason": "Leaving the company on 20 Dec"}).status_code == 409


def test_registration_url_comes_from_settings_and_localhost_is_refused_in_production():
    from app.core.config import Settings
    s = Settings(public_base_url="https://santa.apisindia.com/", environment="production")
    assert s.registration_url == "https://santa.apisindia.com/register"
    assert s.public_url_problem() is None
    assert Settings(public_base_url="http://localhost:5173", environment="production").public_url_problem()
    assert Settings(public_base_url="http://127.0.0.1:8765", environment="production").public_url_problem()
    assert Settings(public_base_url="http://localhost:5173", environment="development").public_url_problem() is None


def test_automation_plan_never_shows_a_passed_step_as_scheduled():
    from datetime import date, timedelta
    from app.models import Event, EventStatus
    from app.services.automation import plan_view
    from app.models import utcnow
    e = Event(name="x", status=EventStatus.EVENT_COMPLETED, automation_enabled=False, automation_done={},
              registration_start=utcnow() - timedelta(days=5), registration_end=utcnow() - timedelta(days=3),
              assignment_release_at=utcnow() - timedelta(days=2), event_date=date.today(),
              require_email_verification=True, send_gift_reminder=True, gift_reminder_days=3, send_final_reminder=True,
              send_event_day_email=True, send_feedback_request=True)
    states = {p["key"]: p["state"] for p in plan_view(e)}
    assert "scheduled" not in states.values()
    assert states["open_registration"] == "manual" and states["release_assignments"] == "manual"
    assert states["feedback_request"] == "passed"
    e.status = EventStatus.REGISTRATION_OPEN
    e.registration_end = utcnow() + timedelta(days=1)
    e.assignment_release_at = utcnow() + timedelta(days=2)
    e.event_date = date.today() + timedelta(days=9)
    states = {p["key"]: p["state"] for p in plan_view(e)}
    assert states["open_registration"] == "manual"
    assert states["close_registration"] == "paused"  # automation off: nothing will happen by itself
    e.automation_enabled = True
    assert {p["key"]: p["state"] for p in plan_view(e)}["close_registration"] == "scheduled"


def test_email_retry_is_bounded_and_never_sends_twice(db_reset, monkeypatch):
    """A temporary failure is retried later; success is recorded once; the same key never queues again;
    a permanent failure stops; an assignment email whose outcome is unknown is never resent by itself."""
    from datetime import timedelta
    from app.database import SessionLocal
    from app.models import EmailJob, EmailStatus, utcnow
    from app.services.email import service
    from app.services.email.providers import EmailSendError

    calls = []

    class Flaky:
        def __init__(self, outcomes): self.outcomes = outcomes
        def send(self, mail):
            calls.append(mail.to_email if hasattr(mail, "to_email") else mail)
            o = self.outcomes.pop(0)
            if isinstance(o, Exception): raise o
            return o

    ctx = {"title": "t", "lines": ["a"], "name": "HR"}
    with SessionLocal() as db:
        assert service.enqueue(db, key="k1", template="hr_summary", to_email="hr@apistest.in", context=ctx)
        assert not service.enqueue(db, key="k1", template="hr_summary", to_email="hr@apistest.in", context=ctx)
        db.commit()

        provider = Flaky([EmailSendError("timeout", permanent=False), "msg-1"])
        monkeypatch.setattr(service, "get_provider", lambda s: provider)
        assert service.process_email_queue(db)["results"] == {EmailStatus.PENDING: 1}
        job = db.scalar(service.select(EmailJob).where(EmailJob.idempotency_key == "k1"))
        assert job.next_attempt_at > utcnow()  # waits before retrying
        assert service.process_email_queue(db)["processed"] == 0  # not yet due
        job.next_attempt_at = utcnow() - timedelta(seconds=1); db.commit()
        assert service.process_email_queue(db)["results"] == {EmailStatus.ACCEPTED: 1}
        assert service.process_email_queue(db)["processed"] == 0  # accepted mail is never picked up again
        assert len(calls) == 2

        assert service.enqueue(db, key="k2", template="hr_summary", to_email="bad@apistest.in", context=ctx); db.commit()
        monkeypatch.setattr(service, "get_provider", lambda s: Flaky([EmailSendError("refused", permanent=True)]))
        assert service.process_email_queue(db)["results"] == {EmailStatus.FAILED: 1}

        # Crash mid-send: assignment email -> failed (check inbox first), other email -> retried.
        for key, tpl in (("k3", "assignment"), ("k4", "hr_summary")):
            db.add(EmailJob(idempotency_key=key, template=tpl, to_email="x@apistest.in", context=ctx,
                            status=EmailStatus.SENDING, attempts=1, next_attempt_at=utcnow(),
                            updated_at=utcnow() - timedelta(hours=2)))
        db.commit()
        assert service.recover_stuck_jobs(db) == 2
        states = {j.idempotency_key: j.status for j in db.scalars(service.select(EmailJob))}
        assert states["k3"] == EmailStatus.FAILED and states["k4"] == EmailStatus.PENDING
        assert service.retry_failed(db, None) == 1  # only k2: assignment k3 needs an explicit HR choice
