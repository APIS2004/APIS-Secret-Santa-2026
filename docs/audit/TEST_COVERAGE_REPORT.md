# Test coverage report

Audit date: 15 December 2026, commit `7f0a236`.

## What exists

| Layer | Tool | Count | Runs in CI |
|---|---|---|---|
| Backend unit and API tests | pytest | 50 test functions, all passing (shown as 69 results, because some tests run in several variants) | Yes |
| Allocation rules | pytest (`test_allocation.py`) | 16 | Yes |
| Browser end to end | Playwright (`frontend/e2e/event.spec.ts`) | 2 long scenarios (full event; phone layouts) | Yes |
| Demo recording | Playwright (`frontend/demo/demo.spec.ts`) | 1 scenario with assertions at each step | On demo changes, or by hand |
| Type check | `tsc -b` | All frontend code | Yes |
| Lint | oxlint | All frontend code, 0 errors | Locally |
| Frontend unit tests | none | 0 | No |
| Dependency scan | `npm audit` (0 issues, run by hand); `pip-audit` not run | n/a | No |
| Load tests | scripts written for this audit | n/a | No |
| Security probes | scripts written for this audit | n/a | No |

## Backend line coverage (pytest-cov, 15 Dec)

**Total: 82% of 3,540 statements.**

| Module | Coverage | Note |
|---|---:|---|
| `api/v1/emails.py` | 48% | Email admin page: retry, resend and export paths partly untested |
| `api/v1/common.py` | 53% | Excel helpers |
| `api/v1/employees.py` | 55% | Employee edit and deactivate paths |
| `worker.py` | 57% | Background loop is started outside tests |
| `services/email/providers.py` | 64% | Gmail and SMTP providers cannot run in tests (the outbox provider is used) |
| `api/v1/auth.py` | 67% | Password change and lockout-expiry paths |
| `main.py` | 71% | Startup and static-file serving |
| `api/v1/assignments.py` | 78% | |
| `services/event_flow.py` | 78% | |
| `services/allocation.py` | 85% | The large-group fallback path was exercised only by this audit's scale test |
| `api/v1/chat.py`, `wall.py`, `public.py` | 94% to 96% | |

## Findings

**TST-01 (Medium):**
1. There are no frontend unit tests. Helpers such as link checking, snow density and share text are covered only through the browser tests.
2. CI does not scan dependencies. `pip-audit` could not run on this PC (Smart App Control). Add `pip-audit` and `npm audit --omit=dev` as CI steps; both are free.
3. The concurrency races (CON-01, CON-02) and the 1,000-person allocation (ALG-01) have no regression tests. Add:
   - a pytest that fires two Generate calls on SQLite;
   - an allocation test at 1,000 people with the department rule.
4. Email-provider failure paths (Gmail errors, timeouts) are tested only through the retry logic, not against provider errors.

**Rule to adopt:** every fixed defect gets a regression test. The repository already follows this for most fixes (for example, `test_hardening.py`).
