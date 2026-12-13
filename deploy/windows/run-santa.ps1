# Starts APIS Secret Santa on a Windows server. Register it with Task Scheduler (see docs/DEPLOY-INTERNAL.md):
# trigger "At startup", run whether the user is logged on or not, restart on failure.
# One process on purpose: SQLite has one writer and the background worker must run exactly once.

$ErrorActionPreference = 'Stop'
$root = 'D:\apis-santa'
$envFile = Join-Path $root 'santa.env'

# Load KEY=VALUE lines from santa.env into this process only.
Get-Content $envFile | Where-Object { $_ -match '^\s*[A-Z_]+=' } | ForEach-Object {
    $k, $v = $_ -split '=', 2
    [Environment]::SetEnvironmentVariable($k.Trim(), $v.Trim(), 'Process')
}
$env:FRONTEND_DIST = Join-Path $root 'app\frontend\dist'

Set-Location (Join-Path $root 'app\backend')
$py = Join-Path $root 'venv\Scripts\python.exe'
& $py -m alembic upgrade head
if ($LASTEXITCODE -ne 0) { throw 'Database migration failed; the app was not started.' }
& $py -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1 --proxy-headers
