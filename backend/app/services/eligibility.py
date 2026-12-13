from email_validator import EmailNotValidError, validate_email

from app.models import Employee, Event


def _split(values: str | None) -> set[str]:
    return {v.strip().lower() for v in (values or "").split(",") if v.strip()}


def is_valid_email(email: str | None) -> bool:
    if not email:
        return False
    try:
        validate_email(email, check_deliverability=False)
        return True
    except EmailNotValidError:
        return False


def ineligibility_reasons(employee: Employee, event: Event) -> list[str]:
    """Empty list means eligible. Location and status values are configured per event."""
    reasons: list[str] = []
    statuses = _split(event.active_statuses)
    locations = _split(event.eligible_locations)
    if (employee.employment_status or "").strip().lower() not in statuses:
        reasons.append("Not active")
    if locations and (employee.location or "").strip().lower() not in locations:
        reasons.append("Not in an eligible location")
    if not employee.email:
        reasons.append("Missing email")
    elif not is_valid_email(employee.email):
        reasons.append("Invalid email")
    return reasons


def is_eligible(employee: Employee, event: Event) -> bool:
    return not ineligibility_reasons(employee, event)
