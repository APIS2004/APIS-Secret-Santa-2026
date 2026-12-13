# Release 1 Implementation Checklist

Branch: `release-1`. An item is done only when a test covers it. "Backend test" = pytest (passing locally). "Browser test" = Playwright, which runs only in GitHub Actions: **written but not yet run** until `release-1` is pushed. Items that depend on a browser test alone stay unticked until that run passes.

## Foundation
- [x] Restore the 9 Dec event system (employees, events, registration, draw, Gmail queue, audit) (backend tests)
- [x] SQLite: UTC timestamps, foreign keys, WAL, busy timeout (backend tests)
- [x] Migrations match the models (`alembic check`), up and down on SQLite
- [x] Verified online backup script with rotation and labelled backups (backend test)
- [x] One app process with one worker (service files run `--workers 1`)

## Security
- [x] Ignore spoofable forwarded headers in rate limits (backend test)
- [x] Second HR admin must approve the draw; automation waits for approval (backend + browser tests)
- [x] Reason required and logged to view or export the match list (backend test)
- [x] Employee sees only their own match; HR gift register never shows pairs (backend test)
- [x] Confirmation always goes to the master email; someone cannot redirect a colleague's (backend test)

## Employee experience
- [ ] Welcome page with timeline, rules and Buzzy (browser test, pending first CI run)
- [x] Four-step registration: find by employee ID, confirm details from master, gift hints with photo, rules (backend + browser tests)
- [x] Employees missing an email in the master can give one; flagged for HR (backend test)
- [x] Personal page from the emailed link: journey, waiting room, wishes editable until release, withdraw (backend + browser tests)
- [ ] Golden Gift reveal with skip; reduced motion opens directly (browser test, pending first CI run; the API behind it is covered by backend tests)
- [x] Gift ready button; announcements from HR (backend + browser tests)
- [x] Lost link: request a fresh one by employee ID, at most one per 10 minutes (backend test)
- [ ] Feedback on the personal page after the event (built; no test yet)
- [x] Event-day page: time, venue and a gift checklist on the exchange day (backend test; browser test pending CI)
- [x] Secret Santa reveal, controlled by HR, only from the exchange day, each person sees only their own Santa (backend test; browser test pending CI)

## HR command centre
- [x] Employee import with preview before commit, defaults for missing columns, email warnings (backend + browser tests; real HO file checked: 94 rows, 0 errors)
- [x] Readiness checklist seeded with an event plan (owner, status, due date, notes) (backend + browser tests)
- [x] Gift register with "received at desk" (backend + browser tests)
- [x] Announcements (backend + browser tests)
- [ ] Unknown email status and reconciliation (Release 2)
- [x] Withdrawal after the draw: re-matches only the 1 to 3 colleagues affected (tiny groups: closest valid draw), new email only to them, reason logged (backend tests; browser test pending CI)
- [x] "Do not pair" rules, both directions, respected by every draw and every repair, fixed once the draw is out (backend tests; browser test pending CI)

## Deployment
- [x] Release bundle built by CI (`apis-santa-release` artifact)
- [x] Linux service + Nginx config, Windows scripts, runbook (docs/DEPLOY-INTERNAL.md)
- [ ] Server type, address and certificate confirmed by IT
- [ ] Gmail API reachable from the server
- [ ] UAT sign-off by the Event Manager
