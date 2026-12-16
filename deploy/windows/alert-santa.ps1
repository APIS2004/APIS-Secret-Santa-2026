# Health and failed-email alert for Windows, run every 2 minutes by the task that install-alert-task.ps1 registers.
# Put the addresses to alert in santa.env as ALERT_EMAILS=first@apisindia.com,second@apisindia.com
$ErrorActionPreference = 'Stop'
$root = 'D:\apis-santa'
Get-Content (Join-Path $root 'santa.env') | Where-Object { $_ -match '^\s*[A-Z_]+=' } | ForEach-Object {
    $k, $v = $_ -split '=', 2
    [Environment]::SetEnvironmentVariable($k.Trim(), $v.Trim(), 'Process')
}
Set-Location (Join-Path $root 'app\backend')
& (Join-Path $root 'venv\Scripts\python.exe') scripts\health_alert.py --url http://127.0.0.1:8000 --to $env:ALERT_EMAILS --state (Join-Path $root 'data\health_alert_state.json')
if ($LASTEXITCODE -ne 0) { throw 'Health alert check failed to run.' }
