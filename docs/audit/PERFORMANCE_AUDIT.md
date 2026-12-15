# Performance audit

Audit date: 15 December 2026, commit `7f0a236`.

**Read this first:** these numbers come from one laptop running one local Uvicorn process on SQLite, with synthetic employees (`scratchpad/audit2/load.py`, `load2.py`). They show relative behaviour and bottlenecks. They are not a capacity statement for the internal server or for Render.

## Bulk operations at 500 participants

| Step | Time |
|---|---:|
| Create 500 employees one by one through the API | 10.8 s |
| Approve 500 participants | 0.22 s |
| Generate the draw for 500 | 0.10 s |
| Release (queue 500 emails) | 0.63 s |
| Process 500 assignment emails (local outbox, not Gmail) | 48 s |
| HR dashboard, one request | 0.07 s |

Allocation alone (no web layer), from the scale test:
- **No rules:** 1.4 ms for 1,000 people.
- **"Avoid same department" rule:** about 3 s for 500 people and 7 s for 1,000.

## Concurrent requests (50 at a time)

| Endpoint | Requests | p50 | p95 | p99 | Result |
|---|---:|---:|---:|---:|---|
| Public registration | 100 | 1.32 s | 2.76 s | 2.96 s | 100 succeeded |
| Public registration, next 150 | 150 | 1.29 s | 1.85 s | 2.00 s | 13 succeeded, 137 limited (RL-01) |
| Public event page data | 300 | 1.30 s | 1.51 s | 1.66 s | All succeeded |
| Public lookup | 200 | 1.40 s | 1.69 s | 1.79 s | All succeeded |
| HR dashboard | 200 | 9.50 s | 15.0 s | 16.8 s | All succeeded |

- **No failures:** 0 failed requests (5xx) in any run.
- **Where the time goes:** latency is queueing. One worker process handles requests on a thread pool, and SQLite allows one writer at a time.
- **Dashboard:** it does several counting queries, so it queues longest.

## What this means for Head Office (94 people)

- **Releasing the draw** takes under a second; the emails then go out over about a minute, limited by the sender.
- **Registration day** should be comfortable on the internal server, where each PC has its own address and the rate limit is per PC. On a shared internet address the 120-per-10-minutes limit is the real ceiling (RL-01).
- **The HR dashboard** is fast for the few HR users who will use it at once. **PRF-01 (Low):** if many people watch it at once, run two Uvicorn workers or cache the dashboard for 10 to 15 seconds.

## Not measured

- **Gmail sending speed and quota (EML-01):** the audit did not send real mail.
- **Render (free plan) performance:** it sleeps after 15 minutes idle; the first request takes about 28 s (measured on 13 Dec).
- **Phone and slow-network loading:** the JavaScript bundle size and first-load time on a phone over a slow connection were not profiled this time.
