from datetime import date, datetime, timedelta, timezone

IST = timezone(timedelta(hours=5, minutes=30), "IST")


def fmt_date(d: date | None) -> str:
    return d.strftime("%d %B %Y").lstrip("0") if d else ""


def fmt_datetime(dt: datetime | None) -> str:
    if not dt:
        return ""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    local = dt.astimezone(IST)
    return local.strftime("%d %B %Y, %I:%M %p IST").lstrip("0")
