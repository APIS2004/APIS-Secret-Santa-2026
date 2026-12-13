# Daily backup task for Windows (Task Scheduler, daily at 21:00). See docs/DEPLOY-INTERNAL.md.
$ErrorActionPreference = 'Stop'
$root = 'D:\apis-santa'
Get-Content (Join-Path $root 'santa.env') | Where-Object { $_ -match '^\s*[A-Z_]+=' } | ForEach-Object {
    $k, $v = $_ -split '=', 2
    [Environment]::SetEnvironmentVariable($k.Trim(), $v.Trim(), 'Process')
}
Set-Location (Join-Path $root 'app\backend')
& (Join-Path $root 'venv\Scripts\python.exe') scripts\backup_db.py --dest (Join-Path $root 'backups') --keep 30
if ($LASTEXITCODE -ne 0) { throw 'Backup failed.' }
