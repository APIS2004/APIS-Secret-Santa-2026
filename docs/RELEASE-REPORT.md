# Release report: product excellence pass (14 December 2026)

Status words: **PASS** = tested and works. **FAIL** = tested and does not work yet. **NEEDS APPROVAL** = a decision or spend only you can make. **NOT TESTED** = changed or present but not yet proven.

Commits: `c2383d2` (lifecycle, registration address, motion) and `7e7d6fa` (HR portal loaded on demand), on `release-1`, pushed. CI run 49172036690 passed (backend, frontend, browser end-to-end, Docker). Demo run 49172036763 recorded a new 6:55 video, checked frame by frame.

## 1. Issues seen in the demo video

| Issue | Cause found | Fix | Status |
| --- | --- | --- | --- |
| Share card and QR code showed a localhost address | The page built the link from the browser's own address, so a recording on a local machine printed localhost | The server now sends one `registration_url` from `PUBLIC_BASE_URL`; the share card and poster use it. In production the server refuses to start with a localhost address. The demo recorder now uses the test-site address. | Backend: **PASS** (test). Share card shows the test-site address: **PASS** (new video). QR scanned with a phone: **NOT TESTED** |
| Different dates on different screens | 1) Countdowns counted to midnight, ignoring the exchange time. 2) After HR released the draw early, employee pages still showed the planned date. 3) The demo moves the exchange to "today" to show event day (shown on screen as "Fast forward"). | One helper `exchangeStart` for every countdown (date plus time, in IST). Timeline shows "Done <actual time>" once released. All dates come from the one event record. | **PASS** in CI browser tests and the new video; check on a real phone: **NOT TESTED** |
| Completed event while the control centre still showed an earlier step | The automation plan showed a step as "Scheduled" if automation had not recorded it, even when HR had done it by hand, and even when automation was off | Steps HR passed by hand show "Done by HR" or "Not needed"; with automation off they show "Waiting: automation off". The control centre shows only a step that will really run; otherwise the next HR step with a link; "All done" when completed. Lifecycle bar gains "Draw approved" and "Exchange day". | **PASS** (test, and the new video: "Next step for HR" while registering, "All done" and stage 10 of 10 when completed) |
| Dark banner at the bottom | Recording caption added by the demo script; **not part of the app** | Made a smaller card in the bottom-right corner of future recordings | **PASS** (not in app code) |

## 2. Motion and Buzzy

| Item | Status |
| --- | --- |
| Buzzy states: wave (greeting), think, wait (gift carrying), cheer (happy, success, celebration), shush, sleep, **new**: deliver (envelope after joining and "confirm your email"), excited (beside the closed Golden Gift), and a one-time fly-in entrance | **PASS** (renders in CI and the new video) |
| Golden Gift: wiggle of anticipation, lid flies off, confetti, Buzzy cheers, name blurs into focus, hints follow in a stagger; about 1.5 s; "Skip the animation" kept; reduced motion opens instantly | **PASS** (e2e test opens it; seen in the new video) |
| Golden Gift rules: shows only the signed-in person's match (server reads it from the session, no ID in the URL); nothing is generated during a reveal; survives refresh | **PASS** (existing tests `test_employee_journey_end_to_end`, `test_viewer_cannot_see_assignments`) |
| Animations pause in background tabs and respect reduced motion | **PASS** (code review); smoothness on an ordinary Android phone: **NOT TESTED** |

## 3. Backend hosting

Measured cold start on the test site: **27.7 s** for the first request after idling, then 1.1 to 1.2 s. Render's free plan sleeps after 15 minutes of no traffic. Details and the comparison are in `docs/HOSTING-DECISION.md`.

| Item | Status |
| --- | --- |
| Cause identified (Render Free plan, also Neon Free sleeps after 5 min) | **PASS** |
| Production host: APIS internal server (recommended) or Render Starter at $7 a month | **NEEDS APPROVAL** |
| Cold start solved | **FAIL** until the chosen host is deployed and measured after an idle period |

## 4. Data and assignments

| Item | Status |
| --- | --- |
| Employee code and email unique; one registration per person per event; one Santa and one recipient per person per draw (database constraints) | **PASS** |
| Import: duplicate codes rejected, missing emails listed, preview before saving, audit-logged | **PASS** (`test_master_import_preview_then_commit`) |
| Draw: no self, no duplicates, do-not-pair rules, feasibility check, second-admin approval, controlled release, leaver re-matched without touching others | **PASS** (allocation, repair and full-flow tests) |
| Demo data kept apart: demo people exist only inside the CI recording database; never imported anywhere | **PASS** |
| The real list of 94 employees loaded on the production host | **NOT TESTED** (waits for the host) |
| Production database on persistent local disk with daily backups | **NOT TESTED** (waits for the host); backup script itself **PASS** (`test_backup_script_makes_a_verified_copy`) |

## 5. Email reliability

| Item | Status |
| --- | --- |
| Same email never queued twice (idempotency key) | **PASS** |
| Temporary failure retried later with a delay, bounded attempts; permanent failure stops | **PASS** (new `test_email_retry_is_bounded_and_never_sends_twice`) |
| An assignment email interrupted mid-send is marked failed and never resent without HR choosing to | **PASS** (same test) |
| Real Gmail delivery to employees | **NOT TESTED** on purpose (needs your approval; the test site redirects all mail to one address) |

## 6. Security

| Item | Status |
| --- | --- |
| HR login with lockout, CSRF on every change, HttpOnly SameSite cookies (Secure in production) | **PASS** (tests) |
| No cross-site API access (no CORS opened) | **PASS** (code) |
| Gift photo upload: checked by file content (JPEG, PNG, WebP), 1.2 MB cap | **PASS** (`test_gift_photo_upload_view_and_email`) |
| Viewer role cannot see assignments; every mapping view is audit-logged | **PASS** |
| Secrets only in environment variables, never in the repository | **PASS** |

## 7. Performance

| Measure | Before | After |
| --- | --- | --- |
| Main script (CI build of ed573d6) | 606 KB, 191 KB compressed, includes the whole HR portal | Employee script 466 KB, **150 KB compressed (21% less)**; HR portal is a separate 143 KB (43 KB compressed) file loaded only at /admin. **PASS** (CI run 49172036690) |
| Backend first response after idle (test site) | 27.7 s | Depends on the host decision |

## 8. Tests run today

| Suite | Result |
| --- | --- |
| Backend (pytest) | **PASS**, 65 tests (3 new) |
| Front-end type-check (app and demo recorder) | **PASS** |
| Browser end-to-end, build, Docker image | **PASS** (CI run 49172036690) |

## 9. Not done in this pass

- Regrouping the HR sidebar: reviewed, the existing grouped sections were kept; no change made.
- Full mobile audit on a real Android phone, and a phone scan of the QR code.

## 10. Needs your decision

1. **Production host**: APIS internal server (ask IT for a server, a host name and an HTTPS certificate) or Render Starter at $7 a month.
2. **Real emails**: approval before any mail goes to employees.

## 11. Full audit, 14 December 2026 (commit 6c1236d)

Method: every API route read for its permission check; the CI-built app run locally with 8 made-up employees and driven by hand at phone size (375 px) and desktop (1440 px) through join, waiting room, draw, Golden Gift, refresh, and all 14 HR pages; server log and browser console checked.

| Area | Result |
| --- | --- |
| Every HR route requires sign-in and the right role; every employee route is tied to the signed-in employee (no IDs in URLs) | **PASS** |
| Public endpoints rate-limited; lookup shows only a masked email | **PASS** |
| Server log during the whole walkthrough | **PASS** (no errors) |
| Golden Gift on a phone was below the first screen | **FAIL, fixed**: main card now first |
| Join steps on a phone: form started 60% down the screen after every step | **FAIL, fixed**: shorter header, scroll to the form |
| Golden Gift rays drew as one stray line | **FAIL, fixed** |
| HR Email page wider than a phone screen | **FAIL, fixed** (and the same guard on every HR grid) |
| Row actions (Edit, Open, Remove from draw) 16 px tall on touch screens | **FAIL, fixed**: 36 px tap area |
| Confetti worker blocked by the security policy (console error) | **FAIL, fixed** |
| Same "next step" shown twice on the dashboard | **FAIL, fixed** |
| Golden Gift stays opened after refresh and shows only one's own match | **PASS** |
| Backend tests | **PASS**, 65 |
| Fixes above checked in a browser after the change | **NOT TESTED** until CI runs on the push |
