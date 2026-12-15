"""LocalClip updates itself from the fork: which version this PC runs, whether the fork has a newer one, and
handing over to "Update LocalClip.ps1", which stops everything, applies it and starts LocalClip again."""

import logging
import os
import subprocess
import time
from pathlib import Path
from typing import Callable, Optional

logger = logging.getLogger(__name__)

REPO_URL = os.getenv("LOCALCLIP_UPDATE_REPO", "https://github.com/BrunoAlm/LocalClip.git")
ROOT = Path(__file__).resolve().parents[2]  # the LocalClip checkout
STATE_DIR = ROOT / ".localclip"
CHECK_EVERY = 600  # seconds between fetches from the fork
LOCK_MINUTES = 20  # an update that hasn't finished by then has failed; another may start
QUEUES = ("localclip_tasks", "localclip_fast")

Git = Callable[..., Optional[str]]


def git(*args: str) -> Optional[str]:
    """Output of a git command in the checkout; None when it fails (no git, no network, not a checkout)."""
    try:
        done = subprocess.run(["git", "-C", str(ROOT), *args], capture_output=True, text=True, timeout=60)
    except (OSError, subprocess.SubprocessError):
        return None
    return done.stdout.strip() if done.returncode == 0 else None


def _version(run: Git, ref: str) -> Optional[dict]:
    out = run("log", "-1", "--format=%H %h %cs", ref)
    parts = (out or "").split()
    return {"sha": parts[0], "short": parts[1], "date": parts[2]} if len(parts) == 3 else None


def current_version(run: Git = git) -> Optional[dict]:
    return _version(run, "HEAD")


_cache: dict = {"at": 0.0, "result": None}


def check(run: Git = git, refresh: bool = False) -> dict:
    """This PC's version and what the fork's main has beyond it. Fetches at most every CHECK_EVERY seconds."""
    if not refresh and _cache["result"] and time.monotonic() - _cache["at"] < CHECK_EVERY:
        return _cache["result"]
    current = current_version(run)
    result = {"current": current, "latest": None, "behind": 0, "changes": [], "supported": bool(current), "error": None}
    if current:
        if run("fetch", "--quiet", REPO_URL, "main") is None:
            result["error"] = "Could not reach the update server"
        else:
            behind = run("rev-list", "--count", "HEAD..FETCH_HEAD")
            result["behind"] = int(behind) if behind and behind.isdigit() else 0
            result["latest"] = _version(run, "FETCH_HEAD")
            titles = run("log", "--format=%s", "-n", "10", "HEAD..FETCH_HEAD") or ""
            result["changes"] = [line for line in titles.splitlines() if line.strip()]
    _cache.update(at=time.monotonic(), result=result)
    return result


def is_updating(state_dir: Path = STATE_DIR) -> bool:
    lock = Path(state_dir) / "updating"
    try:
        return time.time() - lock.stat().st_mtime < LOCK_MINUTES * 60
    except OSError:
        return False


def _spawn_detached(command: str) -> None:
    """Starts the command through WMI: its parent is then WMI, not this backend, so the updater survives
    "Close LocalClip.ps1" killing the backend's process tree."""
    subprocess.run(
        ["powershell.exe", "-NoProfile", "-Command",
         "Invoke-CimMethod -ClassName Win32_Process -MethodName Create "
         "-Arguments @{CommandLine=$env:LOCALCLIP_UPDATE_COMMAND} | Out-Null"],
        env={**os.environ, "LOCALCLIP_UPDATE_COMMAND": command},
        check=True, timeout=60, capture_output=True,
    )


def start_update(root: Path = ROOT, state_dir: Path = STATE_DIR, target: str = "",
                 spawn: Callable[[str], None] = _spawn_detached) -> None:
    state_dir = Path(state_dir)
    state_dir.mkdir(parents=True, exist_ok=True)
    (state_dir / "updating").write_text(target, encoding="utf-8")
    script = Path(root) / "Update LocalClip.ps1"
    command = (f'powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "{script}" '
               f'-Repo "{REPO_URL}" -Target "{target}"')
    logger.info("Starting the LocalClip update to %s", target)
    try:
        spawn(command)
    except Exception:
        (state_dir / "updating").unlink(missing_ok=True)
        raise


async def jobs_running(pool) -> int:
    """Jobs waiting in the worker's queues plus those it is running now."""
    queued = 0
    for name in QUEUES:
        queued += await pool.zcard(name)
    return queued + len(await pool.keys("arq:in-progress:*"))
