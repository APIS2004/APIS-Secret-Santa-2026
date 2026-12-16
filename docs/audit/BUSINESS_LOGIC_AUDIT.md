# Business logic and allocation audit

Audit date: 15 December 2026, commit `7f0a236`.

## Event lifecycle

The event is an explicit state machine (`backend/app/services/event_flow.py`, `TRANSITIONS`), not independent flags. Every action checks the current state first (`check_transition`) and refuses with a clear message otherwise.

DRAFT, APPROVED, REGISTRATION_OPEN, REGISTRATION_CLOSED, PARTICIPANTS_APPROVED, ASSIGNMENTS_GENERATED, ASSIGNMENTS_RELEASED, EVENT_COMPLETED, ARCHIVED.

| Scenario | Expected | Result | How verified |
|---|---|---|---|
| Event not open | Cannot register | Pass | `registration_is_open` requires REGISTRATION_OPEN; public register returns 409 |
| Before start / after end time | Cannot register | Pass | Start and end times checked in `registration_is_open`; covered in `test_self_registration.py` |
| Registered but email not confirmed | Not in the draw | Pass | `counts_as_participant`; load test showed unconfirmed rows counted as 0 |
| Not eligible | Excluded | Pass | `ineligibility_reasons` blocks participant approval until HR marks them |
| Approved | In the draw | Pass | 500-person run: 500 approved, 500 matched |
| Draw done | No second draw by accident | Pass | Generate only from PARTICIPANTS_APPROVED or ASSIGNMENTS_GENERATED; after release it is refused (409) |
| Released | Each Santa sees only their own match | Pass | `/portal/assignment` returns only the caller's recipient; probe found no Santa identity in employee responses |
| Completed | Records kept | Pass | Complete moves to EVENT_COMPLETED; there is no delete path; archive is read-only |
| Reopen after completion | Not possible | Pass | No transition leaves EVENT_COMPLETED except archive |
| Cancelled event | Everything restricted | **Gap (LIF-01)** | There is no Cancelled or Paused state |
| Register twice | Refused | Pass | Unique (event, employee) constraint; same email with another ID refused |
| Register with a different email | Refused when in the HR list | Pass | The HR list email is the source of truth (`public.py`) |
| Change hints after the draw | Only while allowed | Pass | `can_edit_wishes` limited to `WISHES_EDITABLE` states |
| Leave after the draw | Few matches change | Pass | `repair_after_withdrawal`: 1,000-person test changed exactly 1 match |
| Fix a match without losing history | History kept | **Partial (AUD-01)** | The audit log records who left and how many matches changed, but the old rows are deleted |

### Findings

**LIF-01 (Medium): no Cancelled or Paused state.**
- **Evidence:** `TRANSITIONS` has no cancel or pause action.
- **Business impact:** if HR must stop the event (for example, a mistaken release or office closure), there is no single switch. Only the chat has its own toggle.
- **Fix:** add a `paused` flag checked by the public, portal and worker routes, plus a CANCELLED terminal state.
- **Check:** paused event refuses register, chat and wall posts, and email sending, and shows a notice.

**AUD-01 (Medium, design choice): the mapping before a repair is not kept.**
- **Evidence:** `withdraw_after_draw` deletes the leaver's row and the changed rows. The audit entry deliberately stores no pairs.
- **Impact:** after a dispute HR cannot prove who had whom before the change.
- **Fix:** keep superseded rows with a `superseded_at` column, readable only by `assignment_viewer`, with every view audited.
- **Check:** after a repair, the previous pairs can be listed by an authorised admin and not by anyone else.

**BIZ-01 (Medium): open registration is the default.**
- **Evidence:** `Event.require_master_match` defaults to False. The live test event returns `"require_master_match": false`.
- **Impact:** a person outside Head Office with an @apisindia.com mailbox can register with an invented ID. Email confirmation and HR participant approval still stand in the way.
- **Fix:** turn it on for the real event, now that the HR list exists. Consider making it the default.
- **Check:** an unknown ID gets "We could not find this employee ID".

## Allocation algorithm

`backend/app/services/allocation.py`:
- **Without rules:** one random cycle through everyone, so there are no mutual pairs and no small closed loops.
- **With "avoid same department" or "do not pair" rules:** up to 5,000 random cycles are tried, then a randomised perfect matching (Kuhn's algorithm) is used.
- **Every result** is checked by `validate_assignments` before it is saved.
- **The database backs this up:** unique (event, version, santa), unique (event, version, recipient), and santa ≠ recipient.

### Scale test (synthetic ids, `scratchpad/audit2/alloc_scale.py`)

| People | No rules | Mutual pairs allowed | Avoid same department | Department + "do not pair" |
|---:|---|---|---|---|
| 2 | Refused (needs 3) | Valid | Refused (needs 3) | Refused (needs 3) |
| 3 | Valid | Valid | Valid | No valid draw (correct message) |
| 4 | Valid | Valid | Valid | No valid draw (correct message) |
| 5, 10, 11 | Valid, 20 of 20 | Valid | Valid | Valid |
| 100, 101 | Valid, under 1 ms | Valid | Valid, about 0.5 s | Valid, about 0.5 s |
| 500 | Valid, 0.7 ms | Valid | Valid, about 3 s | Valid, about 2.6 s |
| 1,000 | Valid, 1.4 ms | Valid | **1 of 5 runs: RecursionError** | Valid, about 7 s |

- **Correctness:** across all runs there were 0 invalid mappings, 0 self-matches and 0 duplicate recipients.
- **Fairness:** for 4 people all 6 possible cycles came up equally often (16.3% to 16.9% each, 60,000 draws).
- **Withdrawal repair:** at 1,000 people the repair changed 1 match and the result was valid.
- **Concurrent draws:** six Generate requests at the same moment left exactly 1 mapping version with 7 rows (see CON-01 for the error responses).

**ALG-01 (Low now, High at 1,000 people): recursion limit in the fallback matcher.**
- **Evidence:** `_random_matching.try_assign` recurses once per augmenting step. Python's default limit is 1,000.
- **Impact:** an HTTP 500 on Generate for very large events with the department rule on. Head Office has 94 people, so it is not reachable this year.
- **Fix:**
  - Rewrite the augmenting path search as an iterative loop.
  - Catch `RecursionError` as an `AllocationError` meanwhile.
- **Check:** the 1,000-person department test passes 20 of 20 runs.

**ALG-02 (Info):** the comment says Sattolo's algorithm; the code shuffles and links in order. The result is the same uniform single cycle. Fix the comment.

**CON-01 / CON-02:** see SECURITY_AUDIT_REPORT.md and DATABASE_AUDIT_REPORT.md.
