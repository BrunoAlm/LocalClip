# Updates LocalClip by itself. Started by the backend (POST /admin/update) through WMI, so it outlives
# "Close LocalClip.ps1" stopping the backend: stops everything, applies the fork's newer version and starts
# LocalClip again (the launcher syncs the packages and rebuilds). Writes what it did to .localclip\update.log.
param([string]$Repo = "https://github.com/BrunoAlm/LocalClip.git", [string]$Target = "")
$ErrorActionPreference = "Continue"
Set-Location $PSScriptRoot
$state = Join-Path $PSScriptRoot ".localclip"
$log = Join-Path $state "update.log"
$lock = Join-Path $state "updating"
function Write-Log($text) { Add-Content $log "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $text" -Encoding utf8 }

Write-Log "Updating to $Target from $Repo"
Start-Sleep -Seconds 2   # lets the backend answer the request that started this
& (Join-Path $PSScriptRoot "Close LocalClip.ps1")
Write-Log "LocalClip stopped"

git remote set-url origin $Repo 2>&1 | ForEach-Object { Write-Log $_ }
git fetch --quiet $Repo main 2>&1 | ForEach-Object { Write-Log $_ }
git merge --ff-only --quiet FETCH_HEAD 2>&1 | ForEach-Object { Write-Log $_ }
if ($LASTEXITCODE -ne 0) {
    # Not a straight line from this version: move to the fork's, keeping any local change (or stopping if one conflicts).
    git reset --keep FETCH_HEAD 2>&1 | ForEach-Object { Write-Log $_ }
}
Write-Log "Now at $(git log -1 --format='%h %cs')"
Remove-Item $lock -ErrorAction SilentlyContinue

# The launcher's output goes to launcher.log as when the desktop app starts it.
& (Join-Path $PSScriptRoot "LocalClip.ps1") -NoBrowser *>> (Join-Path $state "logs\launcher.log")
Write-Log "LocalClip started (launcher exit $LASTEXITCODE)"
