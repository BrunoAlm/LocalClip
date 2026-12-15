"""GET/POST /admin/update: the version shown in the sidebar and the automatic update."""

from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from src.api.routes import admin

CURRENT = {"sha": "3f57762aaaa", "short": "3f57762", "date": "2026-12-15"}
LATEST = {"sha": "9abcdef0000", "short": "9abcdef", "date": "2026-12-16"}


@pytest.fixture
def ctx(monkeypatch):
    state = {"tasks": 0, "jobs": 0, "updating": False, "behind": 1, "started": []}
    monkeypatch.setattr(admin, "_require_settings_user", AsyncMock(return_value="user-1"))
    monkeypatch.setattr(admin.updater, "check", lambda refresh=False: {
        "current": CURRENT, "latest": LATEST if state["behind"] else CURRENT, "behind": state["behind"],
        "changes": ["feat: speed"] if state["behind"] else [], "supported": True, "error": None})
    monkeypatch.setattr(admin.updater, "is_updating", lambda: state["updating"])
    monkeypatch.setattr(admin.updater, "start_update", lambda target: state["started"].append(target))

    async def jobs_running(_pool):
        return state["jobs"]

    monkeypatch.setattr(admin.updater, "jobs_running", jobs_running)
    monkeypatch.setattr(admin.JobQueue, "get_pool", AsyncMock(return_value=object()))

    class Db:
        async def execute(self, *_args, **_kwargs):
            return SimpleNamespace(scalar=lambda: state["tasks"])

    app = FastAPI()
    app.include_router(admin.router)

    async def database():
        yield Db()

    app.dependency_overrides[admin.get_db] = database

    async def call(method, path="/admin/update"):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            return await client.request(method, path)

    return state, call


@pytest.mark.asyncio
async def test_status_shows_the_version_and_the_update(ctx):
    state, call = ctx
    body = (await call("GET")).json()
    assert body["current"]["short"] == "3f57762" and body["latest"]["short"] == "9abcdef"
    assert body["behind"] == 1 and body["busy"] is False and body["updating"] is False


@pytest.mark.asyncio
async def test_busy_while_clips_or_jobs_are_running(ctx):
    state, call = ctx
    state["tasks"] = 1
    assert (await call("GET")).json()["busy"] is True
    state["tasks"], state["jobs"] = 0, 2
    assert (await call("GET")).json()["busy"] is True


@pytest.mark.asyncio
async def test_update_starts_when_free(ctx):
    state, call = ctx
    response = await call("POST")
    assert response.status_code == 200
    assert response.json() == {"started": True, "target": "9abcdef0000", "short": "9abcdef"}
    assert state["started"] == ["9abcdef0000"]


@pytest.mark.asyncio
@pytest.mark.parametrize("case", ["busy", "updating", "nothing"])
async def test_update_refused_when_it_should_wait(ctx, case):
    state, call = ctx
    if case == "busy":
        state["jobs"] = 1
    elif case == "updating":
        state["updating"] = True
    else:
        state["behind"] = 0
    response = await call("POST")
    assert response.status_code == 409
    assert state["started"] == []


@pytest.mark.asyncio
async def test_no_redis_does_not_block_the_update(ctx, monkeypatch):
    state, call = ctx
    monkeypatch.setattr(admin.JobQueue, "get_pool", AsyncMock(side_effect=ConnectionError("redis down")))
    assert (await call("GET")).json()["busy"] is False
