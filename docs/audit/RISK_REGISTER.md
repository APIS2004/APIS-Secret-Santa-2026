# Risk register

Audit date: 15 December 2026. Code audited: branch `release-1` at commit `7f0a236`. Every finding below was verified by reading code or by running a test; how each was verified is given under Evidence. Nothing was changed in the application during the audit.

Severity is rated for this year's event (Head Office, 94 employees in the master list). Where a finding gets worse as the event grows, that is stated.

| ID | Module | Severity | Finding | Status |
|---|---|---|---|---|
| INF-01 | Infrastructure | Critical (release gate) | The always-on production host (APIS internal server) is not set up. The only live copy is a free Render test site that sleeps and whose database expires on 12 Jan 2027 with no backups. | Open |
| SEC-01 | GitHub | High | The repository is public and `main` has no branch protection; Dependabot alerts are off. | Open |
| PRV-01 | Privacy | High on an internet host, Medium on the internal network | The public lookup returns any employee's name, department, designation and registration status for an employee ID, to anyone, without signing in. | Open |
| BIZ-01 | Business logic | Medium | "Only people in the HR list may join" (`require_master_match`) is off by default and off on the test event. Anyone with an official-domain mailbox can register with an invented ID. | Open |
| CON-01 | Concurrency | Medium | Pressing Generate several times at once returns HTTP 500 to all but one request. Data stays correct. | Open |
| CON-02 | Concurrency | Medium | Pressing Release several times at once records "released" several times in the audit log. Emails are not duplicated. | Open |
| AUD-01 | Audit trail | Medium | Removing someone after the draw deletes the old matches. The mapping before the change cannot be reconstructed. | Open (design choice) |
| RL-01 | Rate limiting | Medium | Limits are per IP address and in memory. Staff behind one office internet address share the limits (120 registrations or 10 HR logins per window), and a restart clears them. | Open |
| LIF-01 | Lifecycle | Medium | There is no Cancelled or Paused state and no single emergency lock. Only the chat has its own switch. | Open |
| OBS-01 | Monitoring | Medium | No alerting. Failures show only in logs, the Emails page and the audit log, when someone looks. | Open |
| ALG-01 | Allocation | Low now, High at 1,000 people | With "avoid same department" on, the fallback matcher is recursive. At 1,000 participants 1 run in 5 failed with RecursionError (HTTP 500). It is not reachable at 94 people. | Open |
| TST-01 | Testing | Medium | There are no frontend unit tests and no dependency or load checks in CI. Backend coverage is 82%, with weak spots in emails, employees and the worker. | Open |
| DEP-01 | Deployment | Medium (unverified) | Render deploys on push. Whether it waits for CI to pass could not be checked without the Render dashboard. | Unverified |
| EML-01 | Email | Low (unverified) | Gmail sending limits depend on the account type. Fine for 94 people; not verified for the sender account. | Unverified |
| PRF-01 | Performance | Low | Fifty HR dashboard requests at once took 9.5 s median (0.07 s alone). It is a single process on SQLite; the HR team is a handful of people. | Open |
| CFG-01 | Configuration | Low | If `ENVIRONMENT=production` is forgotten, cookies lose the Secure flag and the API docs are served. | Open |
| ALG-02 | Allocation | Info | A comment names Sattolo's algorithm; the code uses shuffle-and-link. Both give a uniform single cycle (verified). | Open |

## Top risks to the event, in plain words

1. **There is nowhere permanent to run it yet (INF-01).** Until IT provides the internal server, the event depends on a free site that takes 30 s to wake and loses its data in January.
2. **Anyone on the internet can look up colleagues by employee ID (PRV-01)** while the app is on a public host. On the internal network this shrinks to office staff only.
3. **The code is public (SEC-01).** No secrets or real employee data were found in it (checked: 0 of 94 names, 0 of 82 emails, no keys in history), but an internal HR system should not be public, and anyone with push access can change `main` directly.
