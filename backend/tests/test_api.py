"""Integration tests for FastAPI REST endpoints and `/ws` WebSocket streaming."""

from __future__ import annotations

import json
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from backend.config import Settings
from backend.main import create_app
from backend.models import DashboardSnapshot
from backend.security import hash_pin


@pytest.fixture
def client() -> Iterator[TestClient]:
    settings = Settings(
        _env_file=None,
        dashboard_mode="demo",
        dashboard_db_path=":memory:",
        demo_pin="1234",
        security_pin_sha256="",
        ring_summarizer_url="",
    )
    app = create_app(settings=settings)
    with TestClient(app) as tc:
        yield tc


class TestHealthAndSnapshot:
    def test_health_endpoint(self, client: TestClient) -> None:
        resp = client.get("/api/health")
        assert resp.status_code == 200
        data = resp.json()
        assert data["status"] == "ok"
        assert data["mode"] == "demo"
        assert data["ha_connected"] is True
        assert "host" in data

    def test_snapshot_endpoint_matches_schema(self, client: TestClient) -> None:
        resp = client.get("/api/snapshot")
        assert resp.status_code == 200
        snap = DashboardSnapshot.model_validate(resp.json())
        assert snap.mode == "demo"
        assert len(snap.rooms) == 6
        assert len(snap.lights) == 10
        assert len(snap.media_players) == 5
        assert len(snap.appliances) == 2
        assert len(snap.devices) == 7


class TestSecurityAlarmEndpoint:
    def test_disarm_requires_confirmation_and_valid_pin(self, client: TestClient) -> None:
        # Missing PIN
        r_no_pin = client.post("/api/security/alarm", json={"action": "disarm", "confirmed": True})
        assert r_no_pin.status_code == 403

        # Wrong PIN
        r_wrong = client.post(
            "/api/security/alarm",
            json={"action": "disarm", "confirmed": True, "pin": "9999"},
        )
        assert r_wrong.status_code == 403

        # Valid PIN but confirmed=False
        r_unconfirmed = client.post(
            "/api/security/alarm",
            json={"action": "disarm", "confirmed": False, "pin": "1234"},
        )
        assert r_unconfirmed.status_code == 403

        # Valid PIN + confirmed=True succeeds
        r_ok = client.post(
            "/api/security/alarm",
            json={"action": "disarm", "confirmed": True, "pin": "1234"},
        )
        assert r_ok.status_code == 200
        assert r_ok.json()["ok"] is True
        assert client.get("/api/snapshot").json()["security"]["state"] == "disarmed"

    def test_arm_away_succeeds_without_pin(self, client: TestClient) -> None:
        resp = client.post("/api/security/alarm", json={"action": "arm_away"})
        assert resp.status_code == 200
        assert client.get("/api/snapshot").json()["security"]["state"] == "armed_away"

    def test_disarm_with_custom_sha256_pin(self) -> None:
        settings = Settings(
            _env_file=None,
            dashboard_mode="demo",
            dashboard_db_path=":memory:",
            security_pin_sha256=hash_pin("7777"),
            demo_pin="1234",
            ring_summarizer_url="",
        )
        with TestClient(create_app(settings=settings)) as tc:
            # Demo PIN rejected when SHA-256 is configured
            r_demo = tc.post(
                "/api/security/alarm",
                json={"action": "disarm", "confirmed": True, "pin": "1234"},
            )
            assert r_demo.status_code == 403

            r_ok = tc.post(
                "/api/security/alarm",
                json={"action": "disarm", "confirmed": True, "pin": "7777"},
            )
            assert r_ok.status_code == 200


class TestClimateLightsScenesEndpoints:
    def test_thermostat_control(self, client: TestClient) -> None:
        resp = client.post(
            "/api/climate/thermostats/thermostat_main",
            json={"target_temp_f": 72.5, "hvac_mode": "heat", "fan_mode": "circulate"},
        )
        assert resp.status_code == 200
        assert resp.json()["details"]["target_temp_f"] == 72.5

        missing = client.post(
            "/api/climate/thermostats/does_not_exist",
            json={"target_temp_f": 70.0},
        )
        assert missing.status_code == 404

    def test_light_room_scene_and_all_off_endpoints(self, client: TestClient) -> None:
        r_light = client.post(
            "/api/lights/light_living_overhead",
            json={"is_on": True, "brightness_pct": 40, "color_temp_k": 2700},
        )
        assert r_light.status_code == 200
        assert r_light.json()["details"]["brightness_pct"] == 40

        assert client.post("/api/lights/light_unknown", json={"is_on": False}).status_code == 404

        r_room = client.post(
            "/api/rooms/kitchen/lights",
            json={"is_on": False},
        )
        assert r_room.status_code == 200
        assert r_room.json()["details"]["count"] == 2

        assert client.post("/api/rooms/nonexistent/lights", json={"is_on": False}).status_code == 404

        r_scene = client.post("/api/scenes/scene_movie_night/activate")
        assert r_scene.status_code == 200
        assert client.post("/api/scenes/scene_missing/activate").status_code == 404

        r_all_off = client.post("/api/lights/all-off")
        assert r_all_off.status_code == 200
        snap = client.get("/api/snapshot").json()
        assert all(not lt["is_on"] for lt in snap["lights"])


class TestMediaAndApplianceEndpoints:
    def test_media_control_and_group_endpoints(self, client: TestClient) -> None:
        r_vol = client.post(
            "/api/media/media_living_sonos/control",
            json={"action": "set_volume", "volume_pct": 55},
        )
        assert r_vol.status_code == 200
        assert r_vol.json()["details"]["volume_pct"] == 55

        r_pause = client.post(
            "/api/media/media_living_sonos/control",
            json={"action": "pause"},
        )
        assert r_pause.status_code == 200
        assert r_pause.json()["details"]["state"] == "paused"

        assert (
            client.post("/api/media/media_missing/control", json={"action": "play"}).status_code
            == 404
        )

        r_grp = client.post(
            "/api/media/group",
            json={
                "leader_id": "media_living_sonos",
                "member_ids": ["media_kitchen_sonos", "media_bedroom_sonos"],
            },
        )
        assert r_grp.status_code == 200
        assert r_grp.json()["details"]["group_members"] == [
            "media_living_sonos",
            "media_kitchen_sonos",
            "media_bedroom_sonos",
        ]

        assert (
            client.post(
                "/api/media/group",
                json={"leader_id": "media_missing", "member_ids": []},
            ).status_code
            == 404
        )

    def test_appliance_action_endpoint(self, client: TestClient) -> None:
        r_pause = client.post(
            "/api/appliances/appliance_washer/action",
            json={"action": "pause"},
        )
        assert r_pause.status_code == 200
        assert r_pause.json()["details"]["status"] == "paused"

        r_ack = client.post(
            "/api/appliances/appliance_dryer/action",
            json={"action": "acknowledge"},
        )
        assert r_ack.status_code == 200
        assert r_ack.json()["details"]["status"] == "idle"

        assert (
            client.post(
                "/api/appliances/appliance_missing/action",
                json={"action": "start"},
            ).status_code
            == 404
        )


class TestDeviceGuardrailsAndNetworkSpeedtest:
    def test_device_control_guardrails_for_lock_and_garage(self, client: TestClient) -> None:
        # Unlock without PIN -> 403
        r_lock_no_pin = client.post(
            "/api/devices/lock_front_door/control",
            json={"action": "unlock", "confirmed": True},
        )
        assert r_lock_no_pin.status_code == 403

        # Toggle while locked without PIN -> 403
        r_lock_toggle = client.post(
            "/api/devices/lock_front_door/control",
            json={"action": "toggle", "confirmed": False},
        )
        assert r_lock_toggle.status_code == 403

        # Unlock with confirmed=True + valid PIN -> 200
        r_lock_ok = client.post(
            "/api/devices/lock_front_door/control",
            json={"action": "unlock", "confirmed": True, "pin": "1234"},
        )
        assert r_lock_ok.status_code == 200
        assert r_lock_ok.json()["details"]["state"] == "unlocked"

        # Locking does not require PIN
        r_relock = client.post(
            "/api/devices/lock_front_door/control",
            json={"action": "lock"},
        )
        assert r_relock.status_code == 200
        assert r_relock.json()["details"]["state"] == "locked"

        # Garage open requires confirmation + PIN
        assert (
            client.post(
                "/api/devices/cover_garage_door/control",
                json={"action": "open", "confirmed": False, "pin": "1234"},
            ).status_code
            == 403
        )
        r_open = client.post(
            "/api/devices/cover_garage_door/control",
            json={"action": "open", "confirmed": True, "pin": "1234"},
        )
        assert r_open.status_code == 200
        assert r_open.json()["details"]["state"] == "open"

        # Non-sensitive smart plug works without PIN
        r_plug = client.post(
            "/api/devices/plug_patio/control",
            json={"action": "turn_on"},
        )
        assert r_plug.status_code == 200
        assert r_plug.json()["details"]["state"] == "on"

        # Unknown device -> 404
        assert (
            client.post("/api/devices/dev_missing/control", json={"action": "toggle"}).status_code
            == 404
        )

    def test_network_speedtest_endpoint(self, client: TestClient) -> None:
        resp = client.post("/api/network/speedtest")
        assert resp.status_code == 200
        data = resp.json()
        assert data["ok"] is True
        assert data["details"]["download_mbps"] > 0
        assert data["details"]["upload_mbps"] > 0


class TestWebSocketEndpoint:
    def test_ws_streams_initial_snapshot_and_handles_ping(self, client: TestClient) -> None:
        with client.websocket_connect(
            "/ws",
            headers={"origin": "http://localhost:8420"},
        ) as ws:
            raw_initial = ws.receive_text()
            snap = DashboardSnapshot.model_validate(json.loads(raw_initial))
            assert snap.mode == "demo"
            assert snap.home_name == "Cardoni Home"

            ws.send_text("ping")
            raw_pong = ws.receive_text()
            snap2 = DashboardSnapshot.model_validate(json.loads(raw_pong))
            assert snap2.mode == "demo"

    def test_ws_rejects_evil_cross_origin(self, client: TestClient) -> None:
        with pytest.raises(WebSocketDisconnect) as exc_info:
            with client.websocket_connect(
                "/ws",
                headers={"origin": "https://evil.example.com"},
            ) as ws:
                ws.receive_text()
        assert exc_info.value.code == 1008
