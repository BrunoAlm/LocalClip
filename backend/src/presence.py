"""Stops LocalClip once no tab or app window has it open.

Every open page keeps GET /presence (a server-sent event stream) open. On the Windows install, when the last one
closes and none comes back for a while (a reload reconnects in a second), "Close LocalClip.ps1" stops the web app,
the backend, the worker, Redis and Postgres, so nothing is left listening on their ports. Any other request to the
backend also counts as a page being open, so a page whose stream failed doesn't get LocalClip stopped under it.

Time is counted in watchdog ticks, not by the clock: after the PC wakes from sleep the pages get a few ticks to
reconnect instead of LocalClip stopping at once."""

import asyncio
import logging
import os
from pathlib import Path
from typing import AsyncIterator, Callable

from fastapi import APIRouter
from sse_starlette.sse import EventSourceResponse

from . import storage, updater

logger = logging.getLogger(__name__)

TICK = 5  # seconds
CLOSED_TICKS = 6  # ~30 s with nothing open: closed, not reloading
STARTUP_TICKS = 36  # ~3 min after starting for the first page to open (the launcher opens it once the app is up)

router = APIRouter()


class Presence:
    def __init__(self) -> None:
        self.open = 0
        self.recent = False  # a request came in since the last tick

    def seen(self) -> None:
        self.recent = True

    async def stream(self) -> AsyncIterator[dict]:
        self.open += 1
        try:
            yield {"event": "open", "data": "1"}
            while True:  # sse_starlette pings and ends this when the page goes away
                await asyncio.sleep(3600)
        finally:
            self.open -= 1


presence = Presence()


@router.get("/presence")
async def page_open():
    """Held open by every LocalClip page; no user data, so no sign-in needed (the backend only listens on this PC)."""
    return EventSourceResponse(presence.stream(), ping=15)


def _close_localclip() -> None:
    script = Path(updater.ROOT) / "Close LocalClip.ps1"
    updater._spawn_detached(f'powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "{script}"')


def _busy_elsewhere() -> bool:
    """An update or a data move stops and restarts LocalClip itself: its pages come back afterwards."""
    return updater.is_updating() or storage.is_moving()


async def watch(state: Presence = presence, close: Callable[[], None] = _close_localclip,
                busy: Callable[[], bool] = _busy_elsewhere, tick: float = TICK) -> None:
    allowed = STARTUP_TICKS
    empty = 0
    while True:
        await asyncio.sleep(tick)
        if state.open > 0 or state.recent:
            state.recent = False
            allowed, empty = CLOSED_TICKS, 0
            continue
        empty += 1
        if empty < allowed or busy():
            continue
        logger.info("No LocalClip page is open any more: stopping LocalClip")
        try:
            await asyncio.to_thread(close)
            return
        except Exception as exc:
            logger.error("Could not stop LocalClip: %s", exc)
            empty = 0


def start_watch() -> "asyncio.Task | None":
    """Only on the Windows install, where LocalClip.ps1 started everything and "Close LocalClip.ps1" stops it."""
    if os.getenv("LOCALCLIP_NATIVE") != "1" or os.getenv("LOCALCLIP_KEEP_RUNNING") == "1":
        return None
    return asyncio.create_task(watch())
