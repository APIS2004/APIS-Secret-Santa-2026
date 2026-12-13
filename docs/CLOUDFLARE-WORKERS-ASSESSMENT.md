# Cloudflare Python Workers: compatibility assessment

Date: 14 December 2026. Result: **STOP. Migration is blocked.** Nothing was changed, deployed or deleted; Render, the databases and all secrets are untouched.

Sources: Cloudflare docs (Python Workers overview, packages, FastAPI, standard library, how Python Workers work, platform limits, TCP sockets, Hyperdrive) and Pyodide docs (packages list, WebAssembly constraints), all read on this date. Measurements were taken on this PC with the real code.

## 1. Correction to the stated architecture

The repository and Render's API show a different setup from the one in the brief:

| Brief says | Actually running |
| --- | --- |
| Frontend on Cloudflare Pages | Frontend is built into the same Docker image and served by FastAPI on Render. Nothing is on Cloudflare. |
| Database: Neon | `main` (old form version) uses Neon. `release-1` (this product) uses a free **Render** Postgres that expires on 12 January 2027. |
| JWT authentication | Server-side sessions in the database, HttpOnly cookie plus CSRF token. No JWT. |

## 2. Audit of what the backend depends on

| Area | How it works today | Code |
| --- | --- | --- |
| Routes | 92 routes (90 API routes plus 2 in `main.py`): HR (`hr_admin`, `any_admin`, `super_admin`, `assignment_viewer`), employee portal (`current_employee`), public (rate-limited), `/internal/tick` (secret) | `app/api/v1/*.py` |
| Middleware | Security headers and CSP, request body limit, SPA fallback, static files | `app/main.py` |
| Passwords | Argon2id, library defaults: time cost 3, **64 MiB memory**, parallelism 4 (compiled C extension `argon2-cffi`) | `app/core/security.py` |
| Database | Synchronous SQLAlchemy 2.0 with **pg8000 over a TCP socket**, connection pool 5 + 5; row locks (`SELECT ... FOR UPDATE`) in 6 places, `SKIP LOCKED` in automation | `app/database.py`, `api/v1/*.py`, `services/automation.py` |
| Background work | A **thread** started at boot runs the email queue and automation every 30 s | `app/worker.py`, `main.py` |
| Email | Gmail API over `urllib.request`, SMTP via `smtplib`, or outbox files; logo read from disk | `services/email/providers.py` |
| Rate limiting | In-process memory with a `threading.Lock` | `app/core/ratelimit.py` |
| Files | Gift photos stored in the database; Excel import and export with `openpyxl` | `api/v1/employees.py`, `reports.py` |
| CORS | None opened (same origin only) | `app/main.py` |
| Secrets | Environment variables only | `app/core/config.py` |

## 3. Dependency compatibility matrix

| Dependency | Needed for | On Cloudflare Python Workers | Status |
| --- | --- | --- | --- |
| FastAPI, Pydantic | All routes | Official ASGI adapter (`asgi.entrypoint(app)`); pydantic 2.12.5 is in Pyodide | OK |
| Jinja2 | Email templates | In Pyodide (3.1.6) | OK |
| SQLAlchemy 2.0 | All data access | In Pyodide (2.0.48) | OK as a library |
| **pg8000 / any Postgres driver** | Every request | Pyodide: "threading, **sockets** ... can be imported, but are not functional". Cloudflare's TCP `connect()` and Hyperdrive pages document **JavaScript only**; no Python path is documented | **BLOCKER** |
| **argon2-cffi** | HR login, password change | In Pyodide (23.1.0), but one check measured **234 ms of CPU** natively, and a full login request **297 ms**, against a Free-plan limit of **10 ms CPU per request**. It also needs 64 MiB of the 128 MB isolate memory | **BLOCKER** |
| **threading** (background worker, rate limiter lock) | Emails, automation | "can be imported, but are not functional" | Needs a redesign (Cron Triggers, at most 5 per account on Free) |
| In-memory rate limiter | Abuse protection | Each isolate has its own memory, so limits are not shared | Needs Durable Objects or KV |
| urllib.request / smtplib | Gmail API, SMTP | Not documented for Python Workers; Pyodide routes network calls through the host | Unverified; would need rewriting to the Workers `fetch` |
| openpyxl | Excel import and export | Not in Pyodide; pure Python, so installable from PyPI | Likely OK, but CPU-heavy (see below) |
| Filesystem (logo, outbox) | Emails | In-memory filesystem, lost when the isolate ends | Needs bundling the logo as an asset |
| uvicorn | Server | Not used; the Workers ASGI adapter replaces it | OK |

## 4. Why these are blockers, not tasks

1. **The 10 ms CPU limit.** HR login costs about 30 times the limit on native Python, before WebAssembly slowdown. Making it fit means cutting Argon2 to a fraction of its strength, which the brief forbids ("does not weaken security"). Ordinary requests already take about 5 to 10 ms on native Python (from the request logs during measurement), so in WebAssembly many would hit the limit too. Generating the draw, importing the 94-person Excel list and rendering emails cost far more.
2. **No documented way to reach Postgres from Python.** Every request needs the database. Without sockets, the only route would be Neon's HTTP query API. That would mean rewriting the data layer used by 20 files and giving up the row locks that stop two people double-registering and stop automation running twice. That changes behaviour the tests protect, so it is not a safe port.
3. **Background work needs a redesign.** The email queue and automation would move to Cron Triggers. That is possible, but it is new code that runs on a different schedule.

Taken together this is a rewrite of the backend for a platform whose limits it does not fit, with weaker security at the end. Per the brief: "If Cloudflare Workers cannot reliably support any critical application functionality, STOP and report the blocker." Login, database access and email are all critical.

## 5. What was measured

| Measure | Value |
| --- | --- |
| Render Free: first request after idle (test site) | 27.7 s |
| Render Free: later requests (from India to Singapore) | 1.1 to 1.2 s |
| Argon2 password check, CPU, native | 234 ms |
| HR login request, CPU, native | 297 ms |
| Light requests (health, public event, events, dashboard), native, wall time from logs | about 5 to 10 ms each |
| Cloudflare Workers Free CPU limit per request | 10 ms |

Cloudflare latency could not be measured because nothing can be deployed that passes login.

## 6. Options that do remove the sleep

| Option | Cost | Always on | Notes |
| --- | --- | --- | --- |
| **APIS internal server** (recommended) | No new spend | Yes | Already prepared: `deploy/`, `docs/DEPLOY-INTERNAL.md`. Needs a server, a host name and HTTPS from IT. |
| Render Starter for the web service | $7 a month | Yes (only Free services spin down) | One setting in the Render dashboard; needs a card. The database must also be one that does not expire or sleep. |
| Keep Render Free | $0 | No | About 28 s for the first visitor after 15 idle minutes. Keep-alive pings are ruled out. |

## 7. Safety and rollback

Nothing was deployed, so there is nothing to roll back. No Render configuration, database, production data, secret or branch was changed. The `release-1` test site keeps running as before.
