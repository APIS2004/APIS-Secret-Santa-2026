# Database audit

Audit date: 15 December 2026, commit `7f0a236`.

## Which database, where

The audit plan mentions Neon PostgreSQL. In this branch that is not the setup:

| Environment | Database | Notes |
|---|---|---|
| Final target (APIS internal server) | SQLite file, WAL mode, outside the app folder | Decided 13 Dec 2026; not yet installed (INF-01) |
| Test site (Render) | Render free PostgreSQL | Expires 12 Jan 2027; free plan has no backups |
| Old `main` service | Neon PostgreSQL | Not used by `release-1`; Neon is at an older migration, so `release-1` must not be pointed at it |

The code supports both SQLite and PostgreSQL (`app/database.py`). It enables foreign keys, a 15 s busy timeout and WAL on SQLite. On PostgreSQL it uses TLS with certificate checks and a small pool (5 plus 5 overflow, recycled every 5 minutes).

## Schema integrity

| Table | Protection | Result |
|---|---|---|
| employees | `employee_code` unique, `email` unique | Pass |
| registrations | unique (event, employee) | Pass |
| assignments | unique (event, version, santa); unique (event, version, recipient); check santa ≠ recipient | Pass: concurrent Generate was stopped by these (CON-01) |
| email_jobs | `idempotency_key` unique | Pass: 6 concurrent releases produced 7 jobs for 7 people, not 42 |
| feedback | unique (event, employee) | Pass |
| pair_exclusions | unique pair, check low < high | Pass |
| chat_messages | sender role check; index on (event, santa, recipient) | Pass |
| auth sessions, links | token stored as a hash, unique | Pass |
| audit_logs | append-only in code (no update or delete route) | Pass. The database itself does not prevent edits; acceptable for a single-server app |

**Migrations:** Alembic. Rechecked on 15 Dec at `7f0a236`: a fresh database upgrades to the head revision `f6c9e1a3b5d7`, and `alembic check` reports "No new upgrade operations detected" (the models match the migrations). The downgrade of the latest migration was verified on 14 Dec, and there has been no schema change since.

## Transactions

- **One transaction per request:** each request commits once at the end. A failure part-way through the draw rolls everything back. The concurrent test shows no partial mappings.
- **Email jobs:** jobs are inserted inside a savepoint (`begin_nested`), so a duplicate key never breaks the surrounding transaction.
- **CON-01 / CON-02:** row locks are ignored on SQLite. See SECURITY_AUDIT_REPORT.md.

## Backup and restore (tested)

- **What I did:** ran `scripts/backup_db.py` on the local audit database (synthetic data).
- **Result:** "Backup written and verified".
- **Restored copy:** row counts matched the original for every table checked: employees 8, registrations 7, assignments 7, email_jobs 21, audit_logs 45. `PRAGMA integrity_check` returned ok.
- **Production setup:** the internal-server install runs this daily (cron or Task Scheduler, keep 30).

**Gap:** the Render test database has no backup at all. Acceptable for a test site; it must not hold the real event.

## Retention

- No automatic deletion. Gift photos, chat messages and wall notes stay until the event is archived and the database is cleared by hand.
- **Recommendation:** a documented "after the event" step that deletes chat and photos 30 days after completion.
- **Check:** a dry-run script lists what would be deleted.
