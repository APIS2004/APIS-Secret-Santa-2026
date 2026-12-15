# APIS Secret Santa 2026: production readiness audit

**Date:** 15 December 2026. **Scope:** the whole application on branch `release-1`, commit `7f0a236`. **Method:** code reading plus tests run for this audit:
- the allocation engine from 2 to 1,000 people;
- authorization probes on all 103 API routes;
- concurrent duplicate requests;
- a 500-person load run;
- backup and restore;
- dependency and secrets scans;
- read-only checks of the live test site.

All tests used made-up employees on a local copy. No application code was changed.

## Verdict

**The application is sound, but it is not ready for release, for two reasons outside the core code.**

**What already works:**
- The draw is correct.
- Assignments stay private.
- Permissions hold.
- Emails are reliable and never duplicated.

**What blocks release:**
- **No permanent home:** it has nowhere to run in production yet.
- **Too exposed:**
  - the repository is public;
  - while the app runs on an internet host, anyone can look up colleagues by employee ID.

## What was proven

| Question | Answer | Evidence |
|---|---|---|
| Does everyone get exactly one recipient, never themselves? | Yes | 0 errors across all sizes from 2 to 1,000; the database also enforces it |
| Is the draw fair? | Yes | All possible draws for a small group came up equally often (60,000 trials) |
| Can a double click create two draws? | No | The database stopped it; HR currently sees an error message (CON-01) |
| Can anyone see another person's match? | No | Every route probed; only named HR admins can, with a written reason that is logged |
| Is the chat anonymous? | Yes | No Santa identity in any employee response |
| Do emails get lost or sent twice? | No | Queue with retries; six simultaneous releases sent one email per person |
| Can data be recovered? | Yes, in code | A backup restored with identical row counts; not yet rehearsed on the real server |
| Are there leaked secrets or real employee data in GitHub? | No | History scanned; 0 of 94 real names, 0 of 82 real emails, no keys |
| Is it fast enough for Head Office (94 people)? | Yes | Draw and release for 500 people under 1 second; dashboard 0.07 s per request |

## Findings by severity

- **Critical (1), INF-01:** the production server is not set up. The test site sleeps and its data expires on 12 Jan 2027.
- **High (2):**
  - **SEC-01:** public repository with an unprotected `main` branch.
  - **PRV-01:** public employee lookup by ID.
- **Medium (9):**
  - BIZ-01: open registration by default.
  - CON-01, CON-02: double-click errors and duplicate audit entries.
  - AUD-01: old matches not kept after a repair.
  - RL-01: per-IP limits behind a shared address.
  - LIF-01: no pause or cancel.
  - OBS-01: no alerts.
  - TST-01: test gaps.
  - DEP-01: deploy may not wait for CI (unverified).
- **Low or info (5):** ALG-01 (fails only above 94 people), PRF-01, CFG-01, EML-01 (unverified), ALG-02.

Details, root causes, fixes and how to check each fix are in `RISK_REGISTER.md` and the module reports.

## Cost

Every recommended fix is meant to be zero cost: code changes, GitHub settings and the APIS internal server. One item to check before acting: a private repository has a limited monthly allowance of free GitHub Actions minutes (see the account's billing page). The demo video job is the largest user and can be run by hand only.

## Recommended next steps

1. IT: provide the internal server (decides the go-live date).
2. Developer, about 1 day, after approval:
   - SEC-01 settings;
   - PRV-01;
   - BIZ-01 setting;
   - CON-01 and CON-02;
   - ALG-01;
   - OBS-01 alert;
   - with a regression test for each.
3. HR: one full walkthrough on the internal server with test data, then the real event.

## Limits of this audit

- **Not tested:**
  - Real phones (Android, iPhone);
  - real Gmail sending;
  - Render's deploy settings (no dashboard access);
  - the internal server, which does not exist yet;
  - the backend dependency scan (`pip-audit` was blocked on this PC).
- **Performance figures** come from one laptop and are indicative.
- **The audit plan named Neon and Cloudflare:**
  - Neon serves only the old `main` service.
  - Cloudflare appears only as Render's edge.
  - Neither is part of the planned production setup.

## Reports

| File | Content |
|---|---|
| `ARCHITECTURE_REVIEW.md` | System as built, the named stack against reality, strengths and weaknesses |
| `BUSINESS_LOGIC_AUDIT.md` | Lifecycle scenarios and the allocation scale test |
| `SECURITY_AUDIT_REPORT.md` | Authorization, CSRF, IDOR, injection, XSS, secrets, headers |
| `DATABASE_AUDIT_REPORT.md` | Constraints, transactions, migrations, backup and restore |
| `PERFORMANCE_AUDIT.md` | Bulk timings and concurrent load |
| `TEST_COVERAGE_REPORT.md` | Test layers and line coverage |
| `DEPLOYMENT_AUDIT.md` | Hosting, CI, email, monitoring, continuity |
| `RISK_REGISTER.md` | Every finding with severity and status |
| `PRODUCTION_READINESS_CHECKLIST.md` | Release gates and go-live order |
