import asyncio

import pytest

from src import presence as presence_module
from src.presence import CLOSED_TICKS, STARTUP_TICKS, Presence, watch


class Clock:
    """Runs the watchdog one tick at a time: each sleep waits until the test calls step()."""

    def __init__(self):
        self.ticks = asyncio.Queue()

    async def sleep(self, _seconds):
        await self.ticks.get()

    async def step(self, n=1):
        for _ in range(n):
            self.ticks.put_nowait(None)
            for _ in range(5):
                await asyncio.sleep(0)


@pytest.fixture
def clock(monkeypatch):
    clock = Clock()
    real_sleep = asyncio.sleep
    monkeypatch.setattr(presence_module.asyncio, "sleep", lambda s: clock.sleep(s) if s else real_sleep(0))
    monkeypatch.setattr(presence_module.asyncio, "to_thread", lambda fn: _run(fn))
    return clock


async def _run(fn):
    return fn()


async def start(state, closed, busy=lambda: False):
    task = asyncio.create_task(watch(state, close=lambda: closed.append(True), busy=busy, tick=1))
    await asyncio.sleep(0)
    return task


@pytest.mark.asyncio
async def test_waits_for_the_first_page_after_starting(clock):
    state, closed = Presence(), []
    task = await start(state, closed)
    await clock.step(STARTUP_TICKS - 1)
    assert closed == []
    await clock.step()
    assert closed == [True]
    assert task.done()


@pytest.mark.asyncio
async def test_a_reload_does_not_stop_localclip(clock):
    state, closed = Presence(), []
    task = await start(state, closed)
    state.open = 1
    await clock.step()
    state.open = 0  # the page reloads...
    await clock.step(2)
    state.open = 1  # ...and is back
    await clock.step(CLOSED_TICKS * 2)
    assert closed == []
    task.cancel()


@pytest.mark.asyncio
async def test_stops_once_the_last_page_closed(clock):
    state, closed = Presence(), []
    await start(state, closed)
    state.open = 2
    await clock.step()
    state.open = 1
    await clock.step(CLOSED_TICKS * 2)
    assert closed == []
    state.open = 0
    await clock.step(CLOSED_TICKS - 1)
    assert closed == []
    await clock.step()
    assert closed == [True]


@pytest.mark.asyncio
async def test_a_page_still_making_requests_counts_as_open(clock):
    # e.g. a page whose presence stream failed, or one loaded before LocalClip had it
    state, closed = Presence(), []
    task = await start(state, closed)
    for _ in range(STARTUP_TICKS + CLOSED_TICKS * 2):
        state.seen()
        await clock.step()
    assert closed == []
    await clock.step(CLOSED_TICKS)
    assert closed == [True]
    assert task.done()


@pytest.mark.asyncio
async def test_waits_while_updating_or_moving(clock):
    state, closed, busy = Presence(), [], [True]
    task = await start(state, closed, busy=lambda: busy[0])
    state.open = 1
    await clock.step()
    state.open = 0
    await clock.step(CLOSED_TICKS * 3)
    assert closed == []
    busy[0] = False
    await clock.step()
    assert closed == [True]
    assert task.done()


@pytest.mark.asyncio
async def test_the_stream_counts_open_pages():
    state = Presence()
    stream = state.stream()
    assert (await stream.__anext__())["event"] == "open"
    assert state.open == 1
    await stream.aclose()  # the page went away
    assert state.open == 0


def test_only_watches_on_the_windows_install(monkeypatch):
    monkeypatch.delenv("LOCALCLIP_NATIVE", raising=False)
    assert presence_module.start_watch() is None
    monkeypatch.setenv("LOCALCLIP_NATIVE", "1")
    monkeypatch.setenv("LOCALCLIP_KEEP_RUNNING", "1")
    assert presence_module.start_watch() is None
