import base64
import io
import threading
import zipfile

from fastapi.testclient import TestClient
from openpyxl import load_workbook

from app.main import app
from tests.conftest import login

PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64


def entry(code="APIS101", email="asha.rao@apisindia.com", **extra):
    body = {"employee_code": code, "name": "Asha  Rao", "email": email, "department": "Finance",
            "gift_wish": "A good book", "interests": "Reading", "avoid": "Chocolate"}
    body.update(extra)
    return body


def submit(body):
    return TestClient(app).post("/api/v1/public/entries", json=body)


def test_form_is_public_and_open_by_default(client):
    r = client.get("/api/v1/public/form").json()
    assert r["open"] is True and r["title"] == "APIS Secret Santa 2026" and r["email_domain"] == "apisindia.com"


def test_submit_stores_everything_and_hr_sees_it(client):
    photo = "data:image/png;base64," + base64.b64encode(PNG).decode()
    r = submit(entry(gift_image=photo, phone="98100 00000", gift_link="amazon.in/x", code=" apis 101 "))
    assert r.status_code == 200, r.text
    assert r.json()["name"] == "Asha"
    login(client)
    items = client.get("/api/v1/admin/entries").json()["items"]
    assert len(items) == 1
    e = items[0]
    assert e["employee_code"] == "APIS101" and e["name"] == "Asha Rao" and e["has_image"]
    assert e["gift_link"] == "https://amazon.in/x" and e["avoid"] == "Chocolate" and e["phone"] == "98100 00000"
    img = client.get(f"/api/v1/admin/entries/{e['id']}/image")
    assert img.status_code == 200 and img.content == PNG and img.headers["content-type"] == "image/png"


def test_no_duplicates_by_employee_id_or_email(client):
    assert submit(entry()).status_code == 200
    r = submit(entry(email="other@apisindia.com", code="apis101"))
    assert r.status_code == 409 and "employee ID is already registered" in r.json()["detail"]
    r = submit(entry(code="APIS999", email="ASHA.RAO@apisindia.com"))
    assert r.status_code == 409 and "email address is already registered" in r.json()["detail"]
    login(client)
    assert len(client.get("/api/v1/admin/entries").json()["items"]) == 1


def test_simultaneous_duplicates_keep_one(client):
    results = []
    t = [threading.Thread(target=lambda: results.append(submit(entry()).status_code)) for _ in range(4)]
    [x.start() for x in t]
    [x.join() for x in t]
    assert results.count(200) == 1
    login(client)
    assert len(client.get("/api/v1/admin/entries").json()["items"]) == 1


def test_validation(client):
    assert submit(entry(email="asha@gmail.com")).status_code == 400
    bad = "data:image/png;base64," + base64.b64encode(b"<svg onload=alert(1)>").decode()
    assert submit(entry(gift_image=bad)).status_code == 400
    assert submit(entry(gift_wish="")).status_code == 422
    assert submit(entry(website="spam")).status_code == 200  # honeypot: accepted silently, not stored
    login(client)
    assert client.get("/api/v1/admin/entries").json()["items"] == []


def test_admin_requires_login(client):
    anon = TestClient(app)
    assert anon.get("/api/v1/admin/entries").status_code == 401
    assert anon.get("/api/v1/admin/export.xlsx").status_code == 401
    assert anon.put("/api/v1/admin/settings", json={"is_open": False}).status_code == 401


def test_settings_close_form_and_departments(client):
    login(client)
    r = client.put("/api/v1/admin/settings", json={"departments": ["Finance", "IT", "Finance", " "], "gift_budget": "Rs 500",
                                                    "event_date": "2026-12-25"})
    assert r.status_code == 200 and r.json()["departments"] == ["Finance", "IT"]
    assert submit(entry(department="Marketing")).status_code == 400
    assert submit(entry()).status_code == 200
    client.put("/api/v1/admin/settings", json={"is_open": False})
    assert TestClient(app).get("/api/v1/public/form").json()["open"] is False
    assert submit(entry(code="APIS102", email="b@apisindia.com")).status_code == 409
    r = client.put("/api/v1/admin/settings", json={"closes_at": "2030-12-14T18:00:00+05:30"})
    assert r.json()["closes_at"].startswith("2030-12-14T12:30:00")  # stored and returned as UTC
    client.put("/api/v1/admin/settings", json={"is_open": True, "closes_at": "2020-01-01T10:00:00+05:30"})
    assert TestClient(app).get("/api/v1/public/form").json()["open"] is False


def test_edit_delete_export_photos(client):
    photo = "data:image/png;base64," + base64.b64encode(PNG).decode()
    submit(entry(gift_image=photo))
    submit(entry(code="APIS102", email="vikram@apisindia.com", name="Vikram Singh", gift_wish="=HYPERLINK(1)"))
    login(client)
    items = {e["employee_code"]: e for e in client.get("/api/v1/admin/entries").json()["items"]}
    r = client.patch(f"/api/v1/admin/entries/{items['APIS102']['id']}", json={"department": "Sales", "email": "asha.rao@apisindia.com"})
    assert r.status_code == 409
    r = client.patch(f"/api/v1/admin/entries/{items['APIS102']['id']}", json={"department": "Sales", "avoid": ""})
    assert r.status_code == 200 and r.json()["department"] == "Sales" and r.json()["avoid"] is None

    x = client.get("/api/v1/admin/export.xlsx")
    ws = load_workbook(io.BytesIO(x.content)).active
    rows = list(ws.values)
    assert rows[0][2] == "Employee ID" and len(rows) == 3
    assert rows[2][8] == "'=HYPERLINK(1)"  # formula injection neutralised

    z = zipfile.ZipFile(io.BytesIO(client.get("/api/v1/admin/photos.zip").content))
    assert z.namelist() == ["APIS101-Asha-Rao.png"]

    assert client.patch(f"/api/v1/admin/entries/{items['APIS101']['id']}", json={"remove_image": True}).json()["has_image"] is False
    assert client.delete(f"/api/v1/admin/entries/{items['APIS101']['id']}").status_code == 200
    # Once deleted, the person can register again.
    assert submit(entry()).status_code == 200


def test_login_and_csrf(client):
    c = TestClient(app)
    assert c.post("/api/v1/auth/login", json={"email": "root@apistest.in", "password": "wrong-password1A"}).status_code == 401
    login(c)
    del c.headers["x-csrf-token"]
    assert c.put("/api/v1/admin/settings", json={"is_open": False}).status_code == 403
