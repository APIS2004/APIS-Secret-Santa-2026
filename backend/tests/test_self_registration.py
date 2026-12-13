"""Shared-link self-registration, duplicate prevention, email verification and date-driven automation."""

from datetime import date, datetime, timedelta, timezone

from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.database import SessionLocal
from app.main import app
from app.models import EmailJob, Event, Registration
from app.services.automation import run_event
from tests.conftest import extract_token, login, outbox_file, approve_draw, approver

NOW = datetime.now(timezone.utc)
PEOPLE = [
    ("A100", "Asha Rao", "asha@apistest.in", "Finance"),
    ("A101", "Vikram Singh", "vikram@apistest.in", "Sales"),
    ("A102", "Neha Gupta", "neha@apistest.in", "IT"),
    ("A103", "Rahul Mehta", "rahul@apistest.in", "HR"),
]


def tick(c):
    r = c.post("/api/v1/internal/tick", headers={"x-cron-secret": "cron-secret-for-tests-123456"})
    assert r.status_code == 200, r.text
    return r.json()


def make_event(c: TestClient, **overrides) -> int:
    login(c)
    body = {
        "name": "APIS Secret Santa 2026", "event_date": (NOW + timedelta(days=10)).date().isoformat(),
        "registration_start": (NOW - timedelta(hours=1)).isoformat(), "registration_end": (NOW + timedelta(days=2)).isoformat(),
        "assignment_release_at": (NOW + timedelta(days=3)).isoformat(), "gift_budget": "Rs 300-500",
        "allowed_email_domains": "apistest.in", "departments": "Finance, Sales, IT, HR",
    }
    body.update(overrides)
    r = c.post("/api/v1/events", json=body)
    assert r.status_code == 200, r.text
    eid = r.json()["id"]
    assert c.post(f"/api/v1/events/{eid}/actions/approve").status_code == 200
    assert c.post(f"/api/v1/events/{eid}/actions/open_registration").status_code == 200
    return eid


def self_register(code, name, email, dept, **extra):
    body = {"employee_code": code, "name": name, "email": email, "department": dept, "consent": True,
            "gift_preference": "Books", "interests": "Cricket", "avoid": "Chocolate", "wishlist": "A good novel"}
    body.update(extra)
    return TestClient(app).post("/api/v1/public/register", json=body)


def verify(eid: int, emp_id: int) -> None:
    msg = outbox_file(f"registration_received_{eid}_{emp_id}_")
    r = TestClient(app).post("/api/v1/public/confirm", json={"token": extract_token(msg)})
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "confirmed"


def emp_ids(c) -> dict[str, int]:
    return {e["employee_code"]: e["id"] for e in c.get("/api/v1/employees").json()["items"]}


def test_public_event_info(client):
    assert TestClient(app).get("/api/v1/public/event").json() == {"event": None}
    make_event(client)
    ev = TestClient(app).get("/api/v1/public/event").json()["event"]
    assert ev["registration_open"] and ev["departments"] == ["Finance", "Sales", "IT", "HR"]
    assert ev["allowed_email_domains"] == ["apistest.in"]


def test_self_registration_and_no_duplicates(client):
    eid = make_event(client)
    for p in PEOPLE:
        r = self_register(*p)
        assert r.status_code == 200 and r.json()["status"] == "registered", r.text

    # Same person again: no second registration, a sign-in link is emailed instead.
    r = self_register(*PEOPLE[0])
    assert r.json()["status"] == "already_registered"
    # Lower-case employee ID and upper-case email are the same person.
    r = self_register("a100", "Asha Rao", "ASHA@apistest.in", "Finance")
    assert r.json()["status"] == "already_registered"
    # Email already used by another employee ID.
    assert self_register("A999", "Someone", "asha@apistest.in", "IT").status_code == 409
    # Employee ID already registered with another email.
    assert self_register("A100", "Asha Rao", "other@apistest.in", "Finance").status_code == 409
    # Non-company email domain.
    assert self_register("A200", "Outsider", "x@gmail.com", "IT").status_code == 400
    # Honeypot field filled: silently ignored.
    assert self_register("A300", "Bot", "bot@apistest.in", "IT", website="spam").status_code == 200
    # Consent required.
    assert self_register("A301", "No Consent", "nc@apistest.in", "IT", consent=False).status_code == 400

    with SessionLocal() as db:
        assert db.scalar(select(func.count(Registration.id)).where(Registration.event_id == eid)) == 4

    # HR sees the details straight away (the portal polls this endpoint).
    regs = client.get(f"/api/v1/events/{eid}/registrations").json()["items"]
    assert len(regs) == 4 and all(r["source"] == "self" and not r["email_verified"] for r in regs)
    assert regs[0]["interests"] == "Cricket" and regs[0]["avoid"] == "Chocolate"


def test_unverified_registrations_are_excluded(client):
    eid = make_event(client)
    for p in PEOPLE:
        self_register(*p)
    tick(client)
    ids = emp_ids(client)
    client.post(f"/api/v1/events/{eid}/actions/close_registration")
    v = client.get(f"/api/v1/events/{eid}/participants/validation").json()
    assert v["final_participants"] == 0 and len(v["unverified"]) == 4 and not v["ok"]
    for code in ("A100", "A101", "A102"):
        verify(eid, ids[code])
    v = client.get(f"/api/v1/events/{eid}/participants/validation").json()
    assert v["final_participants"] == 3 and len(v["unverified"]) == 1 and v["ok"]


def test_registration_closed_rejects(client):
    eid = make_event(client)
    client.post(f"/api/v1/events/{eid}/actions/close_registration")
    assert self_register(*PEOPLE[0]).status_code == 409


def test_automation_runs_whole_event(client):
    event_day = (NOW + timedelta(days=10)).date()
    eid = make_event(client, event_date=event_day.isoformat())
    for p in PEOPLE:
        self_register(*p)
    tick(client)
    ids = emp_ids(client)
    for code in ids:
        verify(eid, ids[code])

    # Invalid schedule cannot be armed.
    bad = client.put(f"/api/v1/events/{eid}", json={"assignment_release_at": (NOW + timedelta(days=1)).isoformat()})
    assert bad.status_code == 200
    assert client.post(f"/api/v1/events/{eid}/automation/arm").status_code == 409
    client.put(f"/api/v1/events/{eid}", json={"assignment_release_at": (NOW + timedelta(days=3)).isoformat()})
    r = client.post(f"/api/v1/events/{eid}/automation/arm")
    assert r.status_code == 200, r.text
    assert r.json()["automation_enabled"]

    def advance(to: datetime) -> list[str]:
        with SessionLocal() as db:
            ev = db.get(Event, eid)
            ran = run_event(db, ev, now=to)
            db.commit()
            return ran

    assert advance(NOW) == []  # nothing due yet
    assert advance(NOW + timedelta(days=2, hours=1)) == ["close_registration"]
    with SessionLocal() as db:
        assert db.get(Event, eid).status == "REGISTRATION_CLOSED"
    # Registration closed: public form refuses.
    assert self_register("A500", "Late", "late@apistest.in", "IT").status_code == 409

    # The system generates the draw but never releases it until a person approves.
    assert advance(NOW + timedelta(days=3, hours=1)) == ["release_assignments:awaiting_approval"]
    assert advance(NOW + timedelta(days=3, hours=1, minutes=5)) == ["release_assignments:awaiting_approval"]
    with SessionLocal() as db:
        ev = db.get(Event, eid)
        assert ev.status == "ASSIGNMENTS_GENERATED" and ev.assignments_generated_by is None
        assert db.scalar(select(func.count(EmailJob.id)).where(EmailJob.template == "assignment")) == 0
    assert approver(client).post(f"/api/v1/events/{eid}/assignments/approve").status_code == 200
    assert advance(NOW + timedelta(days=3, hours=1, minutes=10)) == ["release_assignments"]
    with SessionLocal() as db:
        ev = db.get(Event, eid)
        assert ev.status == "ASSIGNMENTS_RELEASED" and ev.assignment_version == 1
        n = db.scalar(select(func.count(EmailJob.id)).where(EmailJob.event_id == eid, EmailJob.template == "assignment"))
        assert n == 4
        hr = db.scalar(select(func.count(EmailJob.id)).where(EmailJob.template == "hr_summary"))
        # Closed and awaiting-approval (sent once, not every tick) go to the one admin who existed then;
        # released goes to both admins.
        assert hr == 1 + 1 + 2
    # Running again at the same time does nothing (no duplicates).
    assert advance(NOW + timedelta(days=3, hours=2)) == []

    # Gift reminder 3 days before, at 10:00 IST.
    assert advance(datetime.combine(event_day - timedelta(days=3), datetime.min.time(), tzinfo=timezone.utc)
                   + timedelta(hours=5)) == ["gift_reminder"]
    # Skipping ahead to event day sends only the event-day email, not a burst.
    assert advance(datetime.combine(event_day, datetime.min.time(), tzinfo=timezone.utc) + timedelta(hours=4)) == ["celebration"]
    with SessionLocal() as db:
        done = db.get(Event, eid).automation_done
        assert done["final_reminder"]["outcome"] == "skipped"
    assert advance(datetime.combine(event_day, datetime.min.time(), tzinfo=timezone.utc) + timedelta(hours=12)) == ["feedback_request"]
    with SessionLocal() as db:
        assert db.get(Event, eid).status == "EVENT_COMPLETED"
        assert db.scalar(select(func.count(EmailJob.id)).where(EmailJob.template == "celebration")) == 4

    tick(client)
    # Assignment email includes the recipient's preferences.
    body = outbox_file(f"assignment_{eid}_{ids['A100']}_v1")
    assert "Please avoid" in body and "Chocolate" in body


def test_automation_halts_and_alerts_hr(client):
    eid = make_event(client)
    self_register(*PEOPLE[0])  # only one participant: allocation impossible
    tick(client)
    verify(eid, emp_ids(client)["A100"])
    assert client.post(f"/api/v1/events/{eid}/automation/arm").status_code == 200
    with SessionLocal() as db:
        ev = db.get(Event, eid)
        run_event(db, ev, now=NOW + timedelta(days=4))
        db.commit()
        ev = db.get(Event, eid)
        assert not ev.automation_enabled and "release_assignments" in (ev.automation_error or "")
        assert ev.status == "REGISTRATION_CLOSED"
        titles = [j.context.get("title") for j in db.scalars(select(EmailJob).where(EmailJob.template == "hr_summary"))]
        assert "Automation stopped: action needed" in titles


def test_schedule_date_check():
    from app.services.automation import validate_schedule

    e = Event(name="x", registration_end=NOW + timedelta(days=2), assignment_release_at=NOW + timedelta(days=1),
              event_date=date.today() + timedelta(days=10))
    assert any("after registration closes" in p for p in validate_schedule(e))


def test_confirmation_reminders_and_calendar(client):
    eid = make_event(client, venue="Board room, 4th floor")
    for p in PEOPLE:
        self_register(*p)
    tick(client)
    ids = emp_ids(client)
    verify(eid, ids["A100"])
    r = client.post(f"/api/v1/events/{eid}/registrations/remind-unconfirmed")
    assert r.status_code == 200 and r.json()["queued"] == 3
    # Same hour again: no duplicates.
    assert client.post(f"/api/v1/events/{eid}/registrations/remind-unconfirmed").json()["queued"] == 0

    assert client.post(f"/api/v1/events/{eid}/automation/arm").status_code == 200
    with SessionLocal() as db:
        ev = db.get(Event, eid)
        assert run_event(db, ev, now=NOW + timedelta(days=1, hours=1)) == ["confirmation_reminder"]
        db.commit()
        n = db.scalar(select(func.count(EmailJob.id)).where(EmailJob.template == "confirmation_reminder"))
        assert n == 6  # 3 from HR + 3 automatic

    ics = TestClient(app).get("/api/v1/public/event.ics")
    assert ics.status_code == 200 and ics.headers["content-type"].startswith("text/calendar")
    assert "DTSTART;VALUE=DATE:" in ics.text and r"Board room\, 4th floor" in ics.text


PNG = (b"\x89PNG\r\n\x1a\n" + b"\x00" * 64)


def test_gift_photo_upload_view_and_email(client):
    import base64

    eid = make_event(client)
    data = "data:image/png;base64," + base64.b64encode(PNG).decode()
    assert self_register(*PEOPLE[0], gift_image=data).status_code == 200
    # Wrong file type disguised as an image is refused.
    bad = "data:image/png;base64," + base64.b64encode(b"<svg onload=alert(1)>").decode()
    assert self_register(*PEOPLE[1], gift_image=bad).status_code == 400
    for p in PEOPLE[1:]:
        self_register(*p)
    tick(client)
    ids = emp_ids(client)
    for code in ids:
        verify(eid, ids[code])
    regs = {r["employee_code"]: r for r in client.get(f"/api/v1/events/{eid}/registrations").json()["items"]}
    assert regs["A100"]["has_image"] and not regs["A101"]["has_image"]
    img = client.get(f"/api/v1/events/{eid}/registrations/{regs['A100']['id']}/image")
    assert img.status_code == 200 and img.headers["content-type"] == "image/png" and img.content == PNG
    assert TestClient(app).get(f"/api/v1/events/{eid}/registrations/{regs['A100']['id']}/image").status_code == 401

    # HR corrects a detail for an employee (no employee login exists).
    r = client.put(f"/api/v1/events/{eid}/registrations/{regs['A101']['id']}", json={"avoid": "Nothing with nuts"})
    assert r.status_code == 200 and r.json()["avoid"] == "Nothing with nuts"

    client.post(f"/api/v1/events/{eid}/actions/close_registration")
    client.post(f"/api/v1/events/{eid}/participants/approve")
    client.post(f"/api/v1/events/{eid}/assignments/generate")
    approve_draw(client, eid)
    assert client.post(f"/api/v1/events/{eid}/assignments/release").status_code == 200
    tick(client)
    with SessionLocal() as db:
        from app.models import Assignment
        santa = db.scalar(select(Assignment.santa_employee_id).where(Assignment.recipient_employee_id == ids["A100"]))
    raw = outbox_file(f"assignment_{eid}_{santa}_v1")
    assert "cid:gift-image" in raw and "Content-ID: <gift-image>" in raw
    # Details lock once assignments are out.
    assert client.put(f"/api/v1/events/{eid}/registrations/{regs['A101']['id']}", json={"avoid": "x"}).status_code == 409


def test_feedback_link_without_login(client):
    eid = make_event(client)
    for p in PEOPLE:
        self_register(*p)
    tick(client)
    ids = emp_ids(client)
    for code in ids:
        verify(eid, ids[code])
    client.post(f"/api/v1/events/{eid}/actions/close_registration")
    client.post(f"/api/v1/events/{eid}/participants/approve")
    client.post(f"/api/v1/events/{eid}/assignments/generate")
    approve_draw(client, eid)
    client.post(f"/api/v1/events/{eid}/assignments/release")
    r = client.post(f"/api/v1/events/{eid}/campaigns/run-now", json={"campaign": "feedback_request"})
    assert r.status_code == 200, r.text
    tick(client)
    token = extract_token(outbox_file(f"feedback_request_{eid}_{ids['A100']}"))
    info = TestClient(app).get(f"/api/v1/public/feedback?token={token}").json()
    assert info["name"] == "Asha" and info["submitted"] is False
    assert TestClient(app).post("/api/v1/public/feedback", json={"token": token, "rating": 5, "comments": "Lovely"}).status_code == 200
    assert TestClient(app).get(f"/api/v1/public/feedback?token={token}").json()["submitted"] is True
