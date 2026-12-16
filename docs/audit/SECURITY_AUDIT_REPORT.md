# Security and privacy audit

Audit date: 15 December 2026, commit `7f0a236`.

## Method

- **Local probes:** run against a local server with synthetic employees only (`scratchpad/audit2/probe.py`). The full list of 103 API routes came from the development OpenAPI file.
- **Live test site:** read-only checks only (headers, unauthenticated requests). I did not sign in there.

## Results

| Area | Result | Evidence |
|---|---|---|
| Anonymous access | Pass | All 103 non-public routes refuse an anonymous caller (401/403) |
| Employee session on HR routes | Pass | 0 HR routes accepted an employee session |
| Read-only HR role | Pass | Every write route returned 403 for `hr_viewer` (the only other status was 422 on changing its own password with an empty body) |
| Who may see the full mapping | Pass | HR admin without the right: preview 403, export 403. Viewer: 403. Each permitted view requires a reason and is audited |
| CSRF | Pass | HR and employee POSTs without the `x-csrf-token` header return 403 |
| IDOR (other people's records) | Pass | Employee routes take no employee ID; reporting a message one did not receive returns 404; deleting another person's wall note is refused (`test_links_and_chat.py`) |
| Santa anonymity | Pass | No Santa identity in `/portal/me`, `/portal/assignment` or `/portal/chat`; chat message fields are exactly id, mine, body, hidden, reported, created_at |
| SQL injection | Pass | All queries use the SQLAlchemy ORM with bound parameters. The only raw SQL is a constant health check `select 1` |
| XSS | Pass | React escapes text; HTML emails use Jinja autoescape. Gift links are built from the URL only (no scraping), with `rel="noopener noreferrer nofollow"`. The CSP has no inline scripts |
| Passwords | Pass | Argon2 hashing; per-account lockout after 5 failures for 15 minutes |
| Sessions | Pass | HttpOnly, SameSite=Lax, Secure in production. HR sessions last 8 h, employee sessions 14 days. Stored as hashes |
| Security headers (live) | Pass | CSP, HSTS (1 year), X-Frame-Options DENY, nosniff, Referrer-Policy no-referrer, Permissions-Policy; HTTP redirects to HTTPS (301) |
| API docs (live) | Pass | `/api/docs` and `/api/openapi.json` return 404 in production |
| Error messages | Pass | Unknown routes return `{"detail":"Not found."}`; no stack traces in responses |
| File uploads | Pass | The gift photo is decoded and checked (`decode_image`); images are not served from user-chosen paths |
| Secrets in git | Pass | No .env, .db or .xlsx was ever committed. No OAuth secrets, tokens, private keys or database URLs with passwords in history |
| Real employee data in git | Pass | 0 of 94 real names and 0 of 82 real emails from the HR list appear in the repository |
| Dependencies (frontend) | Pass | `npm audit`: 0 vulnerabilities |
| Dependencies (backend) | **Not run** | `pip-audit` was blocked by Windows Smart App Control on this PC. Run it in CI instead (TST-01) |

## Findings

**SEC-01 (High): public repository without branch protection.**
- **Evidence:** the GitHub API reports `visibility=public`; `branches/main/protection` returns "Branch not protected"; vulnerability alerts are not enabled.
- **Business impact:** the internal HR system's code, the test site address and deployment layout are public. Anyone with push access can change `main` without review.
- **Fix:**
  - Make the repository private. Private repositories get a limited number of free GitHub Actions minutes a month; check the current limit on the account's billing page against what the CI and video jobs use before switching.
  - Protect `main`: require a pull request and passing CI.
  - Turn on Dependabot alerts (free).
- **Check:** `gh api repos/APIS2004/APIS-Secret-Santa-2026 -q .visibility` returns private, and a direct push to `main` is refused.

**PRV-01 (High on an internet host, Medium on the internal network): public employee lookup.**
- **Evidence:** `POST /api/v1/public/lookup` with an employee ID returns name, department, designation, masked email and registration status, without signing in. It allows 300 lookups per 10 minutes per IP.
- **Impact:** anyone who can reach the site can list colleagues by trying IDs.
- **Fix:**
  - Return only "found / not found" until the person proves who they are (for example, an email code).
  - Or keep the confirmation step but show only first name and department initial.
  - On the internal server, limit the site to the office network in Nginx.
- **Check:** an anonymous lookup returns no designation or status.

**RL-01 (Medium): per-IP limits behind a shared address.**
- **Evidence:** limits are 120 registrations per 10 minutes and 10 HR logins per 5 minutes per IP, held in memory.
  - In the load test, 137 of 150 extra registrations from one address got HTTP 429.
  - My own scripted logins hit the login limit after 10.
- **Impact:** on an internet host the whole office shares one public IP. On launch morning the 121st registrant within 10 minutes is refused. Head Office has 94 people, so it holds this year, with little margin. On the internal server each PC has its own address and this mostly goes away.
- **Fix:** key the limit per employee ID, or per account for logins, plus a looser per-IP ceiling.
- **Check:** 150 registrations from one address succeed while 30 attempts on one ID are limited.

**CON-01 (Medium): simultaneous Generate requests return HTTP 500.**
- **Evidence:** six requests at once gave one 200 and five 500s (`UNIQUE constraint failed: assignments.recipient_employee_id`).
- **Root cause:** `get_event(lock=True)` uses `SELECT ... FOR UPDATE`, which SQLite ignores. The unique constraints then stop the duplicate.
- **Impact:** data is safe, but HR sees a server error on a double click.
- **Fix:** take a write lock at the start of the request on SQLite (`BEGIN IMMEDIATE`), or catch `IntegrityError` and return 409 "Already generated".
- **Check:** the six-request race returns one 200 and five 409s.

**CON-02 (Medium): simultaneous Release requests are all recorded.**
- **Evidence:** six requests gave five 200s, and the audit log has 5 "assignments.released" entries. Email jobs stayed at 7 (idempotency keys).
- **Fix:** the same lock as CON-01; release should re-check the state after locking.
- **Check:** one audit entry per release.

**CFG-01 (Low):** `environment` defaults to "development". A production install that forgets the setting serves non-Secure cookies and the API docs.
- **Fix:** refuse to start with SQLite-on-disk or a non-localhost bind unless `ENVIRONMENT` is set explicitly.
