# Production readiness checklist

Audit date: 15 December 2026, commit `7f0a236`. "Met" means verified in this audit; "Not met" means verified as missing; "Not verified" means it could not be checked from here.

## Release gates

| # | Gate | State | Evidence or what is missing |
|---|---|---|---|
| 1 | All critical workflows pass | **Met** | CI end-to-end browser run (register, confirm, draw, second-admin approval, release, Golden Gift, gift desk, reveal, complete, feedback) passed on `7f0a236`; 69 backend test results pass |
| 2 | No duplicate or incorrect assignments | **Met** | 0 invalid mappings from 2 to 1,000 people; database constraints stopped a concurrent duplicate. ALG-01 affects only 1,000+ people with the department rule |
| 3 | No unauthorised access to assignments | **Met** | 103 routes probed; viewer and HR admin without the right get 403; no Santa identity in employee responses |
| 4 | No Critical or High security issue | **Not met** | SEC-01 (public repository, unprotected `main`) and PRV-01 (public employee lookup) |
| 5 | Transactions preserve integrity | **Met**, with CON-01 and CON-02 to tidy | No partial or duplicate data under concurrent requests; error responses and duplicate audit entries remain |
| 6 | Email failures tracked and recoverable | **Met** | Queue with retries, stuck-job recovery, HR retry and resend, idempotency verified |
| 7 | Backup and restore tested | **Met for the code; not on the real server** | Restore of a verified backup matched row counts; must be repeated on the internal server |
| 8 | Admin permissions independently verified | **Met** | Probes for viewer, HR admin, super admin and employee roles |
| 9 | Phone registration works | **Partly met** | Playwright phone-layout test passes (390 px). Real Android and iPhone not tested |
| 10 | Automated regression tests pass | **Met** | CI green on every push this week |
| 11 | Production deployment and rollback verified | **Not met** | No production host yet (INF-01) |
| 12 | HR has tested the whole event | **Not verified** | Needs HR's own walkthrough on the internal server with test data |

## Before go-live (in order)

Update 16 Dec: the code parts of steps 3, 5 and 6 are done (see the remediation log in `RISK_REGISTER.md`). Still needed on the server: uncomment the office-network lines in `nginx.conf` and schedule the alert task.

1. IT provides the internal server; install from `docs/DEPLOY-INTERNAL.md` (INF-01).
2. Make the repository private, protect `main`, turn on Dependabot alerts (SEC-01).
3. Fix PRV-01: the public lookup shows only found or not found, and the site is reachable from the office network only.
4. Turn on "only people in the HR list may join" for the real event (BIZ-01).
5. Fix CON-01 and CON-02 (write lock on SQLite) and ALG-01 (iterative matcher), each with a regression test.
6. Add the health-check alert email (OBS-01).
7. Import the real HO list on the server, send one real test email, rehearse backup restore and rollback once.
8. HR walkthrough with test data, then wipe and start the real event.

## Can wait until after 25 December

- LIF-01 (pause and cancel)
- AUD-01 (keep superseded matches)
- RL-01 (per-employee limits; mostly solved by the internal network)
- PRF-01, CFG-01, ALG-02
- Frontend unit tests
- Multi-event platform
