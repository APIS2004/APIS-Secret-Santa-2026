import io

from fastapi import HTTPException
from fastapi.responses import StreamingResponse
from openpyxl import Workbook
from openpyxl.styles import Font
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.models import Event, EventStatus


def current_event_or_none(db: Session, event_id: int | None) -> Event | None:
    """Explicit event, else the most recent non-archived event."""
    if event_id is not None:
        event = db.get(Event, event_id)
        if event is None:
            raise HTTPException(404, "Event not found.")
        return event
    return db.scalar(
        select(Event).where(Event.status != EventStatus.ARCHIVED).order_by(Event.id.desc()).limit(1)
    )


def get_event(db: Session, event_id: int, *, lock: bool = False) -> Event:
    """Load an event. With lock=True, no other request can change the database until this one commits.

    PostgreSQL locks the row (SELECT ... FOR UPDATE). SQLite ignores FOR UPDATE, so there a no-op write
    takes the database write lock first: a second request (a double click on Generate or Release) waits
    here, then reads the state the first one left and is refused or repeats it cleanly (CON-01, CON-02).
    """
    if lock and db.get_bind().dialect.name == "sqlite":
        db.execute(text("UPDATE events SET id = id WHERE id = :id"), {"id": event_id})
    stmt = select(Event).where(Event.id == event_id).execution_options(populate_existing=True)
    if lock:
        stmt = stmt.with_for_update()
    event = db.scalar(stmt)
    if event is None:
        raise HTTPException(404, "Event not found.")
    return event


def _safe_cell(v):
    # Prevent spreadsheet formula injection from employee-supplied text.
    if isinstance(v, str) and v[:1] in ("=", "+", "-", "@"):
        return "'" + v
    return v


def xlsx_response(filename: str, sheet: str, header: list[str], rows: list[list]) -> StreamingResponse:
    wb = Workbook()
    ws = wb.active
    ws.title = sheet[:31]
    ws.append(header)
    for c in ws[1]:
        c.font = Font(bold=True)
    for r in rows:
        ws.append([_safe_cell(v) for v in r])
    for col in ws.columns:
        width = max(len(str(c.value or "")) for c in col)
        ws.column_dimensions[col[0].column_letter].width = min(max(10, width + 2), 60)
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
