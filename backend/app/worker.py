"""In-process background loop: runs due campaigns and drains the email queue.

The queue lives in Postgres, so work survives restarts. On hosts that sleep when idle, an external
scheduler should also call POST /api/v1/internal/tick to wake the service and run the same work.
"""

import logging
import threading

from app.core.config import get_settings
from app.database import SessionLocal
from app.services.automation import run_due_automation
from app.services.email.service import process_email_queue
from app.services.event_flow import run_due_campaigns

log = logging.getLogger("santa.worker")


def run_once() -> dict:
    with SessionLocal() as db:
        automation = run_due_automation(db)
    with SessionLocal() as db:
        campaigns = run_due_campaigns(db)
    with SessionLocal() as db:
        emails = process_email_queue(db)
    return {"automation": automation, "campaigns": campaigns, "emails": emails}


class Worker:
    def __init__(self) -> None:
        self._stop = threading.Event()
        self._thread: threading.Thread | None = None

    def start(self) -> None:
        self._thread = threading.Thread(target=self._loop, name="santa-worker", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()
        if self._thread:
            self._thread.join(timeout=10)

    def _loop(self) -> None:
        interval = get_settings().worker_interval_seconds
        while not self._stop.is_set():
            try:
                result = run_once()
                if result["emails"]["processed"] or result["campaigns"] or result["automation"]:
                    log.info("worker tick: %s", {"automation": result["automation"], "campaigns": len(result["campaigns"]),
                                                 "emails": result["emails"]})
            except Exception:
                log.exception("worker tick failed")
            self._stop.wait(interval)
