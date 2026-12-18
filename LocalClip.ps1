# LocalClip launcher for Windows. Runs natively (no Docker/WSL): installs what's missing once, then
# starts Postgres, Redis, the backend, the worker and the web app as hidden processes and opens the app.
# Close LocalClip.cmd stops all of them. -NoBrowser is for the desktop app, which shows the app in its own window.
param([switch]$NoBrowser, [switch]$Updated)   # -Updated: this run is the new script after a pull
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
$root = $PSScriptRoot
$state = Join-Path $root ".localclip"        # tools, database, videos, logs (gitignored)
$tools = Join-Path $state "tools"
$logs = Join-Path $state "logs"
$pidFile = Join-Path $state "pids"
$url = "http://localhost:3107"
$pgPort = 5433; $redisPort = 6380             # off the defaults so old Docker installs can't clash
$pgZip = "https://get.enterprisedb.com/postgresql/postgresql-16.4-1-windows-x64-binaries.zip"
New-Item -ItemType Directory -Force $tools, $logs | Out-Null

function Test-Up { try { Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 3 *> $null; $true } catch { $false } }
# winget puts portable tools (uv, ffmpeg) in WinGet\Links as symlinks. When the package folder they point to is gone,
# Get-Command still finds the link, but running it fails with "No application is associated with the specified file".
function Test-Usable($cmd) {
    if ($cmd.CommandType -notin "Application", "ExternalScript") { return $true }
    $item = Get-Item -LiteralPath $cmd.Source -Force -ErrorAction SilentlyContinue
    if (-not $item) { return $false }
    if ($item.LinkType -notin "SymbolicLink", "HardLink", "Junction") { return $true }
    $target = @($item.Target)[0]
    if (-not $target) { return $item.LinkType -eq "HardLink" }
    if (-not [IO.Path]::IsPathRooted($target)) { $target = Join-Path $item.DirectoryName $target }
    Test-Path -LiteralPath $target
}
function Test-Cmd($name) { [bool](Get-Command $name -All -ErrorAction SilentlyContinue | Where-Object { Test-Usable $_ } | Select-Object -First 1) }
# The first .exe/.cmd on PATH that can really run (not npm.ps1-style shims, not a broken winget link).
function Get-Exe($name) {
    $cmd = Get-Command $name -All -CommandType Application -ErrorAction SilentlyContinue | Where-Object { Test-Usable $_ } | Select-Object -First 1
    if (-not $cmd) { throw "Can't find a working $name. Reinstall it, or delete its broken link in $env:LOCALAPPDATA\Microsoft\WinGet\Links." }
    $cmd.Source
}
function Update-Path { $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [Environment]::GetEnvironmentVariable("Path", "User") }
function New-Secret { $b = New-Object byte[] 32; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); -join ($b | ForEach-Object { $_.ToString("x2") }) }
# Passes the array unsplatted: splatting mangles --flags. The exit code says whether it failed: with this script's
# output redirected, "Stop" would throw on the first line uv or pnpm writes to stderr, which is just progress.
function Invoke-Native { $ErrorActionPreference = "Continue"; $exe, $rest = $args; $exe = Get-Exe $exe; & $exe $rest; if ($LASTEXITCODE -ne 0) { throw "Failed: $($args -join ' ')" } }
function Get-Zip($from, $to) {
    $zip = Join-Path $env:TEMP "localclip-download.zip"
    Write-Host "Downloading $from ..."
    $ProgressPreference = "SilentlyContinue"
    Invoke-WebRequest $from -OutFile $zip -UseBasicParsing
    New-Item -ItemType Directory -Force $to | Out-Null
    tar -xf $zip -C $to
    Remove-Item $zip
}

if (Test-Up) { if (-not $NoBrowser) { Start-Process $url }; exit }
& (Join-Path $root "Close LocalClip.ps1")   # clear out anything left half-running

# Keep the last 5 runs' logs in logs\old\<time> so "Report a problem" can show what went wrong before this start.
try {
    $oldLogs = Join-Path $logs "old"
    # Not launcher.log: the desktop app is writing this run's into it right now. Not postgres.log: Postgres appends to it.
    $last = Get-ChildItem $logs -Filter *.log | Where-Object { $_.Name -notin "launcher.log", "postgres.log" }
    if ($last | Where-Object Length -gt 0) {
        $run = New-Item -ItemType Directory -Force (Join-Path $oldLogs (Get-Date -Format "yyyyMMdd-HHmmss"))
        $last | Move-Item -Destination $run -Force -ErrorAction SilentlyContinue   # a log still held open stays where it is
    }
    Get-ChildItem $oldLogs -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending | Select-Object -Skip 5 | Remove-Item -Recurse -Force
} catch { Write-Host "Could not keep the old logs: $_" }

# Pick up the latest LocalClip changes (harmless if offline or not a git checkout).
if (-not $Updated) {
    $before = git rev-parse HEAD 2>$null
    try { git pull --ff-only --quiet 2>$null } catch {}
    # PowerShell already read this file: run the pulled version, or its fixes only apply from the next start.
    if ($before -and (git rev-parse HEAD 2>$null) -ne $before) {
        & $PSCommandPath -NoBrowser:$NoBrowser -Updated
        exit $LASTEXITCODE
    }
}

# --- One-time installs -------------------------------------------------------------------------
foreach ($pkg in @(@("uv", "astral-sh.uv"), @("node", "OpenJS.NodeJS.LTS"), @("ffmpeg", "Gyan.FFmpeg"))) {
    if (-not (Test-Cmd $pkg[0])) {
        if (Get-Command $pkg[0] -ErrorAction SilentlyContinue) {
            # winget still lists it as installed and would skip the install, so take it out first.
            Write-Host "$($pkg[0]) is installed but can't run (broken link). Reinstalling..."
            winget uninstall --id $pkg[1] -e --silent --accept-source-agreements
            Get-Item "$env:LOCALAPPDATA\Microsoft\WinGet\Links\$($pkg[0]).exe" -Force -ErrorAction SilentlyContinue |
                Where-Object LinkType | Remove-Item -Force -ErrorAction SilentlyContinue
        }
        Write-Host "Installing $($pkg[0])..."
        winget install --id $pkg[1] -e --silent --accept-package-agreements --accept-source-agreements
        Update-Path
        if (-not (Test-Cmd uv) -and $pkg[0] -eq "uv") {
            Write-Host "winget couldn't install uv; using its own installer..."
            Invoke-RestMethod https://astral.sh/uv/install.ps1 | Invoke-Expression
            Update-Path
        }
    }
}
if (-not (Test-Cmd pnpm)) { Invoke-Native npm install -g pnpm@10; Update-Path }
# The npm `claude.cmd` shim can't take multi-line arguments; the backend needs the native claude.exe.
# Only for people who already have Claude Code: local-model users never need it.
if ((Test-Cmd claude) -and -not (Test-Path "$HOME\.local\bin\claude.exe")) {
    Write-Host "Installing the native Claude Code build (uses your existing sign-in)..."
    Invoke-RestMethod https://claude.ai/install.ps1 | Invoke-Expression
}

$pgBin = Join-Path $tools "pgsql\bin"
if (-not (Test-Path "$pgBin\pg_ctl.exe")) { Get-Zip $pgZip $tools }
$redisServer = Get-ChildItem (Join-Path $tools "redis") -Recurse -Filter redis-server.exe -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $redisServer) {
    $release = Invoke-RestMethod https://api.github.com/repos/redis-windows/redis-windows/releases/latest
    $asset = $release.assets | Where-Object { $_.name -like "*Windows-x64-msys2.zip" } | Select-Object -First 1
    Get-Zip $asset.browser_download_url (Join-Path $tools "redis")
    $redisServer = Get-ChildItem (Join-Path $tools "redis") -Recurse -Filter redis-server.exe | Select-Object -First 1
}

# --- Settings ----------------------------------------------------------------------------------
if (-not (Test-Path .env)) {
    Write-Host "First run: creating .env"
    $cfg = Get-Content .env.example -Raw
    foreach ($key in "BETTER_AUTH_SECRET", "BACKEND_AUTH_SECRET", "APP_SETTINGS_ENCRYPTION_KEY", "LOCALCLIP_PASSWORD") {
        $cfg = $cfg -replace "(?m)^$key=.*$", "$key=$(New-Secret)"
    }
    Set-Content .env $cfg -NoNewline -Encoding ascii
}
if (-not (Select-String -Path .env -Pattern '^LOCALCLIP_PASSWORD=.+' -Quiet)) {
    Add-Content .env "`nLOCALCLIP_PASSWORD=$(New-Secret)" -Encoding ascii
}
foreach ($line in Get-Content .env) {
    if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$') {
        Set-Item "env:$($Matches[1])" ($Matches[2].Trim().Trim('"'))
    }
}
$dbUrl = "supoclip:supoclip_password@127.0.0.1:$pgPort/supoclip"
$env:REDIS_HOST = "127.0.0.1"; $env:REDIS_PORT = "$redisPort"; $env:REDIS_PASSWORD = ""
# Settings > Storage can move VODs, clips and projects elsewhere; "Move LocalClip data.ps1" writes where to.
$dataDirFile = Join-Path $state "data-dir.txt"
$env:TEMP_DIR = if (Test-Path $dataDirFile) { (Get-Content $dataDirFile -Raw).Trim() } else { Join-Path $state "data" }
$env:LOCALCLIP_LOGS = $logs
$env:NEXT_PUBLIC_API_URL = "http://localhost:8000"
$env:NEXT_PUBLIC_APP_URL = $url; $env:BETTER_AUTH_URL = $url
$env:BACKEND_INTERNAL_URL = "http://127.0.0.1:8000"
$env:PYTHONUTF8 = "1"; $env:PYTHONUNBUFFERED = "1"
$env:NEXT_TELEMETRY_DISABLED = "1"; $env:LOCALCLIP_NATIVE = "1"
$env:npm_config_manage_package_manager_versions = "false"   # pnpm's self-switch to packageManager's version breaks on Windows
$env:PGPASSWORD = "supoclip_password"
# uv's own Python goes in tools, not %APPDATA%\uv: when OneDrive or a policy redirects Roaming, Windows won't
# follow uv's folder link there ("untrusted mount point", os error 448).
$env:UV_PYTHON_INSTALL_DIR = Join-Path $tools "python"
New-Item -ItemType Directory -Force $env:TEMP_DIR | Out-Null

# --- Database and queue ------------------------------------------------------------------------
$pgData = Join-Path $state "postgres"
if (-not (Test-Path "$pgData\PG_VERSION")) {
    Write-Host "Creating the database..."
    $pw = Join-Path $state "pw.tmp"; Set-Content $pw "supoclip_password" -Encoding ascii
    Invoke-Native "$pgBin\initdb.exe" -D $pgData -U supoclip --pwfile=$pw -A scram-sha-256 -E UTF8 --locale=C
    Remove-Item $pw
    $fresh = $true
}
# Through a hidden window: Postgres keeps pg_ctl's console, and closing a visible one would stop it.
$pg = Start-Process "$pgBin\pg_ctl.exe" -WindowStyle Hidden -PassThru `
    -ArgumentList "-D `"$pgData`" -l `"$logs\postgres.log`" -o `"-p $pgPort -c listen_addresses=127.0.0.1`" -w start"
$null = $pg.Handle   # without this, ExitCode reads as empty
$pg.WaitForExit()
if ($pg.ExitCode -ne 0) { throw "Postgres didn't start; see $logs\postgres.log" }
if ($fresh) {
    Invoke-Native "$pgBin\createdb.exe" -h 127.0.0.1 -p $pgPort -U supoclip supoclip
    Invoke-Native "$pgBin\psql.exe" -h 127.0.0.1 -p $pgPort -U supoclip -d supoclip -q -v ON_ERROR_STOP=1 -f init.sql
}
$started = @()
$started += Start-Process $redisServer.FullName -ArgumentList "--port $redisPort --bind 127.0.0.1 --save `"`" --appendonly no" `
    -WindowStyle Hidden -PassThru -RedirectStandardOutput "$logs\redis.log" -RedirectStandardError "$logs\redis.err.log"

# Every start, so the backend always matches the lock; a no-op when nothing changed.
Push-Location backend
try { Invoke-Native uv sync } catch {
    # Usually a .venv on a Python that Windows now blocks (os error 448): rebuild it on uv's Python in tools.
    Write-Host "$_. Rebuilding the Python environment..."
    Remove-Item .venv -Recurse -Force -ErrorAction SilentlyContinue
    Invoke-Native uv sync --python-preference only-managed
}
Pop-Location

# --- Build (only when the code changed) --------------------------------------------------------
$head = git rev-parse HEAD
$builtFile = Join-Path $state "built"
if (-not (Test-Path $builtFile) -or (Get-Content $builtFile) -ne $head) {
    Write-Host "Installing and building LocalClip (first start takes a while)..."
    Push-Location frontend
    try {
        $env:DATABASE_URL = "postgresql://$dbUrl"
        # A pnpm install cut off (LocalClip closed mid-build) can leave packages empty while pnpm still
        # reports "Already up to date"; next is the one the build needs, so check it and repair if gone.
        if (Test-Path "node_modules\next\dist\bin\next") { Invoke-Native pnpm install --frozen-lockfile }
        else { Invoke-Native pnpm install --force --frozen-lockfile }
        try {
            Invoke-Native pnpm run build
        } catch {
            Write-Host "The frontend build failed. Repairing dependencies and retrying..."
            Invoke-Native pnpm install --force --frozen-lockfile
            Invoke-Native pnpm run build
        }
    } finally {
        Pop-Location
    }
    Set-Content $builtFile $head
}

# --- Start the app -----------------------------------------------------------------------------
$env:DATABASE_URL = "postgresql+asyncpg://$dbUrl"
$backend = Join-Path $root "backend"
$uv = Get-Exe uv; $node = Get-Exe node
$started += Start-Process $uv -WorkingDirectory $backend -WindowStyle Hidden -PassThru `
    -ArgumentList "run --no-sync uvicorn src.main:app --host 127.0.0.1 --port 8000" `
    -RedirectStandardOutput "$logs\backend.log" -RedirectStandardError "$logs\backend.err.log"
$started += Start-Process $uv -WorkingDirectory $backend -WindowStyle Hidden -PassThru `
    -ArgumentList "run --no-sync arq src.workers.tasks.WorkerSettings" `
    -RedirectStandardOutput "$logs\worker.log" -RedirectStandardError "$logs\worker.err.log"
$env:DATABASE_URL = "postgresql://$dbUrl"; $env:NODE_ENV = "production"
$started += Start-Process $node -WorkingDirectory (Join-Path $root "frontend") -WindowStyle Hidden -PassThru `
    -ArgumentList "node_modules\next\dist\bin\next start -p 3107 -H 127.0.0.1" `
    -RedirectStandardOutput "$logs\web.log" -RedirectStandardError "$logs\web.err.log"
Set-Content $pidFile ($started | ForEach-Object { $_.Id })

Write-Host "Waiting for $url ..."
$deadline = (Get-Date).AddMinutes(3)
while (-not (Test-Up)) {
    if ((Get-Date) -gt $deadline) { throw "LocalClip didn't come up. Logs are in $logs" }
    Start-Sleep 2
}
if (-not $NoBrowser) { Start-Process $url }
