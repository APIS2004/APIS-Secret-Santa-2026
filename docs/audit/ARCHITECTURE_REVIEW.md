# Architecture review

Audit date: 15 December 2026, commit `7f0a236`.

## The system as built

```
Browser (employees, HR)
   |  HTTPS
Nginx (internal server) or Render edge (test site)
   |
FastAPI app, one process (backend/app/main.py)
   |-- serves the built React app and /api/v1 (103 routes)
   |-- background worker thread: sends queued email, runs scheduled steps
   |
Database: SQLite file (internal server) or PostgreSQL (Render test)
Email: Gmail API as the HR sender, or SMTP; a local "outbox" folder in tests
```

| Layer | Technology | Notes |
|---|---|---|
| Frontend | React 19, Vite 6, Tailwind 4, `motion`, `canvas-confetti` | Built in CI (Smart App Control blocks Vite builds on the dev PC) |
| Backend | FastAPI, SQLAlchemy 2.0 (sync), Alembic, Pydantic 2, Jinja2 | `pg8000` driver for PostgreSQL (pure Python) |
| Auth | Database sessions in HttpOnly cookies plus a CSRF header; Argon2 passwords | Employees sign in by one-time links sent by email; HR by password |
| Jobs | In-process worker thread with an email queue table (retries, idempotency keys) | No external queue or service |
| Hosting | Internal server (Nginx, systemd or Windows Task Scheduler, daily backup) | Files in `deploy/` and `docs/DEPLOY-INTERNAL.md` |

## The stack named in the audit plan, against what is real

| Named | Actual role in `release-1` |
|---|---|
| GitHub | Code and CI (tests, end-to-end browser tests, Docker build, demo video). Repository is public (SEC-01) |
| Cloudflare | Only as Render's own edge in front of the test site (`Server: cloudflare`). No Cloudflare account configuration is part of this app. Cloudflare Python Workers were assessed on 13 Dec and are blocked (`docs/CLOUDFLARE-WORKERS-ASSESSMENT.md`) |
| Render | Free test site `apis-santa-release1-test.onrender.com`, deployed from `release-1` on push |
| Neon | Used only by the old `main` service. Not used by `release-1` and must not be pointed at it (older migration) |
| Claude Code | Development tool only; not part of the running system |

## Strengths

1. **Real state machine** for the event lifecycle, with every action checked against it.
2. **Correctness enforced twice:** the allocation engine validates its own output, and the database has unique and check constraints on assignments.
3. **Privacy by construction:**
   - Employee routes take no employee IDs.
   - Seeing the mapping requires a named right plus a written reason, and every view is audited.
   - The draw needs a second HR admin to approve it.
4. **Email is a queue, not inline sending:** retries with back-off, recovery of stuck jobs, idempotency keys, and a resend that creates a new key.
5. **No paid dependencies:** zero-cost rule kept; every optional integration (WhatsApp share, sound, vibration, share card, PWA) fails safe.

## Weaknesses

1. **Single process, in-memory state:** the rate limiter and the worker live inside the web process. That is fine on one server. Running two processes would mean two workers (emails are protected by row claiming) and separate rate limits.
2. **SQLite ignores row locks:** the code was written with `SELECT ... FOR UPDATE`, which works on PostgreSQL but not on SQLite, the production target (CON-01, CON-02).
3. **Only one active event at a time:** the public site always shows the newest non-archived event. Multi-event or other HR engagement modules would need event selection in public URLs.

## On the "HR engagement platform" recommendation

Agree on direction, not timing:
- The data model already has events, versions and archive, so next year's Secret Santa needs no rebuild.
- Turning it into a general platform (birthdays, other activities) is a new project. Start it after this event and after INF-01 is closed, not before 25 December.
