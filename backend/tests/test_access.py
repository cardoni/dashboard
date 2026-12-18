"""Exercise the live HTTP and websocket gates without any physical devices."""

import asyncio
from pathlib import Path
from unittest.mock import AsyncMock

import pytest
import yaml
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from backend import connections, network_quality, setup_home
from backend.config import Settings
from backend.ha_client import HomeAssistantClient
from backend.main import create_app
from backend.models import CommandResult
from backend.security import hash_secret
from backend.tests.test_setup_home import inventory as fake_home

inventory = fake_home

ORIGIN = "http://127.0.0.1:8420"
PASSWORD = "test-only-session-passphrase"
HEADERS = {"origin": ORIGIN, "x-dashboard": "1", "content-type": "application/json"}


@pytest.fixture
def private(monkeypatch, tmp_path):
    config = tmp_path / "test.yaml"
    config.write_text("home: {name: Test}\n")
    monkeypatch.setattr(HomeAssistantClient, "run_forever", AsyncMock())
    app = create_app(
        Settings(
            _env_file=None,
            dashboard_mode="ha",
            dashboard_db_path=":memory:",
            home_config_path=str(config),
            ha_token="test-token",
            dashboard_password_hash=hash_secret(PASSWORD),
            security_pin_hash=hash_secret("567890"),
            wan_probe_hosts="",
        )
    )
    with TestClient(app, base_url=ORIGIN, headers=HEADERS) as tc:
        yield tc


def sign_in(tc):
    response = tc.post("/api/session", json={"password": PASSWORD})
    assert response.status_code == 200
    assert "HttpOnly" in response.headers["set-cookie"]
    assert "SameSite=strict" in response.headers["set-cookie"]
    assert "no-store" in response.headers["cache-control"]


def test_private_routes_require_session_and_same_origin(private):
    for route in ("health", "snapshot", "cameras/camera.front_doorbell/snapshot"):
        assert private.get("/api/" + route).status_code == 401
    assert private.post("/api/lights/all-off").status_code == 401
    with pytest.raises(WebSocketDisconnect), private.websocket_connect("ws://127.0.0.1:8420/ws"):
        pass
    assert (
        private.post(
            "/api/session", json={"password": PASSWORD}, headers={"origin": "https://bad.invalid"}
        ).status_code
        == 403
    )
    assert (
        private.post(
            "/api/session", json={"password": PASSWORD}, headers={"x-dashboard": ""}
        ).status_code
        == 403
    )
    sign_in(private)
    assert private.get("/api/snapshot", headers={"host": "bad.invalid"}).status_code == 403
    assert private.get("/api/snapshot", headers={"sec-fetch-site": "cross-site"}).status_code == 403
    assert private.post("/api/lights/all-off", headers={"origin": ""}).status_code == 403
    response = private.get("/api/snapshot")
    assert response.status_code == 200
    assert "test-token" not in response.text
    assert response.json()["security"]["state"] == "unavailable"
    assert "frame-ancestors 'none'" in response.headers["content-security-policy"]
    with (
        pytest.raises(WebSocketDisconnect),
        private.websocket_connect("ws://127.0.0.1:8420/ws", headers={"origin": ""}),
    ):
        pass
    with private.websocket_connect("ws://127.0.0.1:8420/ws") as ws:
        assert ws.receive_json()["mode"] == "ha"
        assert private.post("/api/logout").status_code == 200
        ws.send_text("ping")
        with pytest.raises(WebSocketDisconnect):
            ws.receive_text()
    assert private.get("/api/snapshot").status_code == 401


def test_rate_limit_and_redaction(private):
    resp = private.post("/api/session", json={"password": PASSWORD * 24})
    assert resp.status_code == 422 and PASSWORD not in resp.text
    for _ in range(6):
        assert private.post("/api/session", json={"password": "wrong"}).status_code == 401
    assert private.post("/api/session", json={"password": PASSWORD}).status_code == 429


def test_mac_speedtest_consent_and_rate_limit(private, monkeypatch):
    speedtest = AsyncMock(return_value={"mac_download_mbps": 450.55, "mac_upload_mbps": 126.3})
    monkeypatch.setattr(network_quality, "measure", speedtest)
    private.app.state.runtime.macos_test = True
    url = "/api/network/speedtest"
    body = {"provider": "macos", "confirmed": True}
    assert private.post(url, json=body).status_code == 401
    sign_in(private)
    assert private.post(url).status_code == 403
    assert private.post(url, json={**body, "confirmed": False}).status_code == 422
    assert private.post(url, json={**body, "provider": "home_assistant"}).status_code == 403
    assert private.get("/api/snapshot").json()["network"]["speedtest_provider"] == "macos"
    speedtest.assert_not_awaited()
    assert private.post(url, json=body).is_success
    assert private.post(url, json=body).status_code == 429
    speedtest.assert_awaited_once_with()
    network = private.get("/api/snapshot").json()["network"]
    assert network["download_mbps"] == 450.55 and network["upload_mbps"] == 126.3
    assert network["last_speedtest"]


def test_mac_speedtest_failure_does_not_disclose_output_or_replace_reading(private, monkeypatch):
    monkeypatch.setattr(network_quality, "measure", AsyncMock(side_effect=ValueError("sensitive")))
    runtime = private.app.state.runtime
    runtime.macos_test = True
    runtime.store.record_sample({"mac_download_mbps": 80, "mac_upload_mbps": 30})
    sign_in(private)
    response = private.post("/api/network/speedtest", json={"provider": "macos", "confirmed": True})
    assert response.status_code == 502 and "sensitive" not in response.text
    assert private.get("/api/snapshot").json()["network"]["download_mbps"] == 80


def test_no_silent_fallback_from_home_assistant_speedtest(private, monkeypatch):
    runtime = private.app.state.runtime
    runtime.macos_test = True
    runtime.ha_client._home_config["network"] = {"download_mbps_entity": "sensor.speedtest"}
    speedtest = AsyncMock()
    monkeypatch.setattr(network_quality, "measure", speedtest)
    update = AsyncMock(return_value=CommandResult(ok=True, message="Updated"))
    monkeypatch.setattr(runtime.ha_client, "run_speedtest", update)
    sign_in(private)
    url = "/api/network/speedtest"
    assert not private.get("/api/snapshot").json()["network"]["supports_speedtest"]
    assert private.post(url, json={"provider": "macos", "confirmed": True}).status_code == 409
    assert private.post(url).status_code == 403
    assert private.post(url, json={"provider": "home_assistant", "confirmed": True}).is_success
    update.assert_awaited_once_with()
    speedtest.assert_not_awaited()


def test_sensitive_controls_guard_and_authenticated_camera(private):
    sign_in(private)
    ha = private.app.state.runtime.ha_client
    ha.control_appliance = AsyncMock(return_value=CommandResult(ok=True, message="Accepted"))
    ha.camera_snapshot = AsyncMock(return_value=(b"image", "image/jpeg"))
    r = private.get("/api/cameras/camera.front_doorbell/snapshot")
    assert r.content == b"image" and "no-store" in r.headers["cache-control"]
    assert private.post("/api/scenes/scene.goodnight/activate").status_code == 403
    route = "/api/appliances/washer/action"
    assert private.post(route, json={"action": "start"}).status_code == 403
    ha.control_appliance.assert_not_awaited()
    assert private.post(
        route, json={"action": "start", "pin": "567890", "confirmed": True}
    ).is_success
    ha.control_appliance.assert_awaited_once_with("washer", "start")
    for _ in range(5):
        assert (
            private.post(
                route, json={"action": "start", "pin": "1234", "confirmed": True}
            ).status_code
            == 403
        )
    assert (
        private.post(
            route, json={"action": "start", "pin": "567890", "confirmed": True}
        ).status_code
        == 429
    )
    assert "567890" not in private.get("/api/snapshot").text


def test_deployment_cannot_start_api(monkeypatch):
    monkeypatch.setenv("VERCEL", "1")
    with pytest.raises(RuntimeError, match="privately"):
        create_app(Settings(_env_file=None))


def test_demo_does_not_contact_home(monkeypatch):
    summaries = AsyncMock()
    monkeypatch.setattr("backend.main.fetch_ring_summaries", summaries)
    with TestClient(
        create_app(
            Settings(
                _env_file=None, dashboard_mode="demo", ring_summarizer_url="https://example.invalid"
            )
        )
    ) as client:
        assert client.get("/api/snapshot").json()["host"]["ha_mode"] == "demo"
        summaries.assert_not_awaited()


def test_review_and_import_require_current_revision_and_pin(private, monkeypatch, inventory):
    runtime = private.app.state.runtime
    original = runtime.ha_client
    original._connected = True
    path = Path(runtime.settings.home_config_path)
    path.chmod(0o600)
    start = path.read_bytes()
    monkeypatch.setattr(connections, "MAPPING", path)
    monkeypatch.setattr(setup_home, "MAPPING", path)
    discovery = AsyncMock(return_value=inventory)
    monkeypatch.setattr(connections, "discover", discovery)
    check, save = "/api/connections/check", "/api/connections/import"
    assert private.post(check).status_code == 401
    discovery.assert_not_awaited()
    sign_in(private)
    review = private.post(check)
    assert review.is_success and len(review.json()["names"]) == 3
    assert "camera-credential" not in review.text
    data = {"revision": review.json()["revision"], "confirmed": True}
    assert private.post(save, json=data).status_code == 403
    data["pin"] = "567890"
    assert private.post(save, json={**data, "revision": "stale"}).status_code == 409
    assert path.read_bytes() == start
    assert private.post(save, json=data).is_success
    assert runtime.ha_client is not original
    assert not original.connected
    assert len(yaml.safe_load(path.read_bytes())["appliances"]) == 2
    assert "button." not in path.read_text()
    assert len(runtime.ha_client.snapshot().security.cameras) == 1


def test_logout_allowed_after_command_limit(private):
    sign_in(private)
    private.app.state.runtime.access.commands.limit = 0
    assert private.post("/api/network/probe").status_code == 429
    assert private.post("/api/logout").is_success
    assert private.get("/api/snapshot").status_code == 401


async def test_slow_wall_display_does_not_hold_other_browsers():
    from backend.access import Access
    from backend.main import ConnectionManager

    manager = ConnectionManager(Access(Settings(_env_file=None, dashboard_mode="demo")))
    slow, other = AsyncMock(), AsyncMock()
    for client in (slow, other):
        client.cookies = {}
        client.scope = {"scheme": "ws"}
    release, received = asyncio.Event(), asyncio.Event()

    async def hold(_payload):
        await release.wait()

    slow.send_text.side_effect = hold
    other.send_text.side_effect = lambda _payload: received.set()
    await manager.connect(slow)
    await manager.connect(other)
    task = asyncio.create_task(manager.broadcast_json("first"))
    try:
        await asyncio.wait_for(received.wait(), timeout=0.5)
        assert not task.done()
    finally:
        release.set()
        await task
    slow.send_text.side_effect = TimeoutError
    await manager.broadcast_json("next")
    slow.close.assert_awaited_once_with(code=1013)
    assert other.send_text.await_count == 2
