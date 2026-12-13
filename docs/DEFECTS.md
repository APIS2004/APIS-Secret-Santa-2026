# Defect and Risk Register

| ID | Found | Severity | Item | Status |
|---|---|---|---|---|
| S1 | Phase 0 | High | Open form let anyone register any employee ID | Partly fixed on `release-1`: email confirmation is back, so a registration only counts once the owner of the address clicks the link. Fully fixed when "require master match" is turned on after the master is imported. |
| S2 | Phase 0 | Medium | Rate limits used the client-supplied `X-Forwarded-For` header | Fixed on `release-1`: only the server-resolved address is used. Internal server must set `FORWARDED_ALLOW_IPS=127.0.0.1` (Nginx). The Render Dockerfile still trusts all proxies; it is staging only. |
| S3 | Phase 0 | Low | Rate limits in memory only | Accepted for one server process |
| S4 | Phase 0 | Medium | Same admin could generate and approve the draw; automation could release with no human approval | Fixed on `release-1` (setting on by default; automation waits for approval) |
| S5 | Phase 0 | Low | No reason recorded when viewing the full mapping | Open (Release 1 backlog) |
| S6 | Phase 0 | Low | No re-authentication for release or mapping export | Open (Release 2) |
| D1 | Phase 0 | Medium | Times shifted 5.5 hours on SQLite | Fixed on `release-1` for every timestamp column, with a test |
| D3 | Phase 0 | Medium | SQLite had no foreign keys, WAL or busy timeout | Fixed on `release-1`, with a test |
| D4 | Phase 0 | Medium | Background worker starts in every web process | Open: run one process on the internal server, or split the worker out |
| D7 | Phase 0 | Info | Frontend cannot be built on the development PC | Builds run in GitHub Actions |
| D10 | Release 1 | Medium | The live Neon database is at migration `c3d5f7a9e1b2` (simple form), which `release-1` does not contain | Do not deploy `release-1` to the current Render service against Neon. Target is a fresh SQLite database on the internal server. |
| C1 | Release 1 | Low | Login page claimed a reason is logged for mapping views | Fixed wording |
