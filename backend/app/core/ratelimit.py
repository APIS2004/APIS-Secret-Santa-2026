"""Small in-memory sliding-window rate limiter for public and login endpoints (single instance)."""

import threading
import time
from collections import defaultdict, deque

from fastapi import HTTPException, Request, status

_lock = threading.Lock()
_hits: dict[str, deque[float]] = defaultdict(deque)


def limit(request: Request, bucket: str, max_hits: int, per_seconds: int) -> None:
    # Never read X-Forwarded-For directly (spoofable); see app.deps.client_ip.
    ip = request.client.host if request.client else "unknown"
    key = f"{bucket}:{ip}"
    now = time.monotonic()
    with _lock:
        q = _hits[key]
        while q and q[0] <= now - per_seconds:
            q.popleft()
        if len(q) >= max_hits:
            raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many attempts. Please wait and try again.")
        q.append(now)


def reset() -> None:
    with _lock:
        _hits.clear()
