"""Email delivery providers. Each returns a provider message id or raises EmailSendError."""

import smtplib
import socket
import ssl
from dataclasses import dataclass
from email.message import EmailMessage
from email.utils import formataddr, make_msgid
from pathlib import Path

from app.core.config import Settings


@dataclass
class OutgoingEmail:
    to: str
    subject: str
    html: str
    text: str
    idempotency_key: str


class EmailSendError(Exception):
    def __init__(self, message: str, *, permanent: bool):
        super().__init__(message)
        self.permanent = permanent


def _build_message(settings: Settings, mail: OutgoingEmail) -> EmailMessage:
    msg = EmailMessage()
    msg["From"] = formataddr((settings.email_from_name, settings.email_from_address))
    msg["To"] = mail.to
    msg["Subject"] = mail.subject
    if settings.email_reply_to:
        msg["Reply-To"] = settings.email_reply_to
    domain = settings.email_from_address.split("@")[-1] or None
    msg["Message-ID"] = make_msgid(domain=domain)
    msg["X-Idempotency-Key"] = mail.idempotency_key
    msg.set_content(mail.text)
    msg.add_alternative(mail.html, subtype="html")
    return msg


class OutboxProvider:
    """Development provider: writes .eml files to backend/outbox instead of sending."""

    def __init__(self, settings: Settings):
        self.settings = settings
        self.dir = Path(settings.email_outbox_dir)

    def send(self, mail: OutgoingEmail) -> str:
        self.dir.mkdir(parents=True, exist_ok=True)
        msg = _build_message(self.settings, mail)
        safe = "".join(c if c.isalnum() or c in "-_" else "_" for c in mail.idempotency_key)
        Path(self.dir / f"{safe}.eml").write_bytes(bytes(msg))
        return str(msg["Message-ID"])


class SmtpProvider:
    """Works with Google Workspace (smtp.gmail.com) and Microsoft 365 (smtp.office365.com)."""

    def __init__(self, settings: Settings):
        self.settings = settings

    def send(self, mail: OutgoingEmail) -> str:
        s = self.settings
        if not s.smtp_host:
            raise EmailSendError("SMTP_HOST is not configured.", permanent=True)
        msg = _build_message(s, mail)
        try:
            if s.smtp_port == 465:
                server: smtplib.SMTP = smtplib.SMTP_SSL(s.smtp_host, s.smtp_port, timeout=30, context=ssl.create_default_context())
            else:
                server = smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=30)
            with server:
                server.ehlo()
                if s.smtp_port != 465 and s.smtp_use_starttls:
                    server.starttls(context=ssl.create_default_context())
                    server.ehlo()
                if s.smtp_username:
                    server.login(s.smtp_username, s.smtp_password)
                refused = server.send_message(msg)
                if refused:
                    raise EmailSendError(f"Recipient refused: {refused}", permanent=True)
        except smtplib.SMTPAuthenticationError as e:
            raise EmailSendError(f"SMTP authentication failed ({e.smtp_code}).", permanent=True) from e
        except smtplib.SMTPRecipientsRefused as e:
            raise EmailSendError("Recipient address refused by mail server.", permanent=True) from e
        except smtplib.SMTPResponseException as e:
            permanent = 500 <= e.smtp_code < 600
            raise EmailSendError(f"SMTP error {e.smtp_code}.", permanent=permanent) from e
        except (smtplib.SMTPException, socket.timeout, OSError) as e:
            raise EmailSendError(f"Temporary SMTP failure: {type(e).__name__}.", permanent=False) from e
        return str(msg["Message-ID"])


def get_provider(settings: Settings):
    if settings.email_provider == "smtp":
        return SmtpProvider(settings)
    if settings.email_provider == "outbox":
        return OutboxProvider(settings)
    raise ValueError(f"Unknown EMAIL_PROVIDER {settings.email_provider!r}")
