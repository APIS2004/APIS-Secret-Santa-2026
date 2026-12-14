"""Wishlist links and the anonymous Santa chat (synthetic employees only)."""

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.links import LinkError, clean_links
from tests.conftest import approve_draw, login
from tests.test_release1 import confirm, ids, open_event, register, tick, upload

CODES = ("HO0001", "HO0002", "HO0003", "NA0004")


def test_link_validation():
    assert clean_links(["amazon.in/dp/B0TEST", " https://www.example.com/a?b=1 ", "", "https://WWW.Example.com/a?b=1"]) == [
        "https://amazon.in/dp/B0TEST", "https://www.example.com/a?b=1"]
    assert clean_links([]) is None and clean_links(None) is None
    for bad in ("javascript:alert(1)", "data:text/html,hi", "ftp://example.com/x", "http://localhost/x", "http://127.0.0.1/x",
                "http://10.0.0.5/admin", "http://192.168.1.1", "https://user:pw@example.com", "https://intranet", "https://a b.com/x",
                "https://x.com/" + "a" * 600):
        with pytest.raises(LinkError):
            clean_links([bad])
    with pytest.raises(LinkError):
        clean_links(["https://a.com/1", "https://a.com/2", "https://a.com/3", "https://a.com/4"])


def _released_event(client):
    login(client)
    eid = open_event(client)
    upload(client, commit=True)
    emp = ids()
    links = ["https://www.example.com/blue-ceramic-planter", "example.org/books/the-hobbit"]
    for code in CODES:
        r = register(code, **({"email": "rahul.m@gmail.com"} if code == "NA0004" else {}),
                     **({"wishlist_links": links} if code == "HO0002" else {}))
        assert r.status_code == 200, r.text
    assert register("HO0003", wishlist_links=["javascript:alert(1)"]).status_code in (200, 422)  # already registered: no change
    tick(client)
    pages = {code: confirm(eid, emp[code]) for code in CODES}
    me = pages["HO0002"].get("/api/v1/portal/me").json()
    assert me["registration"]["wishlist_links"] == ["https://www.example.com/blue-ceramic-planter", "https://example.org/books/the-hobbit"]
    # Editing validates too, and an unsafe link changes nothing.
    bad = pages["HO0001"].put("/api/v1/portal/wishes", json={"gift_preference": "Tea", "wishlist_links": ["javascript:alert(1)"]})
    assert bad.status_code == 422 and pages["HO0001"].get("/api/v1/portal/me").json()["registration"]["gift_preference"] == "Books"
    ok = pages["HO0001"].put("/api/v1/portal/wishes", json={"gift_preference": "Tea", "wishlist_links": ["https://shop.example.com/green-tea"]})
    assert ok.status_code == 200 and ok.json()["registration"]["wishlist_links"] == ["https://shop.example.com/green-tea"]

    client.post(f"/api/v1/events/{eid}/actions/close_registration")
    assert client.post(f"/api/v1/events/{eid}/participants/approve").status_code == 200
    assert client.post(f"/api/v1/events/{eid}/assignments/generate").status_code == 200
    approve_draw(client, eid)
    assert client.post(f"/api/v1/events/{eid}/assignments/release").status_code == 200
    return eid, emp, pages


def test_links_reach_the_santa_and_the_email(client):
    from tests.conftest import outbox_file
    eid, emp, pages = _released_event(client)
    santa = next(c for c in CODES if pages[c].get("/api/v1/portal/assignment").json()["recipient_name"] == "Vikram Singh")
    g = pages[santa].get("/api/v1/portal/assignment").json()
    assert g["wishlist_links"][0] == "https://www.example.com/blue-ceramic-planter"
    tick(client)
    mail = outbox_file(f"assignment_{eid}_{emp[santa]}_v1").replace("=\n", "").replace("=3D", "=")
    assert "blue-ceramic-planter" in mail
    rows = client.get(f"/api/v1/events/{eid}/registrations").json()
    rows = rows["items"] if isinstance(rows, dict) else rows
    assert any(r["wishlist_links"] for r in rows)


def test_chat_is_anonymous_limited_and_moderated(client):
    eid, emp, pages = _released_event(client)
    by_name = {"Asha Rao": "HO0001", "Vikram Singh": "HO0002", "Neha Gupta": "HO0003", "RAHUL MEHTA": "NA0004"}
    gives_to = {c: by_name[pages[c].get("/api/v1/portal/assignment").json()["recipient_name"]] for c in CODES}
    santa, recipient = "HO0001", gives_to["HO0001"]

    # Off until HR switches it on.
    assert pages[santa].get("/api/v1/portal/me").json()["chat"] == "off"
    assert pages[santa].post("/api/v1/portal/chat", json={"role": "santa", "body": "Hello!"}).status_code == 409
    assert client.post(f"/api/v1/events/{eid}/chat", json={"enabled": True}).json()["enabled"] is True
    assert pages[santa].get("/api/v1/portal/me").json()["chat"] == "open"

    r = pages[santa].post("/api/v1/portal/chat", json={"role": "santa", "body": "  Hello from your Secret Santa!  "})
    assert r.status_code == 200, r.text
    mine = next(t for t in r.json()["threads"] if t["role"] == "santa")
    assert mine["messages"][0] == {**mine["messages"][0], "mine": True, "body": "Hello from your Secret Santa!"}

    # The recipient sees the message, but nothing about who sent it.
    t = pages[recipient].get("/api/v1/portal/chat").json()
    thread = next(x for x in t["threads"] if x["role"] == "recipient")
    assert thread["messages"][0]["body"] == "Hello from your Secret Santa!" and not thread["messages"][0]["mine"]
    leaked = str(t)
    assert not any(n in leaked for n in ("Asha", "HO0001", "santa_employee", "recipient_employee"))
    assert set(thread["messages"][0]) == {"id", "mine", "body", "hidden", "reported", "created_at"}
    # The reply goes back to the same Santa.
    assert pages[recipient].post("/api/v1/portal/chat", json={"role": "recipient", "body": "Thank you!"}).status_code == 200
    back = next(x for x in pages[santa].get("/api/v1/portal/chat").json()["threads"] if x["role"] == "santa")
    assert [m["body"] for m in back["messages"]] == ["Hello from your Secret Santa!", "Thank you!"]

    # A third person cannot see or report it.
    outsider = next(c for c in CODES if c not in (santa, recipient) and gives_to[c] != recipient and gives_to.get(recipient) != c)
    msg_id = thread["messages"][0]["id"]
    assert pages[outsider].post(f"/api/v1/portal/chat/{msg_id}/report").status_code == 404
    # The sender cannot report their own message.
    assert pages[santa].post(f"/api/v1/portal/chat/{msg_id}/report").status_code == 404
    # The receiver reports it; HR sees the words only and can hide it.
    assert pages[recipient].post(f"/api/v1/portal/chat/{msg_id}/report").status_code == 200
    ov = client.get(f"/api/v1/events/{eid}/chat").json()
    assert ov["messages"] == 2 and ov["threads"] == 1 and ov["reported"][0]["from"] == "Santa"
    assert not any(n in str(ov) for n in ("Asha", "Vikram", "Neha", "RAHUL", "HO000"))
    assert client.post(f"/api/v1/events/{eid}/chat/{msg_id}/hide", json={"hidden": True}).json()["hidden"] == 1
    seen = next(x for x in pages[recipient].get("/api/v1/portal/chat").json()["threads"] if x["role"] == "recipient")
    assert seen["messages"][0]["hidden"] and "Secret Santa" not in seen["messages"][0]["body"]

    # Validation and the per-sender limit (counted per person, not per office IP).
    assert pages[santa].post("/api/v1/portal/chat", json={"role": "santa", "body": "   "}).status_code == 422
    assert pages[santa].post("/api/v1/portal/chat", json={"role": "santa", "body": "x" * 501}).status_code == 422
    codes = [pages[santa].post("/api/v1/portal/chat", json={"role": "santa", "body": f"note {i}"}).status_code for i in range(25)]
    assert codes.count(200) == 19 and codes[-1] == 429
    assert pages[recipient].post("/api/v1/portal/chat", json={"role": "recipient", "body": "still fine"}).status_code == 200

    # Not signed in, or no CSRF header: refused.
    assert TestClient(app).get("/api/v1/portal/chat").status_code == 401
    assert TestClient(app, cookies=pages[santa].cookies).post("/api/v1/portal/chat", json={"role": "santa", "body": "x"}).status_code == 403

    # HR switches it off: the page hides it and nobody can send.
    client.post(f"/api/v1/events/{eid}/chat", json={"enabled": False})
    assert pages[recipient].get("/api/v1/portal/chat").json() == {"state": "off", "threads": []}


def test_thank_you_wall_and_insights(client):
    from app.api.v1.events import ist_today
    eid, emp, pages = _released_event(client)
    a, b = pages["HO0001"], pages["HO0002"]
    # Closed before the exchange day; no gift-desk meter either.
    assert a.get("/api/v1/portal/me").json()["wall"] is False
    assert a.get("/api/v1/portal/me").json()["gift_desk"] is None
    assert a.post("/api/v1/portal/wall", json={"body": "Thanks!"}).status_code == 409
    assert client.put(f"/api/v1/events/{eid}", json={"event_date": ist_today().isoformat()}).status_code == 200
    assert a.get("/api/v1/portal/me").json()["wall"] is True
    # The gift-desk meter: counts only, on the exchange day.
    assert a.get("/api/v1/portal/me").json()["gift_desk"] == {"in": 0, "total": 4}
    assert client.post(f"/api/v1/events/{eid}/gifts/{emp['HO0003']}", json={"dropped": True}).status_code == 200
    assert b.get("/api/v1/portal/me").json()["gift_desk"] == {"in": 1, "total": 4}

    w = a.post("/api/v1/portal/wall", json={"body": "  Thank you, Santa!   Loved the plant.  "}).json()
    assert w["notes"][0] == {**w["notes"][0], "name": "Asha Rao", "body": "Thank you, Santa! Loved the plant.", "mine": True}
    seen = b.get("/api/v1/portal/wall").json()
    assert seen["notes"][0]["body"].startswith("Thank you") and not seen["notes"][0]["mine"]
    # The wall never carries draw data.
    assert set(seen["notes"][0]) == {"id", "name", "department", "body", "created_at", "mine"}
    # Up to three notes each; only your own can be deleted.
    for i in range(2):
        assert a.post("/api/v1/portal/wall", json={"body": f"note {i}"}).status_code == 200
    assert a.post("/api/v1/portal/wall", json={"body": "one too many"}).status_code == 409
    note_id = seen["notes"][0]["id"]
    assert b.delete(f"/api/v1/portal/wall/{note_id}").status_code == 404
    # HR hides a note; participants no longer see it.
    assert client.post(f"/api/v1/events/{eid}/wall/{note_id}/hide", json={"hidden": True}).status_code == 200
    assert note_id not in [n["id"] for n in b.get("/api/v1/portal/wall").json()["notes"]]
    assert a.delete(f"/api/v1/portal/wall/{note_id}").status_code == 200
    assert TestClient(app).get("/api/v1/portal/wall").status_code == 401

    ins = client.get(f"/api/v1/reports/insights?event_id={eid}").json()
    funnel = {f["label"]: f["count"] for f in ins["funnel"]}
    assert funnel["Registered"] == 4 and funnel["In the draw"] == 4 and funnel["Eligible"] >= 4
    hints = {h["label"]: h["count"] for h in ins["hints"]}
    assert hints["Gift links"] == 2 and hints["Gift preference"] == 4
    assert ins["engagement"]["wall_notes"] == 2 and ins["engagement"]["draw_size"] == 4
    assert sum(x["count"] for x in ins["registrations_by_hour"]) == 4
    assert not any(n in str(ins) for n in ("Asha", "Vikram", "HO000"))
