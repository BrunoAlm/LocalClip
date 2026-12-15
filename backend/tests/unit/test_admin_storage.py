"""Settings > Storage: where LocalClip keeps its files, and moving them."""

from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from src.api.routes import admin


@pytest.fixture
def ctx(monkeypatch, tmp_path):
    current = tmp_path / "data"
    current.mkdir()
    (current / "a.mp4").write_bytes(b"x" * 100)
    state = {"busy": False, "moving": False, "started": [], "picked": str(tmp_path / "D")}
    monkeypatch.setattr(admin, "_require_settings_user", AsyncMock(return_value="user-1"))
    monkeypatch.setattr(admin, "get_config", lambda: SimpleNamespace(temp_dir=str(current)))
    monkeypatch.setattr(admin, "_busy", AsyncMock(side_effect=lambda _db: state["busy"]))
    monkeypatch.setattr(admin.storage, "is_moving", lambda: state["moving"])
    monkeypatch.setattr(admin.storage, "start_move", lambda cur, target: state["started"].append((str(cur), target)))
    monkeypatch.setattr(admin.storage, "choose_folder", lambda: state["picked"])

    app = FastAPI()
    app.include_router(admin.router)

    async def database():
        yield None

    app.dependency_overrides[admin.get_db] = database

    async def call(method, path, json=None):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            return await client.request(method, path, json=json)

    return state, call, current, tmp_path


@pytest.mark.asyncio
async def test_shows_the_folder_and_its_size(ctx):
    state, call, current, _ = ctx
    body = (await call("GET", "/admin/storage")).json()
    assert body["path"] == str(current) and body["size_bytes"] == 100
    assert body["moving"] is False and body["busy"] is False and body["free_bytes"] > 0


@pytest.mark.asyncio
async def test_choose_opens_the_windows_folder_picker(ctx):
    state, call, _, tmp_path = ctx
    assert (await call("POST", "/admin/storage/choose")).json() == {"path": str(tmp_path / "D")}
    state["picked"] = None
    assert (await call("POST", "/admin/storage/choose")).json() == {"path": None}


@pytest.mark.asyncio
async def test_move_starts_for_a_good_folder(ctx):
    state, call, current, tmp_path = ctx
    response = await call("POST", "/admin/storage/move", {"path": str(tmp_path / "new")})
    assert response.status_code == 200 and response.json()["started"] is True
    assert state["started"] == [(str(current), str(tmp_path / "new"))]


@pytest.mark.asyncio
async def test_move_refused_with_the_reason(ctx):
    state, call, current, tmp_path = ctx
    response = await call("POST", "/admin/storage/move", {"path": "relative"})
    assert response.status_code == 400 and response.json()["detail"] == "Use a full path, like D:\\LocalClip"
    state["busy"] = True
    response = await call("POST", "/admin/storage/move", {"path": str(tmp_path / "new")})
    assert response.status_code == 409 and response.json()["detail"] == "Wait for the clips being made to finish"
    state["busy"], state["moving"] = False, True
    assert (await call("POST", "/admin/storage/move", {"path": str(tmp_path / "new")})).status_code == 409
    assert state["started"] == []
