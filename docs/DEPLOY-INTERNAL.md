# Deploying on the APIS Internal Server

The setup has five parts:

- **Nginx** serves HTTPS and passes every request to the app on the same machine.
- **One app process** (FastAPI on Uvicorn) runs the website, the API and the background email worker.
- **SQLite** holds the database: one file on the server's local disk, outside the app folder.
- **The Gmail API** sends email as abhay@apisindia.com.
- **A daily backup** writes a verified copy of the database.

## 1. What IT needs to provide

| Item | Why |
|---|---|
| A server (Windows Server or Linux), 2 CPU, 4 GB RAM, 10 GB disk | Plenty for about 100 users |
| Python 3.12 or newer | Runs the app |
| An internal name, for example `santa.apisindia.local`, and a TLS certificate for it | Employees open this address |
| Outbound HTTPS to `oauth2.googleapis.com` and `gmail.googleapis.com` | Sending email through Gmail |
| A service account for the app | Runs without admin rights |

## 2. Get the release bundle

Every push runs GitHub Actions. Each run has an artifact called **apis-santa-release** containing:

- `backend/`
- `frontend/dist/` (the built website)
- `deploy/` (these files)
- `VERSION` (the git commit)

Download the bundle from the run that passed all checks. Copy it to the server as `/opt/apis-santa` on Linux or `D:\apis-santa\app` on Windows.

## 3. Linux

```bash
sudo useradd --system --home /opt/apis-santa apis-santa
sudo mkdir -p /var/lib/apis-santa /var/backups/apis-santa /etc/apis-santa
sudo python3.12 -m venv /opt/apis-santa/venv
sudo /opt/apis-santa/venv/bin/pip install -r /opt/apis-santa/backend/requirements.txt
sudo cp /opt/apis-santa/deploy/santa.env.example /etc/apis-santa/santa.env
sudo nano /etc/apis-santa/santa.env      # fill in the values
sudo chmod 600 /etc/apis-santa/santa.env
sudo chown -R apis-santa: /var/lib/apis-santa /var/backups/apis-santa
sudo cp /opt/apis-santa/deploy/linux/apis-santa.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now apis-santa
sudo cp /opt/apis-santa/deploy/linux/nginx.conf /etc/nginx/sites-available/apis-santa
sudo ln -s /etc/nginx/sites-available/apis-santa /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

Daily backup at 21:00 (`sudo crontab -u apis-santa -e`):

```text
0 21 * * * cd /opt/apis-santa/backend && set -a && . /etc/apis-santa/santa.env && /opt/apis-santa/venv/bin/python scripts/backup_db.py --dest /var/backups/apis-santa --keep 30
```

Health and failed-email alert, every 2 minutes, by itself from boot. Put the addresses to alert in `santa.env` as `ALERT_EMAILS=first@apisindia.com,second@apisindia.com`, then:

```bash
sudo cp /opt/apis-santa/deploy/linux/apis-santa-alert.service /opt/apis-santa/deploy/linux/apis-santa-alert.timer /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now apis-santa-alert.timer
systemctl list-timers apis-santa-alert.timer     # shows the next run, about 2 minutes away
```

HR hears once after 3 failed checks in a row (about 6 minutes), once when it is back, and whenever the number of failed emails goes up (a count only, never names). Each run is logged: `journalctl -u apis-santa-alert`.

## 4. Windows Server

1. Create these folders:
   - `D:\apis-santa\app` (the bundle)
   - `D:\apis-santa\data`
   - `D:\apis-santa\backups`
2. Install Python 3.12, then run:
   - `py -3.12 -m venv D:\apis-santa\venv`
   - `D:\apis-santa\venv\Scripts\pip install -r D:\apis-santa\app\backend\requirements.txt`
3. Copy `deploy\santa.env.example` to `D:\apis-santa\santa.env` and fill it in. Use `DATABASE_URL=sqlite:///D:/apis-santa/data/santa.db`. Allow only the service account and administrators to read the file.
4. In Task Scheduler, create a task **APIS Secret Santa**:
   - Run it as the service account, whether the user is logged on or not.
   - Trigger: **At startup**.
   - Action: `powershell.exe -NoProfile -ExecutionPolicy Bypass -File D:\apis-santa\app\deploy\windows\run-santa.ps1`
   - Settings: restart every 1 minute on failure; do not stop the task if it runs longer than any limit.
5. Create a task **APIS Secret Santa backup**: daily at 21:00, running `deploy\windows\backup-santa.ps1` the same way.
   For the alert every 2 minutes, set `ALERT_EMAILS` in `santa.env`, then in an administrator PowerShell run once:
   `powershell -NoProfile -ExecutionPolicy Bypass -File D:\apis-santa\app\deploy\windows\install-alert-task.ps1 -User <service account>`.
   It registers the task **APIS Secret Santa alert**, which repeats every 2 minutes with nobody logged on. It asks for the service account's password and hands it to Task Scheduler.
6. In front of the app, install nginx for Windows and use `deploy\linux\nginx.conf` with Windows certificate paths. Alternatively, use IIS with URL Rewrite and Application Request Routing, proxying to `http://127.0.0.1:8000`. Either way, only the proxy should be reachable from the network; port 8000 stays local.

## 5. First start checklist

- [ ] `https://santa.apisindia.local/api/health` returns `{"status":"ok"}`.
- [ ] Sign in at `/admin` with the bootstrap admin, change the password, then remove `BOOTSTRAP_ADMIN_PASSWORD` from `santa.env`.
- [ ] Create the second HR admin (needed to approve the draw).
- [ ] With `EMAIL_REDIRECT_TO` set to your own address, send a test email from the Email page.
- [ ] Import the employee master (Employees page; preview, then import).
- [ ] Run one backup by hand and confirm the file appears.
- [ ] Run the alert by hand with the app stopped three times: the "not responding" email arrives. Start the app, run it again: "back up" arrives.
- [ ] Clear `EMAIL_REDIRECT_TO` and restart before opening registration.

## 6. Running the event safely

- Before and after the draw, take a labelled backup:

  ```text
  python scripts/backup_db.py --dest <backups> --label before-draw
  ```

  Labelled backups are never deleted by the rotation.
- Run exactly **one** app process. Do not add Gunicorn workers. A second process would send every email twice and fight over the database.
- Keep the database on local disk, never on a network share.

## 7. Restore

1. Stop the app (`systemctl stop apis-santa`, or end the scheduled task).
2. Copy the chosen backup over `santa.db`. Delete `santa.db-wal` and `santa.db-shm` if present.
3. Start the app. Migrations run automatically.

## 8. Upgrade and rollback

- **Upgrade:**
  1. Take a labelled backup.
  2. Stop the app.
  3. Replace `backend/` and `frontend/dist/` with the new bundle.
  4. Run `pip install -r requirements.txt`.
  5. Start the app. Migrations apply on start.
- **Rollback:**
  1. Stop the app.
  2. Put back the previous bundle.
  3. Restore the labelled backup taken before the upgrade.
  4. Start the app.
