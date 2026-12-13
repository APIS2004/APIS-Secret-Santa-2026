# Hosting decision: why the site "sleeps" and what to do about it

Checked 14 December 2026. Prices and limits are quoted from the providers' own pages on that date.

## What is running today

| Service | Branch | Render plan | Database |
| --- | --- | --- | --- |
| apis-secret-santa-2026 (old form version) | main | Free | Neon Postgres (free) |
| apis-santa-release1-test (this release, test only) | release-1 | Free | Render Postgres, free, expires 12 Jan 2027 |

Both web services are on Render's **Free** plan, in Singapore, with health check `/api/health`. Neither has a disk.

## The cause, measured

Render's docs (https://render.com/docs/free):
- "Render spins down a Free web service that goes 15 minutes without receiving any inbound traffic."
- Waking up "takes about one minute".
- Free web services cannot use persistent disks; local files are lost on spin-down or redeploy.
- "Free Render Postgres databases expire 30 days after creation" (then a 14-day grace period, then deletion).

Measured on the test site today after it had been idle:

| Request | Time |
| --- | --- |
| First request (asleep) | **27.7 s** |
| Next requests (awake) | 1.1 to 1.2 s |

So the delay is the Free plan itself, not the application. No front-end change can remove it, and keep-alive pings are ruled out (they work around the plan's terms).

Neon's free plan (https://neon.com/docs/introduction/plans) also scales the database to zero "After 5 min" idle, and the FAQ says this "can't be disabled". With Cloudflare Pages + Render Free + Neon Free, an employee can hit two cold starts in a row.

## Options

| | A. Render paid | B. APIS internal server | C. Cloudflare Pages + Render + Neon (all free) |
| --- | --- | --- | --- |
| Sleeps when idle | No (only Free services spin down) | No | Yes: web after 15 min, database after 5 min |
| Monthly cost | Web "Starter" $7 (512 MB RAM). Database: Render Postgres from $6, or keep Neon Free (sleeps) | No new spend | $0 |
| Data persistence | Paid Postgres, or SQLite on a disk at $0.25 per GB per month | SQLite on the server's own disk, nightly backups (scripts in `deploy/`) | Neon Free: 1 GB per project, 100 compute-hours per month |
| Reachable from phones outside the office | Yes | Only if IT publishes it (DNS, HTTPS, firewall) | Yes |
| Who maintains it | Render | APIS IT | Render, Neon, Cloudflare |
| Data stays inside APIS | No | Yes | No |
| Work needed | Change the plan in Render (needs a card) | IT provides a server; follow `docs/DEPLOY-INTERNAL.md` | Split the frontend build out; does not fix sleeping |

## Recommendation

1. **Production: B, the APIS internal server**, as decided on 13 December. It never sleeps, costs nothing new, and keeps employee data inside APIS. Everything needed is already in the repository: `deploy/linux` (systemd service, nginx), `deploy/windows` (run and backup scripts), `backend/scripts/backup_db.py` (verified daily backup) and `docs/DEPLOY-INTERNAL.md`. The only open item is the server itself from IT: OS, a host name such as `santa.apisindia.com`, an HTTPS certificate, and whether phones off the office Wi-Fi must reach it.
2. **If IT cannot give a server in time: A**, upgrading the web service to Render Starter ($7 a month). This needs your approval and a payment method; I have not changed any plan. The database must then not be Neon Free or Render Free, because both sleep or expire; Render Postgres from $6 a month is the matching choice.
3. **C is not recommended for production.** Adding Cloudflare Pages speeds up the first paint of the page, but the API and database still sleep, so registration and the Golden Gift would still wait up to about 30 seconds.

The cold-start problem is **not solved yet**: it will be solved only once the production host is chosen and the deployed site is measured again after an idle period.

## Settings every host must have

- `PUBLIC_BASE_URL` = the address employees open (for example `https://santa.apisindia.com`). Emails, the share card and the QR code all use it. The server now refuses to start in production if it is a localhost address.
- `ENVIRONMENT=production`, a strong `BOOTSTRAP_ADMIN_PASSWORD`, Gmail OAuth values, and `EMAIL_REDIRECT_TO` set only on test sites.
- SQLite: `DATABASE_URL` must point at a file on local disk outside the application folder, never a network share and never a Render Free filesystem.
