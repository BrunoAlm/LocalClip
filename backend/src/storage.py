"""Where LocalClip keeps its files (VODs, clips, projects, caches): the TEMP_DIR the launcher sets.

Moving it is done by "Move LocalClip data.ps1" with LocalClip stopped: it moves the folder, writes the new one to
.localclip/data-dir.txt (the launcher reads it) and the old one to .localclip/data-moved-from.txt, so the backend's
next start rewrites the file paths the database keeps (apply_moved_paths)."""

import logging
import os
import shutil
import subprocess
import time
from pathlib import Path
from typing import Callable, Optional

from sqlalchemy import text

from .updater import ROOT, STATE_DIR

logger = logging.getLogger(__name__)

LOCK_HOURS = 6  # copying a big folder to a slow drive takes a while; a move still locked after this has failed
GB = 2**30


def folder_size(path: Path) -> int:
    total = 0
    for folder, _dirs, files in os.walk(path):
        for name in files:
            try:
                total += os.path.getsize(os.path.join(folder, name))
            except OSError:
                pass
    return total


def same_drive(a: Path, b: Path) -> bool:
    return Path(os.path.abspath(a)).drive.lower() == Path(os.path.abspath(b)).drive.lower()


def _inside(child: Path, parent: Path) -> bool:
    try:
        child.relative_to(parent)
        return True
    except ValueError:
        return False


def target_problem(target: str, current: Path, size: int, free: Callable = shutil.disk_usage) -> Optional[str]:
    """Why the data folder can't move to target, or None when it can."""
    raw = (target or "").strip()
    if not raw or not Path(raw).is_absolute():
        return "Use a full path, like D:\\LocalClip"
    new = Path(os.path.abspath(raw))
    current = Path(os.path.abspath(current))
    if os.path.normcase(new) == os.path.normcase(current):
        return "That is already where LocalClip keeps its files"
    norm_new, norm_cur = Path(os.path.normcase(new)), Path(os.path.normcase(current))
    if _inside(norm_new, norm_cur) or _inside(norm_cur, norm_new):
        return "Pick a folder outside the current one"
    if new.exists() and (not new.is_dir() or any(new.iterdir())):
        return "Pick an empty or new folder"
    if not Path(new.anchor).exists():
        return "That drive or folder does not exist"
    if not same_drive(new, current):
        existing = new
        while not existing.exists():
            existing = existing.parent
        available = free(existing).free
        if available < size:
            return f"Not enough free space there: {size / GB:.1f} GB needed, {available / GB:.1f} GB free"
    return None


def is_moving(state_dir: Path = STATE_DIR) -> bool:
    lock = Path(state_dir) / "moving"
    try:
        return time.time() - lock.stat().st_mtime < LOCK_HOURS * 3600
    except OSError:
        return False


def move_status(state_dir: Path = STATE_DIR) -> dict:
    """Progress written by the detached mover; missing state means the move is no longer active."""
    state_dir = Path(state_dir)
    lock = state_dir / "moving"
    try:
        target = lock.read_text(encoding="utf-8-sig").strip()
        if time.time() - lock.stat().st_mtime >= LOCK_HOURS * 3600:
            return {"moving": False, "failed": True, "phase": "stale", "progress": None, "target": target}
        status = state_dir / "move-progress.json"
        if status.exists():
            import json
            data = json.loads(status.read_text(encoding="utf-8"))
            return {"moving": True, **data, "target": target}
        return {"moving": True, "phase": "starting", "progress": None, "target": target}
    except (OSError, ValueError):
        return {"moving": False, "failed": False, "phase": "idle", "progress": None, "target": None}


def _spawn_detached(command: str) -> None:
    """Through WMI, so the mover outlives "Close LocalClip.ps1" stopping this backend (see updater)."""
    subprocess.run(
        ["powershell.exe", "-NoProfile", "-Command",
         "Invoke-CimMethod -ClassName Win32_Process -MethodName Create "
         "-Arguments @{CommandLine=$env:LOCALCLIP_MOVE_COMMAND} | Out-Null"],
        env={**os.environ, "LOCALCLIP_MOVE_COMMAND": command},
        check=True, timeout=60, capture_output=True,
    )


def start_move(current: Path, target: str, root: Path = ROOT, state_dir: Path = STATE_DIR,
               spawn: Callable[[str], None] = _spawn_detached) -> None:
    state_dir = Path(state_dir)
    state_dir.mkdir(parents=True, exist_ok=True)
    target = os.path.abspath(target.strip())
    (state_dir / "moving").write_text(target, encoding="utf-8")
    script = Path(root) / "Move LocalClip data.ps1"
    command = (f'powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "{script}" '
               f'-From "{os.path.abspath(current)}" -To "{target}"')
    logger.info("Moving LocalClip's files from %s to %s", current, target)
    try:
        spawn(command)
    except Exception:
        (state_dir / "moving").unlink(missing_ok=True)
        raise


async def apply_moved_paths(db, new_dir: str, state_dir: Path = STATE_DIR) -> bool:
    """After a move: the file paths the database keeps point into the new folder. Runs once per move."""
    marker = Path(state_dir) / "data-moved-from.txt"
    try:
        old = marker.read_text(encoding="utf-8-sig").strip()  # Windows PowerShell writes a BOM
    except OSError:
        return False
    new = os.path.abspath(new_dir)
    params = {"old": old, "new": new, "prefix": old + "%", "start": len(old) + 1}
    for table, column in (("generated_clips", "file_path"), ("processing_cache", "video_path")):
        await db.execute(
            text(f"UPDATE {table} SET {column} = :new || substr({column}, :start) WHERE {column} LIKE :prefix"),
            params,
        )
    await db.commit()
    marker.unlink(missing_ok=True)
    logger.info("File paths in the database moved from %s to %s", old, new)
    return True


def choose_folder() -> Optional[str]:
    """Opens Windows' own folder picker on this PC; the folder picked, or None when cancelled.

    The backend is a hidden background process, so Windows won't bring its windows to the front: the picker opened
    behind LocalClip's window and the request waited on it. Its owner is now a shown (but invisible) topmost form,
    and a window owned by a topmost one stays on top of every other window too."""
    script = (
        "Add-Type -AssemblyName System.Windows.Forms;"
        "Add-Type -Name Fg -Namespace LocalClip -MemberDefinition "
        "'[DllImport(\"user32.dll\")] public static extern bool SetForegroundWindow(IntPtr h);';"
        "$owner = New-Object System.Windows.Forms.Form -Property @{TopMost=$true; ShowInTaskbar=$false; Opacity=0;"
        " FormBorderStyle='None'; StartPosition='CenterScreen'; Width=1; Height=1};"
        "$owner.Show(); [void][LocalClip.Fg]::SetForegroundWindow($owner.Handle); $owner.Activate();"
        "$dialog = New-Object System.Windows.Forms.FolderBrowserDialog;"
        "$dialog.Description = 'Where should LocalClip keep VODs, clips and projects?';"
        "$dialog.ShowNewFolderButton = $true;"
        "$answer = $dialog.ShowDialog($owner); $owner.Close();"
        "if ($answer -eq 'OK') { $dialog.SelectedPath }"
    )
    try:
        done = subprocess.run(["powershell.exe", "-NoProfile", "-STA", "-Command", script],
                              capture_output=True, text=True, timeout=600)
    except (OSError, subprocess.SubprocessError):
        return None
    picked = done.stdout.strip()
    return picked or None
