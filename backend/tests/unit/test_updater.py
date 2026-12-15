"""Updating LocalClip from the fork by itself: version, check, lock and the detached updater."""

import asyncio
import os
import time

from src import updater

HEAD = "3f57762aaaa 3f57762 2026-12-15"
NEW = "9abcdef0000 9abcdef 2026-12-16"


def fake_git(replies, calls=None):
    """A git runner answering by the first matching argument pattern; None means the command failed."""

    def run(*args):
        if calls is not None:
            calls.append(args)
        for key, reply in replies.items():
            if key in " ".join(args):
                return reply
        return ""

    return run


def test_current_version_reads_the_checked_out_commit():
    run = fake_git({"log -1 --format=%H %h %cs HEAD": HEAD})
    assert updater.current_version(run) == {"sha": "3f57762aaaa", "short": "3f57762", "date": "2026-12-15"}
    assert updater.current_version(fake_git({})) is None  # not a git checkout


def test_check_reports_what_the_fork_has_that_this_pc_does_not():
    calls = []
    run = fake_git({
        "log -1 --format=%H %h %cs HEAD": HEAD,
        "fetch": "ok",
        "rev-list --count HEAD..FETCH_HEAD": "2",
        "log -1 --format=%H %h %cs FETCH_HEAD": NEW,
        "log --format=%s -n 10 HEAD..FETCH_HEAD": "feat: speed\nfix: chat",
    }, calls)
    result = updater.check(run, refresh=True)
    assert result["supported"] is True and result["error"] is None
    assert result["current"]["short"] == "3f57762" and result["latest"]["short"] == "9abcdef"
    assert result["behind"] == 2 and result["changes"] == ["feat: speed", "fix: chat"]
    assert ("fetch", "--quiet", updater.REPO_URL, "main") in [c[:4] for c in calls]


def test_check_is_kept_for_a_while():
    calls = []
    run = fake_git({"log -1 --format=%H %h %cs HEAD": HEAD, "fetch": "ok", "rev-list": "0",
                    "FETCH_HEAD": HEAD}, calls)
    updater.check(run, refresh=True)
    fetches = sum(1 for c in calls if c[0] == "fetch")
    updater.check(run)
    assert sum(1 for c in calls if c[0] == "fetch") == fetches
    updater.check(run, refresh=True)
    assert sum(1 for c in calls if c[0] == "fetch") == fetches + 1


def test_check_without_network_still_shows_the_version():
    run = fake_git({"log -1 --format=%H %h %cs HEAD": HEAD, "fetch": None})
    result = updater.check(run, refresh=True)
    assert result["current"]["short"] == "3f57762"
    assert result["behind"] == 0 and result["latest"] is None
    assert result["error"] == "Could not reach the update server"


def test_check_outside_a_git_checkout_only_says_so():
    result = updater.check(fake_git({}), refresh=True)
    assert result["supported"] is False and result["behind"] == 0 and result["current"] is None


def test_lock_expires(tmp_path):
    assert not updater.is_updating(tmp_path)
    lock = tmp_path / "updating"
    lock.write_text("9abcdef")
    assert updater.is_updating(tmp_path)
    old = time.time() - 21 * 60
    os.utime(lock, (old, old))
    assert not updater.is_updating(tmp_path)


def test_start_update_locks_and_launches_the_detached_updater(tmp_path):
    launched = []
    updater.start_update(tmp_path / "repo", tmp_path, "9abcdef0000", spawn=launched.append)
    assert (tmp_path / "updating").read_text() == "9abcdef0000"
    (command,) = launched
    assert "Update LocalClip.ps1" in command and "-WindowStyle Hidden" in command
    assert f'-Repo "{updater.REPO_URL}"' in command and '-Target "9abcdef0000"' in command


def test_jobs_running_counts_queued_and_running_jobs():
    class Pool:
        async def zcard(self, name):
            return {"localclip_tasks": 1, "localclip_fast": 0}[name]

        async def keys(self, pattern):
            assert pattern == "arq:in-progress:*"
            return [b"arq:in-progress:a", b"arq:in-progress:b"]

    assert asyncio.run(updater.jobs_running(Pool())) == 3
