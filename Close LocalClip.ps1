# Stops everything LocalClip.ps1 started: web app, backend, worker, Redis and Postgres.
# -WhenClosed <pid>: the desktop app starts this hidden with its own pid, so that ending LocalClip.exe in Task Manager
# (which skips the app's own shutdown) still stops everything, instead of leaving the ports listening.
param([int]$WhenClosed)
$ErrorActionPreference = "SilentlyContinue"
$state = Join-Path $PSScriptRoot ".localclip"
if ($WhenClosed) {
    Wait-Process -Id $WhenClosed
    # Its launcher, if still starting up, would carry on starting things after this. Only that app's own: LocalClip
    # opened again meanwhile has a launcher of its own that must keep going.
    Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe' AND ParentProcessId = $WhenClosed" |
        Where-Object { $_.CommandLine -like "*$PSScriptRoot\LocalClip.ps1*" } |
        ForEach-Object { taskkill /PID $_.ProcessId /T /F *> $null }
}
foreach ($id in Get-Content (Join-Path $state "pids")) { taskkill /PID $id /T /F *> $null }
Remove-Item (Join-Path $state "pids")
# Redis starts before uv sync and the build, so a start that failed there left it running with no pid saved.
Get-Process redis-server | Where-Object { $_.Path -like "$state\*" } | Stop-Process -Force
$pgCtl = Join-Path $state "tools\pgsql\bin\pg_ctl.exe"
if (Test-Path $pgCtl) { & $pgCtl -D (Join-Path $state "postgres") stop -m fast *> $null }
