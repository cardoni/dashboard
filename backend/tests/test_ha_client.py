"""Unit tests for HomeAssistantClient entity normalization and HA_TOKEN non-leakage."""

from __future__ import annotations

import logging
from typing import Any
from unittest.mock import AsyncMock, patch

import httpx
import pytest

from backend.config import Settings
from backend.ha_client import HomeAssistantClient
from backend.models import ProbeTarget

SECRET_TOKEN = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.SUPER_SECRET_HA_TOKEN_DO_NOT_LOG.sig123"


def _make_ha_client(token: str = SECRET_TOKEN) -> HomeAssistantClient:
    settings = Settings(
        _env_file=None,
        dashboard_mode="ha",
        ha_url="http://homeassistant.local:8123",
        ha_token=token,
        home_config_path="config/home.example.yaml",
    )
    return HomeAssistantClient(settings=settings)


def _mock_ha_states() -> dict[str, dict[str, Any]]:
    ts = "2026-12-16T20:00:00+00:00"
    return {
        # Security
        "alarm_control_panel.ring_alarm": {
            "entity_id": "alarm_control_panel.ring_alarm",
            "state": "armed_home",
            "attributes": {"changed_by": "Greg"},
            "last_changed": ts,
        },
        "binary_sensor.front_door_contact": {
            "entity_id": "binary_sensor.front_door_contact",
            "state": "on",
            "last_changed": ts,
        },
        "sensor.front_door_contact_battery": {
            "entity_id": "sensor.front_door_contact_battery",
            "state": "15",
        },
        "binary_sensor.living_room_motion": {
            "entity_id": "binary_sensor.living_room_motion",
            "state": "on",
            "last_changed": ts,
        },
        "camera.front_doorbell": {
            "entity_id": "camera.front_doorbell",
            "state": "recording",
            "last_changed": ts,
        },
        "binary_sensor.front_doorbell_motion": {
            "entity_id": "binary_sensor.front_doorbell_motion",
            "state": "off",
            "last_changed": ts,
        },
        "sensor.front_doorbell_battery": {
            "entity_id": "sensor.front_doorbell_battery",
            "state": "88",
        },
        # Climate
        "sensor.outdoor_temperature": {"state": "61.5"},
        "weather.home": {"state": "partlycloudy"},
        "climate.main_floor_thermostat": {
            "state": "heat_cool",
            "attributes": {
                "current_temperature": 71.0,
                "temperature": 70.0,
                "target_temp_low": 68.0,
                "target_temp_high": 73.0,
                "hvac_action": "cooling",
                "preset_mode": "home",
                "fan_mode": "auto",
            },
        },
        "sensor.main_floor_thermostat_humidity": {"state": "44"},
        "sensor.living_room_temperature": {"state": "71.2"},
        "sensor.living_room_humidity": {"state": "45"},
        # Lights
        "light.living_room_main": {
            "state": "on",
            "attributes": {"brightness": 128, "color_temp_kelvin": 3000},
        },
        "light.living_room_floor_lamp": {
            "state": "on",
            "attributes": {"brightness": 255, "color_temp": 370},  # ~2703K mireds
        },
        "light.kitchen_pendants": {
            "state": "off",
            "attributes": {},
        },
        # Media players (Sonos group + solo speaker at 0% volume)
        "media_player.living_room_sonos": {
            "state": "playing",
            "attributes": {
                "volume_level": 0.45,
                "is_volume_muted": False,
                "media_title": "Golden Hour",
                "media_artist": "Khruangbin",
                "media_album_name": "Texas Sun",
                "media_duration": 252,
                "media_position": 60,
                "source": "Spotify",
                "source_list": ["Spotify", "AirPlay"],
                "group_members": [
                    "media_player.living_room_sonos",
                    "media_player.kitchen_sonos",
                ],
            },
        },
        "media_player.kitchen_sonos": {
            "state": "playing",
            "attributes": {
                "volume_level": 0.30,
                "is_volume_muted": False,
                "media_title": "Golden Hour",
                "group_members": [
                    "media_player.living_room_sonos",
                    "media_player.kitchen_sonos",
                ],
            },
        },
        "media_player.office_speaker": {
            "state": "idle",
            "attributes": {
                "volume_level": 0.0,
                "is_volume_muted": True,
                "group_members": ["media_player.office_speaker"],
            },
        },
        # Appliances: washer via native state entity, dryer via smart-plug power fallback
        "sensor.washer_run_state": {"state": "rinse"},
        "sensor.washer_current_course": {"state": "Heavy Duty"},
        "sensor.washer_remaining_time": {"state": "0:22:00"},
        "binary_sensor.washer_door_lock": {"state": "off"},
        "sensor.washer_plug_power": {"state": "380.5"},
        "sensor.dryer_run_state": {"state": "unavailable"},
        "sensor.dryer_plug_power": {"state": "2150.0"},
        # Network
        "sensor.router_wan_ip": {"state": "198.51.100.77"},
        "sensor.speedtest_download": {"state": "940.5"},
        "sensor.speedtest_upload": {"state": "880.2"},
        "sensor.speedtest_ping": {"state": "9.4"},
        "sensor.router_connected_clients": {"state": "38"},
        "sensor.adguard_dns_queries_blocked_ratio": {"state": "19.2"},
        # Locks, covers, plugs + watchdog triggers (low battery & offline)
        "lock.front_door": {"state": "locked", "last_updated": ts},
        "sensor.front_door_lock_battery": {"state": "18"},
        "cover.main_garage_door": {"state": "closed", "last_updated": ts},
        "switch.espresso_machine_plug": {"state": "on", "last_updated": ts},
        "sensor.espresso_machine_power": {"state": "125.0"},
        "switch.office_monitor_plug": {"state": "unavailable", "last_updated": ts},
        # Room occupancy
        "binary_sensor.living_room_occupancy": {"state": "on"},
    }


class TestHomeAssistantNormalization:
    def test_normalizes_all_domains_into_dashboard_snapshot(self) -> None:
        client = _make_ha_client()
        client._states = _mock_ha_states()
        client._connected = True
        client._latency_ms = 4.2

        snap = client.snapshot(
            live_probes=[
                ProbeTarget(name="Cloudflare DNS", host="1.1.1.1", latency_ms=8.0, online=True),
                ProbeTarget(name="Google DNS", host="8.8.8.8", latency_ms=10.0, online=True),
            ]
        )

        assert snap.mode == "ha"
        assert snap.home_name == "Cardoni Home"

        # 1. Security
        assert snap.security.state == "armed_home"
        assert snap.security.changed_by == "Greg"
        front_contact = next(s for s in snap.security.sensors if s.id == "binary_sensor.front_door_contact")
        assert front_contact.state == "open"
        assert front_contact.battery_pct == 15
        motion = next(s for s in snap.security.sensors if s.id == "binary_sensor.living_room_motion")
        assert motion.state == "detected"
        doorbell = next(c for c in snap.security.cameras if c.id == "camera.front_doorbell")
        assert doorbell.status == "recording"
        assert doorbell.battery_pct == 88

        # 2. Climate
        main_t = next(t for t in snap.climate.thermostats if t.id == "climate.main_floor_thermostat")
        assert main_t.current_temp_f == 71.0
        assert main_t.target_temp_f == 70.0
        assert main_t.hvac_mode == "heat_cool"
        assert main_t.hvac_action == "cooling"
        assert main_t.humidity_pct == 44.0
        assert snap.climate.outdoor_temp_f == 61.5
        assert snap.climate.outdoor_condition == "partlycloudy"

        # 3. Lights
        lr_main = next(lt for lt in snap.lights if lt.id == "light.living_room_main")
        assert lr_main.is_on is True
        assert lr_main.brightness_pct == 50
        assert lr_main.color_temp_k == 3000
        lr_lamp = next(lt for lt in snap.lights if lt.id == "light.living_room_floor_lamp")
        assert lr_lamp.brightness_pct == 100
        assert lr_lamp.color_temp_k == 2703  # 1_000_000 / 370

        # 4. Media players with group_members and 0.0 volume preservation
        lr_sonos = next(m for m in snap.media_players if m.id == "media_player.living_room_sonos")
        k_sonos = next(m for m in snap.media_players if m.id == "media_player.kitchen_sonos")
        office_sp = next(m for m in snap.media_players if m.id == "media_player.office_speaker")
        assert lr_sonos.volume_pct == 45
        assert lr_sonos.group_leader_id == "media_player.living_room_sonos"
        assert lr_sonos.group_members == [
            "media_player.living_room_sonos",
            "media_player.kitchen_sonos",
        ]
        assert k_sonos.group_leader_id == "media_player.living_room_sonos"
        assert office_sp.group_leader_id is None
        assert office_sp.group_members == []
        assert office_sp.volume_pct == 0

        # 5. Appliances (native + smart-plug fallback)
        washer = next(a for a in snap.appliances if a.id == "washer")
        dryer = next(a for a in snap.appliances if a.id == "dryer")
        assert washer.status == "running"
        assert washer.phase == "Rinse"
        assert washer.cycle_name == "Heavy Duty"
        assert washer.remaining_minutes == 22
        assert dryer.status == "running"  # inferred from 2150W >= 20W threshold

        # 6. Network (masked IP + live probe latency average)
        assert snap.network.public_ip_masked == "•••.•••.100.77"
        assert "198.51" not in snap.network.public_ip_masked
        assert snap.network.download_mbps == 940.5
        assert snap.network.upload_mbps == 880.2
        assert snap.network.latency_ms == 9.0
        assert snap.network.connected_clients == 38
        assert snap.network.dns_blocked_pct == 19.2

        # 7. Devices (locks, covers, plugs)
        lock = next(d for d in snap.devices if d.id == "lock.front_door")
        cover = next(d for d in snap.devices if d.id == "cover.main_garage_door")
        espresso = next(d for d in snap.devices if d.id == "switch.espresso_machine_plug")
        monitors = next(d for d in snap.devices if d.id == "switch.office_monitor_plug")
        assert lock.state == "locked" and lock.requires_confirm is True and lock.battery_pct == 18
        assert cover.state == "closed" and cover.requires_confirm is True
        assert espresso.state == "on" and espresso.power_w == 125.0
        assert monitors.online is False

        # 8. Watchdog alerts (low battery on lock & security sensor + offline device)
        alert_ids = {a.id for a in snap.alerts}
        assert "alert_battery_lock.front_door" in alert_ids
        assert "alert_battery_binary_sensor.front_door_contact" in alert_ids
        assert "alert_offline_switch.office_monitor_plug" in alert_ids
        assert "alert_ha_disconnected" not in alert_ids

    def test_disconnected_and_appliance_done_alerts(self) -> None:
        client = _make_ha_client()
        client._connected = False
        client._states = {"sensor.washer_run_state": {"state": "complete"}}

        snap = client.snapshot()
        alert_ids = {a.id for a in snap.alerts}
        assert "alert_ha_disconnected" in alert_ids
        assert "alert_app_done_washer" in alert_ids


class TestHaTokenNonLeakage:
    def test_repr_never_exposes_token(self) -> None:
        client = _make_ha_client()
        assert SECRET_TOKEN not in repr(client)
        assert "SUPER_SECRET" not in repr(client)

    @pytest.mark.asyncio
    async def test_rest_error_never_logs_or_returns_token(
        self,
        caplog: pytest.LogCaptureFixture,
    ) -> None:
        client = _make_ha_client()
        caplog.set_level(logging.DEBUG)

        mock_request = httpx.Request("POST", "http://homeassistant.local:8123/api/services/light/turn_on")
        mock_response = httpx.Response(401, request=mock_request)

        with patch("httpx.AsyncClient.post", new_callable=AsyncMock) as mock_post:
            mock_post.return_value = mock_response
            res = await client.call_service("light", "turn_on", {"entity_id": "light.living_room_main"})

        assert res.ok is False
        assert SECRET_TOKEN not in res.message
        assert "SUPER_SECRET" not in res.message
        assert SECRET_TOKEN not in caplog.text
        assert "SUPER_SECRET" not in caplog.text

    @pytest.mark.asyncio
    async def test_ws_connection_failure_never_logs_token(
        self,
        caplog: pytest.LogCaptureFixture,
    ) -> None:
        client = _make_ha_client()
        caplog.set_level(logging.DEBUG)

        def _failing_connect(*args: Any, **kwargs: Any) -> Any:
            client._stop_event.set()
            raise ConnectionError("Refused connection to Home Assistant")

        with patch("backend.ha_client.websockets.connect", side_effect=_failing_connect):
            await client.run_forever()

        assert SECRET_TOKEN not in caplog.text
        assert "SUPER_SECRET" not in caplog.text
