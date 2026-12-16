"""Email HR when the app stops answering or emails start failing (audit finding OBS-01).

It runs by itself every 2 minutes once installed on the server: deploy/linux/apis-santa-alert.timer
(systemd) or deploy/windows/install-alert-task.ps1 (Task Scheduler). By hand, from the backend folder,
with the same environment as the app (it sends through the app's own email settings, at no extra cost):

    python scripts/health_alert.py --url http://127.0.0.1:8000 --to hr.lead@apisindia.com,it.desk@apisindia.com

It sends:
- "not responding" after 3 failed checks in a row (about 6 minutes at one check every 2 minutes), once,
  and "back up" when it recovers;
- "emails failed" when the number of failed emails goes up, saying how many, never who or what.

It remembers what it has already reported in a small state file (--state), so it does not repeat itself.
"""

import argparse
import json
import sys
from datetime import datetime
from pathlib import Path
from typing import Callable

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

DOWN_AFTER = 3  # failed checks in a row before HR is told: about 6 minutes, so one slow restart does not page anyone


def check_health(url: str) -> bool:
    import httpx

    try:
        r = httpx.get(url.rstrip("/") + "/api/health", timeout=10)
        return r.status_code == 200 and r.json().get("status") == "ok"
    except Exception:
        return False


def count_failed_emails() -> int | None:
    """Failed emails across all events, or None if the database cannot be read."""
    try:
        from sqlalchemy import func, select

        from app.database import SessionLocal
        from app.models import EmailJob, EmailStatus

        with SessionLocal() as db:
            return db.scalar(select(func.count()).select_from(EmailJob).where(EmailJob.status == EmailStatus.FAILED))
    except Exception:
        return None


def run_once(state_path: Path, healthy: bool, failed: int | None, send: Callable[[str, str], None]) -> list[str]:
    """Compare this check with the last one and send what HR needs to know. Returns the subjects sent."""
    state = {"fails": 0, "down_reported": False, "failed_emails": 0}
    if state_path.exists():
        state.update(json.loads(state_path.read_text(encoding="utf-8")))
    sent: list[str] = []
    now = datetime.now().strftime("%d %b %Y %H:%M")

    if healthy:
        if state["down_reported"]:
            subject = "Secret Santa is back up"
            send(subject, f"The Secret Santa site is answering again ({now}). Emails waiting in the queue will now go out.")
            sent.append(subject)
        state["fails"], state["down_reported"] = 0, False
    else:
        state["fails"] += 1
        if state["fails"] >= DOWN_AFTER and not state["down_reported"]:
            subject = "Secret Santa is not responding"
            send(subject, f"The Secret Santa site has not answered {state['fails']} checks in a row (last check {now}).\n"
                          "Please ask IT to check the server. Emails are kept in the queue and go out once it is back.")
            sent.append(subject)
            state["down_reported"] = True

    if failed is not None:
        if failed > state["failed_emails"]:
            subject = f"Secret Santa: {failed} email(s) failed"
            send(subject, f"{failed - state['failed_emails']} more email(s) could not be delivered ({failed} in total, {now}).\n"
                          "Open HR > Emails to see them and press Retry once the cause is fixed.")
            sent.append(subject)
        state["failed_emails"] = failed  # also goes down when HR retries them successfully

    state_path.write_text(json.dumps(state), encoding="utf-8")
    return sent


def email_sender(to: list[str]) -> Callable[[str, str], None]:
    from html import escape

    from app.core.config import get_settings
    from app.services.email.providers import OutgoingEmail, get_provider

    settings = get_settings()
    provider = get_provider(settings)

    def send(subject: str, body: str) -> None:
        stamp = datetime.now().strftime("%Y%m%d%H%M%S")
        html = "<p>" + escape(body).replace("\n", "<br>") + "</p>"
        for addr in to:
            provider.send(OutgoingEmail(to=addr, subject=subject, html=html, text=body,
                                        idempotency_key=f"health-alert-{stamp}-{addr}"))

    return send


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--url", required=True, help="Address of the app as seen from this machine, e.g. http://127.0.0.1:8000")
    ap.add_argument("--to", required=True, help="Comma-separated addresses to alert")
    ap.add_argument("--state", default="health_alert_state.json", help="Where to remember what was reported")
    args = ap.parse_args()
    to = [a.strip() for a in args.to.split(",") if a.strip()]
    sent = run_once(Path(args.state), check_health(args.url), count_failed_emails(), email_sender(to))
    print("; ".join(sent) if sent else "ok, nothing to report")


if __name__ == "__main__":
    main()
