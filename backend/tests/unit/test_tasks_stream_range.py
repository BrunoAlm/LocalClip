"""A picked period of a Twitch/Kick VOD: the info lookup the form uses, and the period saved on the task's URL."""

from contextlib import asynccontextmanager
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from src.api.routes import tasks
from src.services.task_service import TaskService
from src.services.video_service import VideoService

KICK_VOD = "https://kick.com/canal/videos/01a275e2-ab58-7964-a202-5473389c3d50"


def _app():
    app = FastAPI()
    app.include_router(tasks.router)

    async def no_database():
        yield None

    app.dependency_overrides[tasks.get_db] = no_database
    return app


async def _get(path, **params):
    async with AsyncClient(transport=ASGITransport(app=_app()), base_url="http://test") as client:
        return await client.get(path, params=params)


@pytest.fixture
def created(monkeypatch):
    """POST /tasks/ up to the point the task is created; returns the URLs it was created with."""
    urls = []
    monkeypatch.setattr(tasks, "_get_user_id_from_headers", AsyncMock(return_value="user-1"))
    monkeypatch.setattr(tasks.BillingService, "assert_can_create_task", AsyncMock(return_value={"max_youtube_duration_seconds": 99999}))
    monkeypatch.setattr(tasks, "_preflight_youtube_source", AsyncMock(return_value={"title": "yt"}))

    @asynccontextmanager
    async def guard(*_args, **_kwargs):
        yield

    monkeypatch.setattr(tasks, "generation_allowance_guard", guard)

    async def create_task_with_source(**kwargs):
        urls.append(kwargs["url"])
        raise RuntimeError("stop here")

    monkeypatch.setattr(tasks, "TaskService", lambda _db: SimpleNamespace(
        video_service=VideoService(), create_task_with_source=create_task_with_source))

    async def post(source):
        async with AsyncClient(transport=ASGITransport(app=_app()), base_url="http://test") as client:
            return await client.post("/tasks/", json={"source": source})

    return urls, post


@pytest.mark.asyncio
async def test_stream_info_returns_duration(monkeypatch):
    import yt_dlp

    asked = []

    class FakeYDL:
        def __init__(self, opts):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        def extract_info(self, url, download):
            asked.append((url, download))
            return {"title": "T", "duration": 22360.0, "thumbnail": "https://img/x.jpg"}

    monkeypatch.setattr(yt_dlp, "YoutubeDL", FakeYDL)
    response = await _get("/tasks/stream/info", url=KICK_VOD + "#range=0-60")
    assert response.status_code == 200
    assert response.json() == {
        "site": "kick", "id": "01a275e2-ab58-7964-a202-5473389c3d50", "title": "T",
        "duration": 22360.0, "thumbnail": "https://img/x.jpg", "is_clip": False,
    }
    assert asked == [(KICK_VOD, False)]


@pytest.mark.asyncio
async def test_stream_info_rejects_other_links():
    assert (await _get("/tasks/stream/info", url="https://example.com/video")).status_code == 400
    assert (await _get("/tasks/stream/info", url="https://youtu.be/abcdefghijk")).status_code == 400


@pytest.mark.asyncio
async def test_stream_info_reports_a_failed_lookup(monkeypatch):
    import yt_dlp

    class BrokenYDL:
        def __init__(self, opts):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        def extract_info(self, url, download):
            raise yt_dlp.utils.DownloadError("HTTP Error 404: Not Found")

    monkeypatch.setattr(yt_dlp, "YoutubeDL", BrokenYDL)
    response = await _get("/tasks/stream/info", url=KICK_VOD)
    assert response.status_code == 502
    assert response.json()["detail"].startswith("Could not read this video: ")


@pytest.mark.asyncio
async def test_create_task_stores_range_in_url(created):
    urls, post = created
    await post({"url": "https://www.twitch.tv/videos/9", "range": {"start": 60, "end": 600}})
    assert urls == ["https://www.twitch.tv/videos/9#range=60-600"]


@pytest.mark.asyncio
async def test_create_task_ignores_range_for_clips_and_youtube(created):
    urls, post = created
    clip = "https://clips.twitch.tv/FaintLightGullWholeWheat"
    youtube = "https://youtu.be/abcdefghijk"
    await post({"url": clip, "range": {"start": 60, "end": 600}})
    await post({"url": youtube, "range": {"start": 60, "end": 600}})
    assert urls == [clip, youtube]


@pytest.mark.asyncio
@pytest.mark.parametrize("period", [{"start": 600, "end": 60}, {"start": 0, "end": 5}, {"start": -1, "end": 60},
                                    {"start": "a", "end": 60}, {"start": 1.5, "end": 60}])
async def test_create_task_rejects_bad_range(created, period):
    urls, post = created
    response = await post({"url": KICK_VOD, "range": period})
    assert response.status_code == 400
    assert response.json()["detail"] == "Invalid period"
    assert urls == []


def test_cache_key_differs_per_period():
    a = TaskService._build_cache_key(KICK_VOD + "#range=0-60", "kick", "fast")
    b = TaskService._build_cache_key(KICK_VOD + "#range=60-120", "kick", "fast")
    whole = TaskService._build_cache_key(KICK_VOD, "kick", "fast")
    assert len({a, b, whole}) == 3
