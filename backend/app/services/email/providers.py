"""Email delivery providers. Each returns a provider message id or raises EmailSendError."""

import base64
import json
import smtplib
import socket
import ssl
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from email.message import EmailMessage
from email.utils import formataddr, make_msgid
from pathlib import Path

from app.core.config import Settings

_LOGO = Path(__file__).resolve().parents[2] / "email_templates" / "apis_logo.png"


@dataclass
class OutgoingEmail:
    to: str
    subject: str
    html: str
    text: str
    idempotency_key: str
    images: list[tuple[str, bytes, str]] = field(default_factory=list)  # (content id, bytes, image subtype)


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
    if "cid:apis-logo" in mail.html:
        # Embedded, so the logo shows without the reader clicking "load images".
        msg.get_payload()[1].add_related(_LOGO.read_bytes(), maintype="image", subtype="png", cid="<apis-logo>",
                                         filename="apis-logo.png", disposition="inline")
    for cid, data, subtype in mail.images:
        msg.get_payload()[1].add_related(data, maintype="image", subtype=subtype, cid=f"<{cid}>",
                                         filename=f"{cid}.{subtype}", disposition="inline")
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


class GmailApiProvider:
    """Sends through the Gmail API as the mailbox that granted the refresh token (gmail.send scope only).

    Same set-up as the APIS attendance automation: an OAuth client plus a refresh token for the sender mailbox.
    A failure after the request reached Google (time-out, 5xx) may hide a delivered email, so it is reported as
    permanent: HR retries it by hand instead of the queue sending a possible duplicate.
    """

    TOKEN_URL = "https://oauth2.googleapis.com/token"
    SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"
    _lock = threading.Lock()
    _token: dict = {}

    def __init__(self, settings: Settings):
        self.settings = settings

    def _post(self, url: str, data: bytes, headers: dict, delivers: bool) -> dict:
        req = urllib.request.Request(url, data=data, headers=headers, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=30, context=ssl.create_default_context()) as r:
                return json.loads(r.read() or b"{}")
        except urllib.error.HTTPError as e:
            detail = e.read().decode("utf-8", "replace")[:300]
            if e.code == 401:
                self._token.clear()
                raise EmailSendError("Gmail rejected the access token; it will be refreshed.", permanent=False) from e
            if e.code == 429 or (e.code == 403 and "rateLimit" in detail) or (e.code >= 500 and not delivers):
                raise EmailSendError(f"Gmail is busy ({e.code}); will retry.", permanent=False) from e
            if e.code >= 500:
                raise EmailSendError(f"Gmail error {e.code}; the email may have been sent. Check before retrying.",
                                     permanent=True) from e
            raise EmailSendError(f"Gmail refused the request ({e.code}): {detail}", permanent=True) from e
        except (urllib.error.URLError, socket.timeout, OSError) as e:
            if delivers and not isinstance(getattr(e, "reason", None), (ConnectionRefusedError, socket.gaierror)):
                raise EmailSendError(f"No answer from Gmail ({type(e).__name__}); the email may have been sent.",
                                     permanent=True) from e
            raise EmailSendError(f"Could not reach Google ({type(e).__name__}); will retry.", permanent=False) from e

    def _access_token(self) -> str:
        s = self.settings
        with self._lock:
            if self._token.get("value") and self._token.get("until", 0) > time.monotonic():
                return self._token["value"]
            if not (s.gmail_client_id and s.gmail_client_secret and s.gmail_refresh_token):
                raise EmailSendError("Gmail API is not configured (GMAIL_CLIENT_ID / SECRET / REFRESH_TOKEN).", permanent=True)
            data = urllib.parse.urlencode({"grant_type": "refresh_token", "client_id": s.gmail_client_id,
                                           "client_secret": s.gmail_client_secret,
                                           "refresh_token": s.gmail_refresh_token}).encode()
            try:
                body = self._post(self.TOKEN_URL, data, {"Content-Type": "application/x-www-form-urlencoded"}, delivers=False)
            except EmailSendError as e:
                if "invalid_grant" in str(e):
                    raise EmailSendError("The Gmail sign-in has expired or was revoked. Sign in again to renew "
                                         "GMAIL_REFRESH_TOKEN.", permanent=True) from e
                raise
            self._token["value"] = body["access_token"]
            self._token["until"] = time.monotonic() + max(60, int(body.get("expires_in", 3600)) - 300)
            return self._token["value"]

    def send(self, mail: OutgoingEmail) -> str:
        msg = _build_message(self.settings, mail)
        raw = base64.urlsafe_b64encode(bytes(msg)).decode()
        body = self._post(self.SEND_URL, json.dumps({"raw": raw}).encode(),
                          {"Authorization": f"Bearer {self._access_token()}", "Content-Type": "application/json"},
                          delivers=True)
        return str(body.get("id") or msg["Message-ID"])


def get_provider(settings: Settings):
    if settings.email_provider == "gmail":
        return GmailApiProvider(settings)
    if settings.email_provider == "smtp":
        return SmtpProvider(settings)
    if settings.email_provider == "outbox":
        return OutboxProvider(settings)
    raise ValueError(f"Unknown EMAIL_PROVIDER {settings.email_provider!r}")
