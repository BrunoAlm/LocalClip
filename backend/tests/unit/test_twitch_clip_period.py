"""A clip from a downloaded period becomes a Twitch clip at the same moment of the whole stream."""

from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from src.api.routes import post


@pytest.mark.asyncio
@pytest.mark.parametrize("source_url, expected", [
    ("https://www.twitch.tv/videos/42#range=3600-4200", (3900, 3930)),
    ("https://www.twitch.tv/videos/42", (300, 330)),
])
async def test_clip_on_twitch_uses_stream_time(monkeypatch, source_url, expected):
    task = {"source_url": source_url, "source_title": "Big stream"}
    clip = {"hook_title": "he did it"}
    monkeypatch.setattr(post, "owned_clip", AsyncMock(return_value=(task, clip)))
    monkeypatch.setattr(post, "source_range_bounds", lambda _ranges: (300, 330))
    monkeypatch.setattr(post.TaskService, "_get_clip_source_ranges", staticmethod(lambda _clip: [(300, 330)]))
    made = AsyncMock(return_value={"need_login": True})
    monkeypatch.setattr(post.twitch, "create_vod_clip", made)

    await post.clip_on_twitch("t", "c", SimpleNamespace(), db=None)

    made.assert_awaited_once_with("42", *expected, "he did it")
