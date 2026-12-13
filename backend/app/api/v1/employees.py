from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from pydantic import BaseModel
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import AdminContext, any_admin, hr_admin
from app.models import Employee, Event, Registration
from app.services.audit import audit
from app.services.eligibility import ineligibility_reasons
from app.services.employee_import import import_employees
from app.api.v1.common import current_event_or_none, xlsx_response

router = APIRouter(tags=["employees"])

MAX_UPLOAD = 5 * 1024 * 1024


def employee_out(e: Employee, event: Event | None, reg: Registration | None = None) -> dict:
    reasons = ineligibility_reasons(e, event) if event else []
    return {
        "id": e.id,
        "employee_code": e.employee_code,
        "name": e.name,
        "email": e.email,
        "department": e.department,
        "designation": e.designation,
        "location": e.location,
        "reporting_manager": e.reporting_manager,
        "employment_status": e.employment_status,
        "email_source": e.email_source,
        "eligible": event is not None and not reasons,
        "ineligible_reasons": reasons,
        "registration_status": reg.status if reg else None,
    }


@router.get("/employees")
def list_employees(
    q: str | None = None,
    department: str | None = None,
    location: str | None = None,
    status: str | None = None,
    eligible: bool | None = None,
    event_id: int | None = None,
    ctx: AdminContext = Depends(any_admin),
    db: Session = Depends(get_db),
):
    event = current_event_or_none(db, event_id)
    stmt = select(Employee).order_by(Employee.name)
    if q:
        like = f"%{q.lower()}%"
        stmt = stmt.where(or_(func.lower(Employee.name).like(like), func.lower(Employee.employee_code).like(like),
                              func.lower(Employee.email).like(like)))
    if department:
        stmt = stmt.where(Employee.department == department)
    if location:
        stmt = stmt.where(Employee.location == location)
    if status:
        stmt = stmt.where(Employee.employment_status == status)
    regs = {}
    if event:
        regs = {r.employee_id: r for r in db.scalars(select(Registration).where(Registration.event_id == event.id))}
    rows = [employee_out(e, event, regs.get(e.id)) for e in db.scalars(stmt)]
    if eligible is not None:
        rows = [r for r in rows if r["eligible"] == eligible]
    facets = {
        "departments": sorted(d for d in db.scalars(select(Employee.department).distinct()) if d),
        "locations": sorted(d for d in db.scalars(select(Employee.location).distinct()) if d),
        "statuses": sorted(d for d in db.scalars(select(Employee.employment_status).distinct()) if d),
    }
    return {"items": rows, "total": len(rows), "facets": facets}


@router.get("/employees/export")
def export_employees(event_id: int | None = None, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    event = current_event_or_none(db, event_id)
    rows = [employee_out(e, event) for e in db.scalars(select(Employee).order_by(Employee.name))]
    audit(db, "employees.exported", details={"rows": len(rows)}, **ctx.audit_kwargs)
    db.commit()
    header = ["Employee Code", "Name", "Email", "Department", "Designation", "Location", "Status", "Eligible", "Reasons"]
    data = [[r["employee_code"], r["name"], r["email"], r["department"], r["designation"], r["location"],
             r["employment_status"], "Yes" if r["eligible"] else "No", ", ".join(r["ineligible_reasons"])] for r in rows]
    return xlsx_response("employees.xlsx", "Employees", header, data)


@router.post("/employees/import")
async def import_file(
    file: UploadFile = File(...),
    commit: bool = Form(False),
    default_location: str | None = Form("Head Office"),
    default_status: str | None = Form("Active"),
    ctx: AdminContext = Depends(hr_admin),
    db: Session = Depends(get_db),
):
    """Preview first (commit=false: nothing is saved), then import the same file with commit=true."""
    content = await file.read(MAX_UPLOAD + 1)
    if len(content) > MAX_UPLOAD:
        raise HTTPException(413, "File is larger than 5 MB.")
    event = current_event_or_none(db, None)
    domains = tuple(d.strip().lower() for d in (event.allowed_email_domains if event else "apisindia.com").split(",") if d.strip())
    try:
        result = import_employees(db, file.filename or "", content, default_location=default_location,
                                  default_status=default_status, official_domains=domains or ("apisindia.com",))
    except ValueError as e:
        db.rollback()
        raise HTTPException(400, str(e)) from e
    if not commit:
        db.rollback()
        return result.__dict__
    result.committed = True
    audit(db, "employees.imported", details={"file": file.filename, "created": result.created, "updated": result.updated,
                                             "unchanged": result.unchanged, "skipped": result.skipped,
                                             "missing_email": len(result.missing_email)}, **ctx.audit_kwargs)
    db.commit()
    return result.__dict__


class EmployeeIn(BaseModel):
    employee_code: str
    name: str
    email: str | None = None
    department: str | None = None
    designation: str | None = None
    location: str | None = None
    reporting_manager: str | None = None
    employment_status: str | None = "Active"


@router.post("/employees")
def create_employee(body: EmployeeIn, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    if db.scalar(select(Employee.id).where(Employee.employee_code == body.employee_code.strip())):
        raise HTTPException(409, "Employee code already exists.")
    data = {k: (v.strip() or None) if isinstance(v, str) else v for k, v in body.model_dump().items()}
    if data.get("email"):
        data["email"] = data["email"].lower()
    e = Employee(**data)
    db.add(e)
    db.flush()
    audit(db, "employee.created", entity="employee", entity_id=e.id, details={"code": e.employee_code}, **ctx.audit_kwargs)
    db.commit()
    return employee_out(e, current_event_or_none(db, None))


@router.put("/employees/{employee_id}")
def update_employee(employee_id: int, body: EmployeeIn, ctx: AdminContext = Depends(hr_admin), db: Session = Depends(get_db)):
    e = db.get(Employee, employee_id)
    if e is None:
        raise HTTPException(404, "Employee not found.")
    data = {k: (v.strip() or None) if isinstance(v, str) else v for k, v in body.model_dump().items()}
    if data.get("email"):
        data["email"] = data["email"].lower()
    clash = db.scalar(select(Employee.id).where(Employee.employee_code == data["employee_code"], Employee.id != e.id))
    if clash:
        raise HTTPException(409, "Employee code already exists.")
    changed = {k: v for k, v in data.items() if getattr(e, k) != v}
    for k, v in changed.items():
        setattr(e, k, v)
    if "email" in changed:
        e.email_source = "master"  # set by HR: no longer needs checking
    audit(db, "employee.updated", entity="employee", entity_id=e.id, details={"fields": sorted(changed)}, **ctx.audit_kwargs)
    db.commit()
    return employee_out(e, current_event_or_none(db, None))


@router.get("/employees/{employee_id}")
def get_employee(employee_id: int, event_id: int | None = Query(None), ctx: AdminContext = Depends(any_admin),
                 db: Session = Depends(get_db)):
    e = db.get(Employee, employee_id)
    if e is None:
        raise HTTPException(404, "Employee not found.")
    event = current_event_or_none(db, event_id)
    reg = db.scalar(select(Registration).where(Registration.event_id == event.id, Registration.employee_id == e.id)) if event else None
    return employee_out(e, event, reg)
