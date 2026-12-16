# Registers the "APIS Secret Santa alert" task: runs alert-santa.ps1 every 2 minutes, from startup, for ever,
# whether anyone is logged on or not. Run once, in an administrator PowerShell, on the server:
#   powershell -NoProfile -ExecutionPolicy Bypass -File D:\apis-santa\app\deploy\windows\install-alert-task.ps1 -User 'DOMAIN\svc-santa'
# Running it again replaces the task. Remove with: Unregister-ScheduledTask -TaskName 'APIS Secret Santa alert'
param(
    [Parameter(Mandatory = $true)][string]$User,   # the same service account that runs the app
    [string]$Root = 'D:\apis-santa'
)
$ErrorActionPreference = 'Stop'
$script = Join-Path $Root 'app\deploy\windows\alert-santa.ps1'
if (-not (Test-Path $script)) { throw "Not found: $script" }

$action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$script`""
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 2)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 1) -DontStopIfGoingOnBatteries -AllowStartIfOnBatteries
$cred = Get-Credential -UserName $User -Message 'Password of the service account (stored by Task Scheduler, not by this script)'

Register-ScheduledTask -TaskName 'APIS Secret Santa alert' -Action $action -Trigger $trigger -Settings $settings `
    -User $cred.UserName -Password $cred.GetNetworkCredential().Password -RunLevel Limited -Force | Out-Null
Write-Host 'Registered: APIS Secret Santa alert, every 2 minutes. Check it in Task Scheduler > Last Run Result.'
