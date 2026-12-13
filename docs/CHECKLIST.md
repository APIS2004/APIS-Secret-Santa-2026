# Release 1 Implementation Checklist

Branch: `release-1`. An item is done only when a test covers it.

## Foundation
- [x] Restore the 9 Dec event system (employees, events, registration, draw, Gmail queue, audit): 42 tests pass
- [x] SQLite: UTC timestamps, foreign keys, WAL, busy timeout (tests)
- [x] Migration for the draw approval fields, checked up and down on SQLite
- [ ] Production SQLite location outside the app folder, nightly backup, tested restore
- [ ] One background worker process only

## Security
- [x] Ignore spoofable forwarded headers in rate limits (test)
- [x] Second HR admin must approve the draw; automation waits for approval (tests)
- [ ] Reason captured when viewing the full mapping

## Employee experience (to the new design)
- [ ] Welcome page with rules and Buzzy
- [ ] Registration verified against the master, details prefilled
- [ ] Personal page by secure link: status, preferences, waiting room
- [ ] Golden Gift reveal with skip, reduced-motion version
- [ ] Countdown and event-day page

## HR command centre
- [ ] Employee import with preview before commit
- [ ] Readiness checklist (owner, status, due date)
- [ ] Gift exchange register
- [ ] Unknown email status and reconciliation

## Deployment (needs IT answers)
- [ ] Server type and address confirmed
- [ ] Gmail API reachable from the server
- [ ] Nginx, service unit, HTTPS, runbook, rollback
