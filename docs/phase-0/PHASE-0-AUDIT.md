# APIS Secret Santa 2026: Phase 0 Audit

**Scope:** the existing repository, measured against the "APIS Christmas Wonderland" product redesign.
**Status:** for review. No application code was changed during this audit.
**Audit date:** 13 December 2026.

---

## 1. Summary

The repository holds two very different versions of the product:

| Version | Where | What it is |
|---|---|---|
| **A. Current code** | `main`: commit `6ae8c2f` is live on Render, `8959c2e` is committed locally but not pushed | A single open registration form and a one-page HR list. No employee master, no draw, no emails, no roles beyond login. |
| **B. Full event system** | Git history: commit `e623512` (9 Dec), with the employee portal at `a917f47` | Employee master import, event state machine, verified registration, a tested draw engine, HR approval before release, Gmail email queue with retries, campaigns, feedback, audit log, roles. 42 backend tests and a full browser test. |

**Main finding:** Version B already implements most of the redesign's back-office requirements (Sections 8, 9, 13, 14 and 15). They were removed on 11 December when the product was reduced to a form. Version A covers about 10% of the redesign.

**Recommendation:** rebuild from Version B's backend, not from scratch and not from Version A. Then:

- Switch the database to SQLite.
- Add the missing pieces listed in Section 9.
- Build the employee experience and the HR console fresh, to the new design.

This follows the redesign's rule to "preserve existing working functionality". It also saves roughly a week of backend work, which matters with 12 days left before 25 December.

**Biggest risk is time, not technology.** See Section 11.

---

## 2. Existing Architecture

### 2.1 Version A (current `main`)

```text
Browser ── React (Vite, Tailwind) ── FastAPI ── PostgreSQL (Neon, Singapore)
                                         hosted on Render (Docker), CI on GitHub Actions
```

| Layer | Files | Notes |
|---|---|---|
| API | `backend/app/api/v1/public.py`, `admin.py`, `auth.py`, `common.py` | 3 routers, about 15 endpoints |
| Data | `backend/app/models.py` | Tables in use: `santa_entries`, `form_settings`, `admin_users`, `auth_sessions`, `audit_logs`. The Version B tables still exist in the database, unused. |
| Frontend | `frontend/src/employee/FormPage.tsx`, `admin/Portal.tsx` | Two screens plus login |
| Tests | `backend/tests/test_app.py` (9 tests), `frontend/e2e/form.spec.ts` (2 tests) | Pass in CI |

### 2.2 Version B (`e623512`)

```text
FastAPI
 ├── api/v1: auth, employees, events, registrations, assignments, emails, reports, public, (portal in a917f47)
 ├── services: allocation (draw), event_flow (state machine), employee_import, eligibility,
 │             email/service (outbox), email/providers (Gmail API, SMTP, file outbox), automation, audit
 ├── worker.py: in-process thread for scheduled steps and email sending
 └── email_templates: 13 HTML + text templates with the APIS logo embedded
```

Tables: `employees`, `events`, `registrations`, `access_tokens`, `assignments`, `email_jobs`, `scheduled_campaigns`, `feedback`, `admin_users`, `auth_sessions`, `audit_logs`.

---

## 3. Feature Inventory Against the Redesign

Status legend:
- **A:** in the current code.
- **B:** exists in Version B history and can be restored.
- **Partial:** exists but does not meet the redesign.
- **Missing:** not built.

### 3.1 Employee experience (redesign Section 6)

| # | Redesign feature | Status | Notes |
|---|---|---|---|
| 1 | Christmas welcome page | Partial (A) | Festive header with logo, snow, lights, flying bee and countdown. No dedicated landing page, rules or Buzzy guide. |
| 2 | Invitation-verified registration | B | Personal invitation links (hashed, expiring tokens). The `require_master_match` option checks the ID against the master. Version A accepts any ID and any `@apisindia.com` address. |
| 3 | Prefilled details from master | Missing | Version B matched the master but did not prefill the form. |
| 4 | Rules acceptance | Partial (B) | A consent checkbox only, no rules page. |
| 5 | Registration success | A, B | Gift-box animation and summary |
| 6 | My Christmas Dashboard (journey, announcements) | Partial (`a917f47`) | The employee "My page" had a journey tracker, match reveal and calendar link. It was removed in `e623512` on your instruction to remove the employee login. |
| 7 | Gift preferences | A, B | Wish, interests, avoid, link, photo |
| 8 | Assignment waiting room | Missing | |
| 9 | Golden Gift reveal | Partial (`a917f47`) | A simple gift-tag reveal. No staged animation, no skip. |
| 10 | Countdown page | Partial | Countdown in the header only |
| 11 | Event-day page | Missing | |
| 12 | Identity reveal | Missing | |
| 13 | Feedback | B | One-time link from email, 5-question form |
| 14 | Announcements | Missing | |

### 3.2 HR command centre (redesign Sections 7 and 8)

| # | Redesign feature | Status | Notes |
|---|---|---|---|
| 1 | Admin login | A, B | Argon2 hashing, lockout after 5 failures, server-side sessions, CSRF |
| 2 | Overview dashboard with KPIs and attention panel | Partial (B) | KPIs, setup checklist, automation timeline, live sign-ups. No department chart or activity feed. |
| 3 | Event configuration and status | B | Full state machine: Draft, Approved, Open, Closed, Participants Approved, Generated, Released, Completed, Archived |
| 4 | Employee master import | Partial (B) | Excel/CSV import with flexible headers and duplicate-ID detection. **It commits immediately; there is no preview-then-commit step** (redesign Module 2). |
| 5 | Employee add, edit, export | B | |
| 6 | Registration management, pending list, reminders | B | Invite, resend, remind unconfirmed, HR register/withdraw on an employee's behalf |
| 7 | Eligibility (location, status) | B | Configurable eligible locations and employment statuses |
| 8 | Draw: validate, generate, approve, release | B | See Section 4 |
| 9 | Configurable exclusions (named pairs) | Missing | Only "avoid same department" and "no mutual pairs" |
| 10 | Withdrawal after the draw (targeted repair) | Missing | |
| 11 | Email templates, preview, test send | Partial (B) | Templates are files in the code; HR cannot edit them. |
| 12 | Campaigns, queue, failed emails, retry | B | |
| 13 | Event readiness checklist with owner and due date | Missing | Version B had a setup checklist only. |
| 14 | Gift exchange operations | Missing | |
| 15 | Reports (participation, email, feedback) | Partial (B) | Excel exports and a dashboard; no report pages |
| 16 | Audit log viewer | B | |
| 17 | Printable poster with QR code | B | |

### 3.3 System administration (redesign Section 9)

| # | Redesign feature | Status | Notes |
|---|---|---|---|
| 1 | Users and roles | Partial (B) | 3 roles (super admin, HR admin, HR viewer) plus a separate "can view assignments" permission. Redesign asks for up to 6 roles. |
| 2 | Gmail integration status | Partial (B) | Test-send only; no connection status page |
| 3 | Database monitoring, backups | Missing | |
| 4 | Health and service status | Partial | `/api/health` only |
| 5 | Error logs | Missing | |

---

## 4. Secret Santa Engine Assessment (Version B)

File: `backend/app/services/allocation.py`. This is the strongest part of the existing code.

| Redesign rule (Section 14) | Met? | How |
|---|---|---|
| One recipient per giver, one giver per recipient | Yes | Single random cycle (Sattolo) or derangement, then a full validation pass |
| No self-assignment | Yes | In the algorithm, in validation, and as a database `CHECK` constraint |
| No mutual pairs (optional) | Yes | Single cycle by construction; validated |
| Same-department exclusion | Yes | Randomised perfect matching (Kuhn's algorithm) with a feasibility check and a clear error |
| Named exclusions (for example spouses, manager and report) | **No** | Needs an exclusions table and the same matching path |
| Database-level uniqueness | Yes | Unique (event, version, giver) and (event, version, recipient) |
| Randomness | Yes | `secrets.SystemRandom` (cryptographic) |
| HR approval before release | Yes | Release blocked until approved; re-validated at release |
| Accidental regeneration | Yes | Blocked by state after release |
| Separation of duties (generator is not the approver) | **No** | The same admin can generate and approve. |
| Restricted mapping access | Yes | Separate permission; every view and export is audit-logged |
| Justification for emergency access | **No** | No reason captured |
| Withdrawal after finalisation, targeted repair | **No** | |
| Employee sees only own assignment | Partial | By email in `e623512`; on the web via a token session in `a917f47` |

Test coverage in Version B included randomised invariant tests on the draw, same-department feasibility, and release idempotency.

---

## 5. Email (Gmail API) Assessment

| Redesign requirement (Section 15) | Version B |
|---|---|
| Outbox table with unique idempotency key | Yes (`email_jobs.idempotency_key`, for example `assignment:{event}:{employee}:v{version}`) |
| Controlled worker, claiming | Yes; claim marks the job `sending`. The `SKIP LOCKED` clause has no effect on SQLite, which is acceptable with a single worker. |
| Retry with backoff, max attempts | Yes |
| Permanent and retryable errors kept apart | Yes |
| **Unknown outcome status and reconciliation** | **No.** An ambiguous result (timeout after send) is marked failed and never retried automatically. This is safe against duplicates but has no "Unknown" state or reconciliation screen. |
| Stuck-job recovery | Yes |
| Assignment details looked up at send time, not stored in the queue | Yes |
| Rendering with the APIS logo | Yes, logo embedded in each email |
| Gift photo in the assignment email | Yes |
| Gmail token never shown | Yes; held in environment variables only |
| Sending account | `abhay@apisindia.com`, OAuth refresh token with send-only scope (verified with Google on 9 December) |

---

## 6. Security Assessment

| # | Finding | Severity | Applies to | Detail |
|---|---|---|---|---|
| S1 | Registration identity not verified | **High** | A | Anyone with the link can register any employee ID with any `@apisindia.com` address. A person can also take a colleague's ID and block the real person. Version B fixed this with master matching and email confirmation. |
| S2 | Client IP taken from `X-Forwarded-For` without a trusted proxy list | Medium | A, B | `deps.client_ip` and the rate limiter trust the first header value, and uvicorn runs with `--forwarded-allow-ips='*'`. A client can spoof the header to dodge login and registration rate limits. Behind Nginx, trust only the proxy's address. |
| S3 | Rate limits held in process memory | Low | A, B | Reset on restart and not shared between worker processes. Acceptable for a single-process internal deployment. |
| S4 | No separation of duties on the draw | Medium | B | See Section 4. |
| S5 | No reason recorded for viewing the full mapping | Low | B | Viewing is audit-logged, but no justification is captured. |
| S6 | No re-authentication for sensitive actions | Low | A, B | Draw release and mapping export run on an existing session. |
| S7 | Minimum password length lowered to 10 | Low | A, B | Lowered to allow the requested HR password; mixed case and a digit are still required. |
| S8 | Secrets in the Render dashboard and a local `.env` | Info | A, B | Never committed (`.gitignore` checked). Must move to a protected file or service on the internal server. |
| S9 | Upload validation | OK | A, B | Magic-byte check (JPEG, PNG, WebP), 1.2 MB cap, served with `nosniff` |
| S10 | Excel formula injection | OK | A, B | Employee text starting with `= + - @` is neutralised in exports. |
| S11 | Web security headers | OK | A, B | Content Security Policy, frame-deny, no-referrer, HSTS in production |
| S12 | Sessions | OK | A, B | Random token in an HttpOnly, SameSite=Lax cookie; only the hash is stored; 8-hour expiry; CSRF header on every write |
| S13 | Audit log content | OK | A, B | No passwords, tokens or mappings in details |

---

## 7. UI/UX Assessment

| Area | Current state | Gap against the redesign |
|---|---|---|
| Brand palette | Navy `#14213d` with honey `#f5b800`, holly red, pine green | The redesign proposes deep evergreen `#123D32` with honey `#E7AD36`. The palette needs a decision (Section 10, D7). |
| Logo | Official APIS logo PNG used as supplied, never redrawn | OK. A higher-resolution or vector logo from Marketing would help. |
| Mascot | One SVG bee with a Santa hat, wing flutter, flying path | No name, no expressions, no animation states (BZ-01 to BZ-12), no scarf. It needs a proper character sheet. |
| Animation | CSS keyframes and a canvas snowfall; reduced motion respected; snow pauses when the tab is hidden | No motion library, no staged gift reveal, no skip control. The bee is not yet the focal guide. |
| Typography | Fraunces for display, Segoe UI for body | Acceptable; the redesign asks for a professional sans-serif plus a sparing decorative font. |
| Employee journey | One long form | The redesign wants a multi-step journey: welcome, verify, confirm, rules, success, then a personal dashboard. |
| Admin layout | Version A: one page. Version B: sidebar with 11 sections. | The redesign wants sidebar groups (Section 7.1) and an attention panel. |
| Mobile | Checked by an automated test for sideways scrolling and unlabelled fields | Phone admin header was cramped (fixed locally, not deployed). |
| Accessibility | Labels on every field, focus outlines, reduced motion | No keyboard test of modals, no contrast audit |
| States | Loading and error states exist; empty states partial | The redesign asks for all 8 interaction states on every component. |

---

## 8. Bug and Technical Debt Register

| ID | Type | Item | Version |
|---|---|---|---|
| D1 | Bug | Closing time shifted 5.5 hours on SQLite (stored without time zone) | A. Fixed in unpushed `8959c2e`. Relevant again because the target is SQLite. |
| D2 | Bug | Photo hint promised the photo would reach the Secret Santa by email when no emails exist | A. Fixed in `8959c2e`. |
| D3 | Debt | Database code tuned for Neon Postgres (pg8000, TLS, pool settings); SQLite has no WAL mode, busy timeout or foreign-key pragma | A, B |
| D4 | Debt | Background worker starts inside every web process; with several processes there would be several schedulers (redesign 15.3 warns against this) | B |
| D5 | Debt | Root `package.json` carries unused AWS S3 and `pg` packages plus a connection-check script from the first setup | A, B |
| D6 | Debt | Version B tables (`events`, `registrations`, `assignments`, `email_jobs` and others) still exist in Neon but are unused by Version A | A |
| D7 | Debt | Frontend cannot be built on this development PC: Windows Smart App Control blocks Vite's native binaries. Builds run only in GitHub Actions. | Both. Affects internal deployment (Section 9.3). |
| D8 | Debt | Email templates live in code; HR cannot edit wording without a release | B |
| D9 | Debt | Alembic migrations were written for Postgres first; SQLite needs batch mode for some changes | B |

---

## 9. Gap Analysis and Recommended Approach

### 9.1 Reuse from Version B (restore, then adapt)

- **Draw engine:** allocation, validation, versions, approval and release.
- **Event state machine** and setting locks.
- **Employee import, eligibility, master matching.**
- **Email queue, Gmail provider, templates,** retries and idempotency.
- **Admin auth, sessions, CSRF, audit log, roles.**
- **42 backend tests** as the starting regression suite.

### 9.2 Build new

| Priority | Item |
|---|---|
| P0 | SQLite production setup: database file outside the app folder, WAL, busy timeout, foreign keys, nightly backup with a tested restore |
| P0 | Registration: verify employee ID against the master, prefill details, rules acceptance, email confirmation |
| P0 | Employee personal page via a secure invitation token: status, preferences, waiting room, assignment reveal with skip |
| P0 | Separation of duties on the draw; one single scheduler process |
| P0 | Import preview and explicit commit |
| P1 | Named exclusions; withdrawal after the draw with targeted repair |
| P1 | Readiness checklist (owner, due date, notes); gift exchange register; announcements |
| P1 | Unknown email status and reconciliation screen; Gmail status page |
| P1 | Buzzy character sheet and animation states; Golden Gift reveal; landing page; event-day page |
| P2 | Identity reveal, report pages, database and health pages, editable templates |

### 9.3 Internal server deployment gaps

None of the following exist yet:
- Nginx (or IIS) configuration.
- A Windows service or systemd unit.
- A Gunicorn setup.
- A backup script.
- A runbook.
- A restore and rollback procedure.

The frontend must be built in GitHub Actions or on the server itself, because this PC blocks the build tools (D7).

---

## 10. Decisions Needed Before Phase 1 Can Close

These are policy decisions. I will not invent them.

| ID | Decision | Needed from |
|---|---|---|
| D1 | **Employee master file** (columns: ID, name, official email, department, location, status) | HR |
| D2 | Eligibility: Head Office only? Interns, contract staff, employees on leave? | HR |
| D3 | Gift budget (amount) | HR approver |
| D4 | Dates: registration window, draw date, match-email date, exchange date and time, venue | Event Manager |
| D5 | Exchange format: direct exchange, collection desk, or coordinator distribution | Event Manager |
| D6 | Exclusions: same department avoided? Named pairs (spouses, manager and report)? | HR |
| D7 | Palette: keep APIS navy with honey, or the proposed evergreen with honey | Event Manager / Marketing |
| D8 | Mascot name "Buzzy" and use of the bee alongside the logo approved? | Marketing |
| D9 | Identity reveal: in the app, in person, or none | Event Manager |
| D10 | Admin users and roles (who generates the draw, who approves it) | HR |
| D11 | Server: Windows Server, Linux, or an existing APIS application server; internal address; HTTPS certificate | IT |
| D12 | Can the internal server reach Google (Gmail API) over the internet? | IT |
| D13 | What happens to the Render site and Neon database: keep until the internal server is live, then delete? | Event Manager |

---

## 11. Schedule Reality

Today is 13 December. The exchange is on 25 December, 12 days away.

The redesign's 15 phases, each with a formal review, cannot all finish before 25 December. To protect the event itself, I recommend:

| Window | Work | Outcome |
|---|---|---|
| 13-14 Dec | Phase 0 review (this document); decisions D1-D6, D10-D12 | Approved scope |
| 14-17 Dec | Release 1 core: SQLite, master import, verified registration, employee page, invitations | Registration can open about 17 Dec |
| 17-20 Dec | Registration open; draw engine with exclusions and approval; Buzzy and reveal | Draw on about 20-21 Dec |
| 21 Dec | Match emails and reveal page go live | Four days to buy gifts |
| 22-24 Dec | Readiness checklist, gift register, event-day page, reminders | Event-day ready |
| 25 Dec | Event | |
| After 25 Dec | Release 2 and 3 items, report and archive | |

**Internal server deployment** can run in parallel once IT confirms the server (D11, D12). Until then, Render can serve as the staging or UAT environment.

---

## 12. Production Readiness Today

| Area | Ready? |
|---|---|
| Version A as a final product | No. It does not meet the redesign. |
| Version B backend as a base | Yes, with the P0 items in Section 9.2 |
| Internal server deployment | No. Nothing prepared, server not confirmed. |
| Backups and recovery | No |
| Security | Version B is acceptable with S1, S2 and S4 fixed |

**Production data:** the live database (Neon) could not be reached from this network during the audit; the connection to port 5432 timed out. Any registrations made on the live form since 9 December are therefore not yet counted. Please check the HR portal count, or let me retry from another network, before anything is migrated.
