import base64
import binascii
import io
from datetime import timedelta, timezone

from fastapi import HTTPException
from fastapi.responses import StreamingResponse
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import FormSettings, as_utc

IST = timezone(timedelta(hours=5, minutes=30), "IST")


def ist(dt) -> str:
    return as_utc(dt).astimezone(IST).strftime("%d %b %Y, %I:%M %p") if dt else ""


def form_settings(db: Session) -> FormSettings:
    s = db.scalar(select(FormSettings).order_by(FormSettings.id).limit(1))
    if s is None:
        s = FormSettings(title="APIS Secret Santa 2026", is_open=True, email_domain="apisindia.com")
        db.add(s)
        db.flush()
    return s


MAX_IMAGE_BYTES = 1_200_000
_MAGIC = ((b"\xff\xd8\xff", "image/jpeg"), (b"\x89PNG\r\n\x1a\n", "image/png"))


def decode_image(data_url: str | None) -> tuple[bytes, str] | None:
    """Accept a data URL holding a JPEG, PNG or WebP; trust the bytes, not the declared type."""
    if not data_url:
        return None
    try:
        payload = base64.b64decode(data_url.split(",", 1)[-1], validate=True)
    except (binascii.Error, ValueError) as e:
        raise HTTPException(400, "The photo could not be read. Please choose another picture.") from e
    if len(payload) > MAX_IMAGE_BYTES:
        raise HTTPException(400, "The photo is too large. Please choose a smaller picture.")
    for magic, mime in _MAGIC:
        if payload.startswith(magic):
            return payload, mime
    if payload[:4] == b"RIFF" and payload[8:12] == b"WEBP":
        return payload, "image/webp"
    raise HTTPException(400, "Please upload a JPG, PNG or WebP photo.")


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
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor="14213D")
    for r in rows:
        ws.append([_safe_cell(v) for v in r])
    for col in ws.columns:
        width = max(len(str(c.value or "")) for c in col)
        ws.column_dimensions[col[0].column_letter].width = min(max(10, width + 2), 50)
        for c in col[1:]:
            c.alignment = Alignment(vertical="top", wrap_text=True)
    ws.freeze_panes = "A2"
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    return StreamingResponse(
        buf,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
