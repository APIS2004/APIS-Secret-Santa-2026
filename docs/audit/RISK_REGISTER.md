# Risk register

Audit date: 15 December 2026. Code audited: branch `release-1` at commit `7f0a236`. Every finding below was verified by reading code or by running a test; how each was verified is given under Evidence. Nothing was changed in the application during the audit.

Severity is rated for this year's event (Head Office, 94 employees in the master list). Where a finding gets worse as the event grows, that is stated.

| ID | Module | Severity | Finding | Status |
|---|---|---|---|---|
| INF-01 | Infrastructure | Critical (release gate) | The always-on production host (APIS internal server) is not set up. The only live copy is a free Render test site that sleeps and whose database expires on 12 Jan 2027 with no backups. | Open |
| SEC-01 | GitHub | High | The repository is public and `main` has no branch protection; Dependabot alerts are off. | Open |
| PRV-01 | Privacy | High on an internet host, Medium on the internal network | The public lookup returns any employee's name, department, designation and registration status for an employee ID, to anyone, without signing in. | Fixed (code); network limit ready in nginx.conf |
| BIZ-01 | Business logic | Medium | "Only people in the HR list may join" (`require_master_match`) is off by default and off on the test event. Anyone with an official-domain mailbox can register with an invented ID. | Open |
| CON-01 | Concurrency | Medium | Pressing Generate several times at once returns HTTP 500 to all but one request. Data stays correct. | Fixed |
| CON-02 | Concurrency | Medium | Pressing Release several times at once records "released" several times in the audit log. Emails are not duplicated. | Fixed |
| AUD-01 | Audit trail | Medium | Removing someone after the draw deletes the old matches. The mapping before the change cannot be reconstructed. | Open (design choice) |
| RL-01 | Rate limiting | Medium | Limits are per IP address and in memory. Staff behind one office internet address share the limits (120 registrations or 10 HR logins per window), and a restart clears them. | Open |
| LIF-01 | Lifecycle | Medium | There is no Cancelled or Paused state and no single emergency lock. Only the chat has its own switch. | Open |
| OBS-01 | Monitoring | Medium | No alerting. Failures show only in logs, the Emails page and the audit log, when someone looks. | Fixed (script); schedule it on the server |
| ALG-01 | Allocation | Low now, High at 1,000 people | With "avoid same department" on, the fallback matcher is recursive. At 1,000 participants 1 run in 5 failed with RecursionError (HTTP 500). It is not reachable at 94 people. | Fixed |
| TST-01 | Testing | Medium | There are no frontend unit tests and no dependency or load checks in CI. Backend coverage is 82%, with weak spots in emails, employees and the worker. | Open |
| DEP-01 | Deployment | Medium (unverified) | Render deploys on push. Whether it waits for CI to pass could not be checked without the Render dashboard. | Unverified |
| EML-01 | Email | Low (unverified) | Gmail sending limits depend on the account type. Fine for 94 people; not verified for the sender account. | Unverified |
| PRF-01 | Performance | Low | Fifty HR dashboard requests at once took 9.5 s median (0.07 s alone). It is a single process on SQLite; the HR team is a handful of people. | Open |
| CFG-01 | Configuration | Low | If `ENVIRONMENT=production` is forgotten, cookies lose the Secure flag and the API docs are served. | Open |
| ALG-02 | Allocation | Info | A comment names Sattolo's algorithm; the code uses shuffle-and-link. Both give a uniform single cycle (verified). | Fixed |

## Top risks to the event, in plain words

1. **There is nowhere permanent to run it yet (INF-01).** Until IT provides the internal server, the event depends on a free site that takes 30 s to wake and loses its data in January.
2. **Anyone on the internet can look up colleagues by employee ID (PRV-01)** while the app is on a public host. On the internal network this shrinks to office staff only.
3. **The code is public (SEC-01).** No secrets or real employee data were found in it (checked: 0 of 94 names, 0 of 82 emails, no keys in history), but an internal HR system should not be public, and anyone with push access can change `main` directly.

## Remediation log

16 December 2026, approved by the project owner after the audit. Each fix has a regression test that fails on the old code.

| ID | Change | Test |
|---|---|---|
| PRV-01 | The public lookup returns only the first name and the masked email. Full name, department, designation and HR's reasons are no longer sent. `deploy/linux/nginx.conf` has commented `allow`/`deny` lines to limit the site to the office network | `test_release1.py` asserts those fields are absent |
| CON-01, CON-02 | On SQLite, `get_event(lock=True)` takes the database write lock before reading, so a second click waits and then sees the first one's result. Any remaining database-rule conflict returns 409 "Someone else changed this at the same moment" instead of 500 | `test_concurrency.py`: six Generates at once give no 500 and one draw; six Releases give one 200 and one audit entry (the old code gave six) |
| ALG-01 | The fallback matcher searches with an explicit stack instead of recursion | `test_allocation.py` runs 1,200 people under a recursion limit 60 frames above the test (old code: RecursionError). Separately, 20 of 20 draws of 1,000 people with the department rule were valid, about 5.5 s each |
| ALG-02 | The comment now describes shuffle-and-link | n/a |
| OBS-01 | `scripts/health_alert.py`, runs by itself every 2 minutes (systemd timer `deploy/linux/apis-santa-alert.timer`, or the Windows task from `deploy/windows/install-alert-task.ps1`). It emails `ALERT_EMAILS` once after 3 failed checks (about 6 minutes), once on recovery, and when failed emails increase (a count only) | `test_health_alert.py`, including a real send through the outbox provider |

Still open and outside code: INF-01 (server from IT), SEC-01 (GitHub settings), BIZ-01 (switch on "only people in the HR list" for the real event), DEP-01 (Render setting).
