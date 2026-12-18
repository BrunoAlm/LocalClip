# Moves LocalClip's files (VODs, clips, projects, caches) to another folder. Started by the backend
# (Settings > Storage) through WMI, so it outlives "Close LocalClip.ps1" stopping the backend.
# Same drive: a rename. Another drive: robocopy copies everything, and only then is the old folder removed;
# if the copy fails nothing changes. Writes what it did to .localclip\move.log, then starts LocalClip again.
param([Parameter(Mandatory)][string]$From, [Parameter(Mandatory)][string]$To)
$ErrorActionPreference = "Continue"
Set-Location $PSScriptRoot
$state = Join-Path $PSScriptRoot ".localclip"
$log = Join-Path $state "move.log"
function Write-Log($text) { Add-Content $log "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $text" -Encoding utf8 }
function Write-Progress($phase, $percent = $null, $failed = $false) {
    @{ phase = $phase; progress = $percent; failed = $failed } | ConvertTo-Json -Compress |
        Set-Content (Join-Path $state "move-progress.json") -Encoding utf8
}

Write-Progress "stopping"
Write-Log "Moving $From to $To"
Start-Sleep -Seconds 2   # lets the backend answer the request that started this
& (Join-Path $PSScriptRoot "Close LocalClip.ps1")
Write-Log "LocalClip stopped"
Write-Progress "copying"

$moved = $false
try {
    $sameDrive = ([IO.Path]::GetPathRoot($From)) -eq ([IO.Path]::GetPathRoot($To))
    if ($sameDrive) {
        # Move-Item wants the new name free: an empty folder the user made for it goes first.
        if ((Test-Path $To) -and -not (Get-ChildItem $To -Force | Select-Object -First 1)) { Remove-Item $To -Force }
        $parent = Split-Path $To -Parent
        if ($parent) { New-Item -ItemType Directory -Force $parent | Out-Null }
        Move-Item -LiteralPath $From -Destination $To -ErrorAction Stop
        $moved = $true
    } else {
        robocopy $From $To /E /COPY:DAT /DCOPY:T /R:2 /W:2 /ETA /TEE /LOG+:$log |
            ForEach-Object {
                if ($_ -match '(\d{1,3})%') { Write-Progress "copying" ([Math]::Min(99, [int]$Matches[1])) }
            }
        if ($LASTEXITCODE -lt 8) {
            $moved = $true
            Remove-Item -LiteralPath $From -Recurse -Force -ErrorAction SilentlyContinue
            if (Test-Path $From) { Write-Log "Copied, but some old files could not be removed: delete $From by hand" }
        } else {
            Write-Log "Copy failed (robocopy $LASTEXITCODE): staying in $From"
            Remove-Item -LiteralPath $To -Recurse -Force -ErrorAction SilentlyContinue   # only the partial copy
        }
    }
} catch {
    Write-Log "Move failed: $_"
}

if ($moved) {
    Write-Progress "restarting" 100
    Set-Content (Join-Path $state "data-dir.txt") $To -Encoding utf8 -NoNewline
    Set-Content (Join-Path $state "data-moved-from.txt") $From -Encoding utf8 -NoNewline
    Write-Log "Moved: LocalClip now keeps its files in $To"
}
else { Write-Progress "failed" $null $true }
Remove-Item (Join-Path $state "moving") -ErrorAction SilentlyContinue

# A powershell.exe of its own, as the desktop app starts it. Called in here with *>>, PowerShell turned the normal
# progress uv and pnpm print on stderr ("Resolved 199 packages") into errors: the launcher's "Stop" threw, it deleted
# .venv, and the throw ended this script too, so LocalClip never started again and the app waited forever.
& powershell.exe -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "LocalClip.ps1") -NoBrowser 2>&1 |
    ForEach-Object { "$_" } | Out-File (Join-Path $state "logs\launcher.log") -Append -Encoding utf8
Write-Log "LocalClip started (launcher exit $LASTEXITCODE)"
Remove-Item (Join-Path $state "move-progress.json") -ErrorAction SilentlyContinue
