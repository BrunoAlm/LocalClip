"""Moving LocalClip's data folder (VODs, clips, projects, caches) somewhere else."""

import asyncio
import os
import time
from collections import namedtuple
from pathlib import Path

from src import problem_report, storage

Usage = namedtuple("Usage", "total used free")
GB = 2**30


def test_folder_size_counts_every_file(tmp_path):
    (tmp_path / "twitch").mkdir()
    (tmp_path / "twitch" / "1.mp4").write_bytes(b"x" * 1000)
    (tmp_path / "a.json").write_bytes(b"x" * 24)
    assert storage.folder_size(tmp_path) == 1024
    assert storage.folder_size(tmp_path / "missing") == 0


def test_a_good_target_passes(tmp_path):
    current = tmp_path / "old"
    current.mkdir()
    assert storage.target_problem(str(tmp_path / "new"), current, 10 * GB, free=lambda _p: Usage(0, 0, 500 * GB)) is None
    (tmp_path / "empty").mkdir()
    assert storage.target_problem(str(tmp_path / "empty"), current, 10 * GB, free=lambda _p: Usage(0, 0, 500 * GB)) is None


def test_bad_targets_say_why(tmp_path):
    current = tmp_path / "data"
    current.mkdir()
    full = tmp_path / "full"
    full.mkdir()
    (full / "someone-elses.txt").write_text("x")
    plenty = lambda _p: Usage(0, 0, 500 * GB)  # noqa: E731
    cases = {
        "relative\\folder": "Use a full path, like D:\\LocalClip",
        "": "Use a full path, like D:\\LocalClip",
        str(current): "That is already where LocalClip keeps its files",
        str(current / "inside"): "Pick a folder outside the current one",
        str(tmp_path): "Pick a folder outside the current one",
        str(full): "Pick an empty or new folder",
        str(tmp_path / "Q:nope" / "x") if os.name != "nt" else "Q:\\nope\\x": "That drive or folder does not exist",
    }
    for target, why in cases.items():
        assert storage.target_problem(target, current, 10 * GB, free=plenty) == why, target


def test_not_enough_space_on_another_drive(tmp_path, monkeypatch):
    current = tmp_path / "data"
    current.mkdir()
    monkeypatch.setattr(storage, "same_drive", lambda _a, _b: False)
    problem = storage.target_problem(str(tmp_path / "new"), current, 10 * GB, free=lambda _p: Usage(0, 0, 5 * GB))
    assert problem == "Not enough free space there: 10.0 GB needed, 5.0 GB free"
    monkeypatch.setattr(storage, "same_drive", lambda _a, _b: True)  # a rename on the same drive needs no space
    assert storage.target_problem(str(tmp_path / "new"), current, 10 * GB, free=lambda _p: Usage(0, 0, 5 * GB)) is None


def test_move_lock_expires(tmp_path):
    assert not storage.is_moving(tmp_path)
    (tmp_path / "moving").write_text("D:\\LocalClip")
    assert storage.is_moving(tmp_path)
    old = time.time() - 7 * 3600
    os.utime(tmp_path / "moving", (old, old))
    assert not storage.is_moving(tmp_path)


def test_start_move_locks_and_launches_the_detached_mover(tmp_path):
    launched = []
    storage.start_move(Path("C:/data"), "D:\\LocalClip", root=tmp_path / "repo", state_dir=tmp_path, spawn=launched.append)
    assert (tmp_path / "moving").read_text() == "D:\\LocalClip"
    (command,) = launched
    assert "Move LocalClip data.ps1" in command and "-WindowStyle Hidden" in command
    assert '-From "' in command and '-To "D:\\LocalClip"' in command


def test_paths_in_the_database_follow_the_move(tmp_path):
    (tmp_path / "data-moved-from.txt").write_text("C:\\Users\\B\\.localclip\\data\n")
    executed = []

    class Db:
        async def execute(self, statement, params):
            executed.append((str(statement), params))

        async def commit(self):
            executed.append(("commit", None))

    moved = asyncio.run(storage.apply_moved_paths(Db(), "D:\\LocalClip", state_dir=tmp_path))
    assert moved is True
    sql = " ".join(s for s, _ in executed)
    assert "generated_clips" in sql and "file_path" in sql and "processing_cache" in sql and "video_path" in sql
    params = [p for _, p in executed if p]
    assert all(p["old"] == "C:\\Users\\B\\.localclip\\data" and p["new"] == "D:\\LocalClip" for p in params)
    assert executed[-1] == ("commit", None)
    assert not (tmp_path / "data-moved-from.txt").exists()
    assert asyncio.run(storage.apply_moved_paths(Db(), "D:\\LocalClip", state_dir=tmp_path)) is False  # once only


def test_problem_report_reads_logs_from_the_launcher_folder(monkeypatch, tmp_path):
    monkeypatch.setenv("LOCALCLIP_LOGS", str(tmp_path / "state" / "logs"))
    assert problem_report.logs_dir() == tmp_path / "state" / "logs"


def test_marker_written_by_windows_powershell_with_a_bom(tmp_path):
    (tmp_path / "data-moved-from.txt").write_bytes("\ufeffC:\\old".encode("utf-8"))
    seen = []

    class Db:
        async def execute(self, _statement, params):
            seen.append(params["old"])

        async def commit(self):
            pass

    asyncio.run(storage.apply_moved_paths(Db(), "D:\\new", state_dir=tmp_path))
    assert seen and all(old == "C:\\old" for old in seen)
