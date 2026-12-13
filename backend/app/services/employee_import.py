"""Import the HR employee master from CSV or Excel, upserting by employee code."""

import csv
import io
from dataclasses import dataclass, field

from openpyxl import load_workbook
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Employee

# Accepted header spellings (normalised: lower case, non-alphanumerics removed).
HEADER_ALIASES: dict[str, tuple[str, ...]] = {
    "employee_code": ("employeeid", "employeecode", "empid", "empcode", "empno", "employeeno", "employeenumber", "code", "id"),
    "name": ("employeename", "name", "fullname", "empname"),
    "email": ("officialemail", "email", "emailid", "officialemailid", "workemail", "companyemail", "mail"),
    "department": ("department", "dept", "departmentname"),
    "designation": ("designation", "title", "jobtitle", "role", "position"),
    "location": ("location", "worklocation", "office", "branch", "site", "locationname"),
    "reporting_manager": ("reportingmanager", "manager", "reportsto", "managername"),
    "employment_status": ("employmentstatus", "status", "empstatus", "activestatus"),
}
REQUIRED = ("employee_code", "name")


@dataclass
class ImportResult:
    created: int = 0
    updated: int = 0
    unchanged: int = 0
    skipped: int = 0
    total_rows: int = 0
    errors: list[str] = field(default_factory=list)
    columns: dict[str, str] = field(default_factory=dict)
    defaults_applied: dict[str, str] = field(default_factory=dict)
    missing_email: list[str] = field(default_factory=list)  # "CODE Name"
    personal_email: list[str] = field(default_factory=list)  # address not on an official domain
    departments: dict[str, int] = field(default_factory=dict)
    committed: bool = False


def _norm(h: object) -> str:
    return "".join(ch for ch in str(h or "").lower() if ch.isalnum())


def _map_headers(headers: list[object]) -> dict[str, int]:
    normalised = [_norm(h) for h in headers]
    mapping: dict[str, int] = {}
    for field_name, aliases in HEADER_ALIASES.items():
        for alias in aliases:
            if alias in normalised:
                mapping[field_name] = normalised.index(alias)
                break
    return mapping


def _rows_from_file(filename: str, content: bytes) -> list[list[object]]:
    name = filename.lower()
    if name.endswith((".xlsx", ".xlsm")):
        wb = load_workbook(io.BytesIO(content), read_only=True, data_only=True)
        ws = wb.worksheets[0]
        rows = [list(r) for r in ws.iter_rows(values_only=True)]
        wb.close()
        return rows
    if name.endswith(".csv"):
        text = content.decode("utf-8-sig", errors="replace")
        return [list(r) for r in csv.reader(io.StringIO(text))]
    raise ValueError("Upload a .csv or .xlsx file.")


def _clean(v: object) -> str | None:
    if v is None:
        return None
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    s = str(v).strip()
    return s or None


def import_employees(
    db: Session,
    filename: str,
    content: bytes,
    *,
    default_location: str | None = None,
    default_status: str | None = None,
    official_domains: tuple[str, ...] = ("apisindia.com",),
) -> ImportResult:
    """Upsert the master into the session. The caller commits (import) or rolls back (preview)."""
    rows = _rows_from_file(filename, content)
    result = ImportResult()
    # Find the header row: first row containing the required columns.
    header_index = None
    for i, row in enumerate(rows[:10]):
        mapping = _map_headers(row)
        if all(k in mapping for k in REQUIRED):
            header_index = i
            break
    if header_index is None:
        raise ValueError("Could not find header row with employee code and name columns.")
    mapping = _map_headers(rows[header_index])
    result.columns = {k: str(rows[header_index][v]).strip() for k, v in mapping.items()}
    # A master without these columns (e.g. a Head Office list) gets the values HR chose for the whole file.
    defaults = {}
    if "location" not in mapping and default_location:
        defaults["location"] = default_location.strip()
    if "employment_status" not in mapping and default_status:
        defaults["employment_status"] = default_status.strip()
    result.defaults_applied = defaults

    existing = {e.employee_code: e for e in db.scalars(select(Employee))}
    seen: set[str] = set()
    for line_no, row in enumerate(rows[header_index + 1 :], start=header_index + 2):
        if not any(_clean(c) for c in row):
            continue
        values = {k: _clean(row[i]) if i < len(row) else None for k, i in mapping.items()}
        code = values.get("employee_code")
        if not code or not values.get("name"):
            result.skipped += 1
            result.errors.append(f"Row {line_no}: missing employee code or name.")
            continue
        if code in seen:
            result.skipped += 1
            result.errors.append(f"Row {line_no}: duplicate employee code {code}.")
            continue
        seen.add(code)
        result.total_rows += 1
        values.update(defaults)
        label = f"{code} {values['name']}"
        if values.get("email"):
            values["email"] = values["email"].lower()
            if values["email"].rsplit("@", 1)[-1] not in official_domains:
                result.personal_email.append(label)
        dept = values.get("department") or "(none)"
        result.departments[dept] = result.departments.get(dept, 0) + 1
        emp = existing.get(code)
        if emp is not None and not values.get("email") and emp.email and emp.email_source == "employee":
            values.pop("email", None)  # keep the address the employee gave until HR's master has one
        elif values.get("email"):
            values["email_source"] = "master"
        if not values.get("email") and not (emp is not None and emp.email):
            result.missing_email.append(label)
        if emp is None:
            db.add(Employee(**values))
            result.created += 1
        else:
            changed = False
            for k, v in values.items():
                if getattr(emp, k) != v:
                    setattr(emp, k, v)
                    changed = True
            if changed:
                result.updated += 1
            else:
                result.unchanged += 1

    # Duplicate emails across different codes are a data problem HR must fix.
    db.flush()
    emails: dict[str, list[str]] = {}
    for e in db.scalars(select(Employee).where(Employee.email.is_not(None))):
        emails.setdefault(e.email, []).append(e.employee_code)
    for email, codes in emails.items():
        if len(codes) > 1:
            result.errors.append(f"Email shared by employee codes {', '.join(sorted(codes))}.")
    return result
