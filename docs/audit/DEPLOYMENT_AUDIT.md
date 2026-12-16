# Deployment, email, monitoring and continuity audit

Audit date: 15 December 2026, commit `7f0a236`.

## Current deployments

| Site | Host | State on 15 Dec | Notes |
|---|---|---|---|
| Test site | Render free web service plus free PostgreSQL, `apis-santa-release1-test.onrender.com` | Up; health 200; serving the same build as CI for `7f0a236` | Sleeps after 15 min idle (about 28 s to wake). Database expires 12 Jan 2027, no backups. All email redirected to abhay@apisindia.com |
| Old service | Render plus Neon, serves `main` | Not touched | Older form version. Must not receive `release-1` |
| Production | APIS internal server (Nginx, app, SQLite, daily backup) | **Not installed** | Files ready in `deploy/` and `docs/DEPLOY-INTERNAL.md`; waiting on IT for a server |

**INF-01 (Critical release gate):** there is no production host.
- **Business impact:** staff can only use a sleeping test site whose data disappears in January.
- **Fix:** IT provides a Windows or Linux server on the office network. Follow `docs/DEPLOY-INTERNAL.md`, then run the readiness checklist on it.
- **Check:** the internal URL answers within 1 s at any hour, and a backup file appears the next morning.

## GitHub and CI

| Check | Result |
|---|---|
| Secrets in repository and history | None found |
| Repository visibility | Public (SEC-01) |
| Branch protection on `main` | None (SEC-01) |
| Dependency alerts | Not enabled |
| CI on push to `release-1` | Backend tests, frontend build with type check, Playwright end to end, Docker build: all 4 passed for `eaf8d14` and `7f0a236` |
| Release tags | None. Recommend tagging the commit that goes to the internal server (for example `v2026.1`) |

**DEP-01 (Medium, unverified):**
- Render deploys `release-1` automatically on push.
- It could not be checked whether Render waits for GitHub checks. A commit that fails CI may still reach the test site.
- **Fix:** in Render, set Auto-Deploy to "After CI checks pass".
- For the internal server, deploy only tagged commits that passed CI.

## Email

| Check | Result |
|---|---|
| Queue and retries | Jobs stored in `email_jobs`; up to 4 attempts, waits of 2, 10 and 30 minutes; stuck "sending" jobs recovered after 10 minutes |
| Idempotency | Unique key per message; six simultaneous releases produced one email per person |
| Failure visibility | HR Emails page lists failures with a retry button; Excel export |
| Resend | Per person, new key, same match, audited |
| Throughput | 500 assignment emails processed in 48 s to the local outbox. Real Gmail speed not measured |

**EML-01 (Low, unverified):** Gmail sending limits depend on the account type of the sender (a Google Workspace account allows far more per day than a consumer account). 94 participants is well within either. Confirm the account type before the event and send one real test email from the internal server.

## Monitoring

| Check | Result |
|---|---|
| Health endpoint | `/api/health` checks the database (`select 1`) |
| Logs | Standard output, INFO level; worker logs separately |
| Audit trail | Every sensitive HR action, including each view of the mapping with its reason |
| Alerts | None (OBS-01) |

**OBS-01 (Medium):** nobody is told when email fails or the app stops.
- **Zero-cost fix:**
  - A scheduled task on the internal server that calls `/api/health` every 2 minutes and emails HR through the app's own sender after 3 failures (done 16 Dec: `scripts/health_alert.py` with a systemd timer or Windows task).
  - A daily summary email to HR of failed emails.
- **Check:** stop the app, and the alert email arrives.

## Business continuity

| Scenario | Readiness |
|---|---|
| Database lost | Daily verified SQLite backup, keep 30 (tested in this audit: restore matched row counts, integrity ok) |
| Bad deployment | Keep the previous release folder; switch back and restart (documented in `DEPLOY-INTERNAL.md`). Not yet rehearsed on a real server |
| Email down on release day | Emails queue and retry. HR can export a confidential mapping for a manual fallback (audited, reason required) |
| Someone leaves after the draw | Repair changes 1 to 3 matches and emails only those Santas |
| Event must be stopped | No single switch (LIF-01) |
