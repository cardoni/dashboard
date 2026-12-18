"""Unit tests for HomeAssistantClient entity normalization and HA_TOKEN non-leakage."""

from __future__ import annotations

import asyncio
import json
import logging
from datetime import UTC, datetime, timedelta
from typing import Any
from unittest.mock import AsyncMock, patch

import httpx
import pytest
import websockets
from pydantic import ValidationError

from backend.config import Settings
from backend.ha_client import HomeAssistantClient, mapped_ids
from backend.models import (
    LightCommand,
    MediaCommand,
    ProbeTarget,
    RoomLightsCommand,
    ThermostatCommand,
)

SECRET_TOKEN = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.SUPER_SECRET_HA_TOKEN_DO_NOT_LOG.sig123"


def _make_ha_client(token: str = SECRET_TOKEN) -> HomeAssistantClient:
    settings = Settings(
        _env_file=None,
        dashboard_mode="ha",
        ha_url="http://127.0.0.1:8123",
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
        front_contact = next(
            s for s in snap.security.sensors if s.id == "binary_sensor.front_door_contact"
        )
        assert front_contact.state == "open"
        assert front_contact.battery_pct == 15
        motion = next(
            s for s in snap.security.sensors if s.id == "binary_sensor.living_room_motion"
        )
        assert motion.state == "detected"
        doorbell = next(c for c in snap.security.cameras if c.id == "camera.front_doorbell")
        assert doorbell.status == "recording"
        assert doorbell.battery_pct == 88

        # 2. Climate
        main_t = next(
            t for t in snap.climate.thermostats if t.id == "climate.main_floor_thermostat"
        )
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

        mock_request = httpx.Request(
            "POST", "http://homeassistant.local:8123/api/services/light/turn_on"
        )
        mock_response = httpx.Response(401, request=mock_request)

        with patch("httpx.AsyncClient.post", new_callable=AsyncMock) as mock_post:
            mock_post.return_value = mock_response
            res = await client.call_service(
                "light", "turn_on", {"entity_id": "light.living_room_main"}
            )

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


class TestLiveControls:
    @pytest.fixture
    def live(self):
        client = _make_ha_client()
        client._connected = True
        client._states = _mock_ha_states()
        client._send_ws_command = AsyncMock(return_value={"success": True})
        return client

    def test_missing_states_never_claim_safe_or_idle(self):
        snapshot = _make_ha_client().snapshot()
        assert snapshot.security.state == "unavailable"
        assert snapshot.security.last_changed is None
        assert not snapshot.climate.thermostats and not snapshot.climate.room_sensors
        assert all(lt.online is False for lt in snapshot.lights)
        assert all(lt.online is False for lt in snapshot.scenes)
        assert all(a.status == "unavailable" and a.door_open is None for a in snapshot.appliances)
        assert snapshot.network.wan_online is None and snapshot.network.uptime_pct_24h is None
        assert snapshot.network.download_mbps is None
        assert all(not room.occupancy for room in snapshot.rooms)

    def test_hue_minimum_brightness_is_distinct_from_off(self, live):
        state = live.states["light.living_room_main"]
        state["attributes"]["brightness"] = 1
        lamp = live.snapshot().lights[0]
        assert lamp.is_on and lamp.brightness_pct == 1
        state["state"] = "off"
        lamp = live.snapshot().lights[0]
        assert not lamp.is_on and lamp.brightness_pct == 0

    async def test_hue_power_kelvin_and_scope(self, live):
        eid = "light.living_room_main"
        live.states[eid]["attributes"].update(
            supported_color_modes=["color_temp", "xy"],
            min_color_temp_kelvin=1800,
            max_color_temp_kelvin=5000,
        )
        live.states["light.extra"] = {"state": "on"}
        lamp = live.snapshot().lights[0]
        assert lamp.supports_color_temp and lamp.min_kelvin == 1800 and lamp.max_kelvin == 5000
        assert not (await live.control_light("light.extra", LightCommand(is_on=False))).ok
        assert not (await live.control_light(eid, LightCommand(color_temp_k=6000))).ok
        assert not (
            await live.control_light("light.kitchen_pendants", LightCommand(brightness_pct=75))
        ).ok
        assert not (await live.control_light(eid, LightCommand())).ok
        live._send_ws_command.assert_not_awaited()
        assert (
            await live.control_light(eid, LightCommand(brightness_pct=25, color_temp_k=1850))
        ).ok
        req = live._send_ws_command.await_args.args[0]
        assert req["service_data"] == {"color_temp_kelvin": 1850, "brightness_pct": 25}
        assert req["target"] == {"entity_id": eid}
        room = await live.control_room_lights("living_room", RoomLightsCommand(is_on=False))
        assert room.ok and "Living Room" in room.message and "2 lights" in room.message
        assert set(live._send_ws_command.await_args.args[0]["target"]["entity_id"]) == {
            "light.living_room_main",
            "light.living_room_floor_lamp",
        }
        live._home_config["lights"] = []
        assert not (await live.all_lights_off()).ok
        assert not (await live.activate_scene("scene.unlisted")).ok
        live.states["scene.goodnight"] = {"state": "unknown"}
        scene = await live.activate_scene("scene.goodnight")
        assert scene.ok and "Goodnight" in scene.message

    async def test_hue_groups_never_expand_commands_outside_the_fixture_list(self, live):
        eid = "light.living_room_main"
        old_group = "light.old_room"
        zone = "light.downstairs"
        unlisted = "light.not_authorized"
        live._home_config["light_zones"] = [{"entity_id": zone, "name": "Downstairs"}]
        live._home_config["lights"].append({"entity_id": old_group, "room_id": "living_room"})
        live._mapped = mapped_ids(live._home_config)
        for group in (zone, old_group):
            live.states[group] = {
                "state": "on",
                "attributes": {"entity_id": [eid, unlisted, eid, old_group]},
            }
            assert not (await live.control_light(group, LightCommand(is_on=False))).ok
            assert not (await live.call_service("light", "turn_off", {"entity_id": group})).ok
        snap = live.snapshot()
        assert old_group not in {lt.id for lt in snap.lights}
        assert snap.light_zones[0].light_ids == [eid]
        result = await live.control_room_lights("zone:" + zone, RoomLightsCommand(is_on=False))
        assert result.ok and "Downstairs" in result.message
        assert live._send_ws_command.await_args.args[0]["target"]["entity_id"] == [eid]
        await live.all_lights_off()
        targets = live._send_ws_command.await_args.args[0]["target"]["entity_id"]
        assert len(targets) == len(set(targets)) and set(targets).isdisjoint(
            {zone, old_group, unlisted}
        )

    async def test_hue_rgb_requires_color_capability_and_preserves_active_mode(self, live):
        rgb = (255, 78, 91)
        eid = "light.living_room_main"
        attrs = live.states[eid]["attributes"]
        attrs.update(
            supported_color_modes=["xy", "color_temp"], color_mode="color_temp", rgb_color=list(rgb)
        )
        white = live.snapshot().lights[0]
        assert white.supports_color and white.rgb_color is None and white.color_temp_k == 3000
        attrs["color_mode"] = "xy"
        color = live.snapshot().lights[0]
        assert color.rgb_color == rgb and color.color_temp_k is None
        assert not (
            await live.control_light("light.kitchen_pendants", LightCommand(rgb_color=rgb))
        ).ok
        live._send_ws_command.assert_not_awaited()
        result = await live.control_light(eid, LightCommand(rgb_color=rgb))
        assert result.ok and "Living Room Ceiling" in result.message
        assert live._send_ws_command.await_args.args[0]["service_data"] == {"rgb_color": list(rgb)}
        with pytest.raises(ValidationError):
            LightCommand(rgb_color=rgb, color_temp_k=3000)
        for value in ([256, 0, 0], [1, 2], [True, 2, 3], [1, -2, 3]):
            with pytest.raises(ValidationError):
                LightCommand(rgb_color=value)

    def test_outdoor_weather_uses_sensor_or_available_weather_attributes(self, live):
        weather = live.states["weather.home"]
        weather["attributes"] = {"temperature": 0, "temperature_unit": "°C"}
        assert live.snapshot().climate.outdoor_temp_f == 61.5
        live.states["sensor.outdoor_temperature"]["state"] = "unknown"
        assert live.snapshot().climate.outdoor_temp_f == 32
        weather["state"] = "unavailable"
        assert live.snapshot().climate.outdoor_temp_f is None

    async def test_lg_cycle_and_buttons(self, live):
        cfg = live._home_config["appliances"][0]
        cfg.update(
            start_entity="button.washer_start",
            pause_entity="button.washer_pause",
            remote_start_entity="binary_sensor.washer_remote_start",
        )
        live._mapped = mapped_ids(live._home_config)
        for key in ("start_entity", "pause_entity"):
            live.states[cfg[key]] = {"state": "unknown"}
        native = live.states[cfg["state_entity"]]
        native["state"] = "rinsing"
        live.states[cfg["remaining_time_entity"]]["state"] = (
            datetime.now(UTC) + timedelta(minutes=35)
        ).isoformat()
        live.states[cfg["total_time_entity"]] = {
            "state": "70",
            "attributes": {"unit_of_measurement": "min"},
        }
        assert not (await live.control_appliance("washer", "pause")).ok
        live.states[cfg["remote_start_entity"]] = {"state": "on"}
        washer = live.snapshot().appliances[0]
        assert washer.progress_pct == 50 and washer.remaining_minutes == 35
        assert washer.phase == "Rinsing" and washer.supported_actions == ["pause"]
        assert not (await live.control_appliance("washer", "start")).ok
        assert (await live.control_appliance("washer", "pause")).ok
        call = live._send_ws_command.await_args.args[0]
        assert call["domain"] == "button" and call["service"] == "press"
        assert call["target"] == {"entity_id": "button.washer_pause"}
        native["state"] = "paused"
        live.states[cfg["remote_start_entity"]] = {"state": "off"}
        assert not (await live.control_appliance("washer", "resume")).ok
        live.states[cfg["remote_start_entity"]] = {"state": "on"}
        assert (await live.control_appliance("washer", "resume")).ok
        cfg["door_entity"] = "binary_sensor.washer_door"
        native["state"] = "standby"
        assert not (await live.control_appliance("washer", "start")).ok
        live.states[cfg["door_entity"]] = {"state": "on"}
        assert not (await live.control_appliance("washer", "start")).ok
        live.states[cfg["door_entity"]] = {"state": "off"}
        assert (await live.control_appliance("washer", "start")).ok
        assert live._send_ws_command.await_args.args[0]["target"] == {
            "entity_id": "button.washer_start"
        }
        native.update(state="running_end", last_changed=datetime.now(UTC).isoformat())
        assert live.snapshot().appliances[0].status == "done"
        assert any(a.id == "alert_app_done_washer" for a in live.snapshot().alerts)
        assert (await live.control_appliance("washer", "acknowledge")).ok
        assert not any(a.id == "alert_app_done_washer" for a in live.snapshot().alerts)
        assert not (await live.control_appliance("washer", "reset")).ok
        assert live._send_ws_command.await_count == 3

    async def test_appliance_power_fallback_cannot_start(self, live):
        cfg = live._home_config["appliances"][1]
        cfg.update(
            start_entity="button.dryer_start",
            remote_start_entity="binary_sensor.dryer_remote_start",
        )
        live.states[cfg["start_entity"]] = {"state": "unknown"}
        live.states[cfg["remote_start_entity"]] = {"state": "on"}
        live.states[cfg["power_entity"]] = {"state": "0"}
        assert not (await live.control_appliance("dryer", "start")).ok

    async def test_motion_clear_retains_detection_time_and_no_duplicate_events(self, live):
        eid = "binary_sensor.front_doorbell_motion"
        first = datetime.now(UTC)
        for value, changed in (
            ("on", first),
            ("on", first),
            ("off", first + timedelta(seconds=10)),
        ):
            state = {"state": value, "last_changed": changed.isoformat()}
            await live._receive(
                {"type": "event", "event": {"data": {"entity_id": eid, "new_state": state}}}
            )
        snapshot = live.snapshot()
        assert snapshot.security.cameras[0].last_motion == first
        assert len(snapshot.recent_events) == 1
        assert snapshot.recent_events[0].detail == "Motion detected."
        await live._receive(
            {
                "type": "event",
                "event": {"data": {"entity_id": "camera.front_doorbell", "new_state": None}},
            }
        )
        assert live.snapshot().security.cameras[0].status == "offline"

    async def test_polled_activity_is_not_a_push_event_or_always_motion(self, live):
        camera = live._home_config["security"]["cameras"][0]
        eid = "sensor.porch_last_activity"
        camera.update(activity_entity=eid, motion_entity="event.porch_motion")
        live._activity_sources[eid] = camera
        live._mapped = mapped_ids(live._home_config)
        live.states["event.porch_motion"] = {"state": "unavailable"}
        timestamp = datetime.now(UTC) - timedelta(minutes=17)

        async def update(category, at):
            raw = {
                "state": at.isoformat(),
                "attributes": {"category": category, "other": SECRET_TOKEN},
            }
            await live._receive(
                {"type": "event", "event": {"data": {"entity_id": eid, "new_state": raw}}}
            )
            return live.snapshot().security.cameras[0]

        visible = await update("on_demand", timestamp)
        assert visible.last_activity == timestamp and visible.last_motion is None
        assert visible.motion_feed_available is False and visible.activity_kind == "on_demand"
        assert live.snapshot().recent_events[0].timestamp == timestamp
        next_at = timestamp + timedelta(minutes=1)
        visible = await update("motion", next_at)
        assert visible.last_motion == next_at and visible.activity_kind == "motion"
        visible = await update(SECRET_TOKEN, next_at + timedelta(seconds=2))
        assert visible.activity_kind == "activity" and visible.last_motion is None
        assert SECRET_TOKEN not in repr(live.states[eid])
        assert SECRET_TOKEN not in live.snapshot().model_dump_json()
        live.states["event.porch_motion"] = {"state": "unknown"}
        before = len(live.snapshot().recent_events)
        visible = await update("motion", next_at + timedelta(seconds=5))
        assert visible.motion_feed_available is True
        assert len(live.snapshot().recent_events) == before

    async def test_ring_image_and_event_time(self, live):
        eid = "camera.front_doorbell"
        cfg = live._home_config["security"]["cameras"][0]
        cfg["provider"] = "ring"
        cfg["motion_entity"] = "event.porch_motion"
        timestamp = datetime.now(UTC)
        live.states["event.porch_motion"] = {"state": timestamp.isoformat()}
        await live._receive(
            {
                "type": "event",
                "event": {
                    "data": {
                        "entity_id": eid,
                        "new_state": {
                            "state": "recording",
                            "attributes": {
                                "access_token": SECRET_TOKEN,
                                "entity_picture": SECRET_TOKEN,
                                "video_url": SECRET_TOKEN,
                            },
                        },
                    }
                },
            }
        )
        assert SECRET_TOKEN not in repr(live.states[eid])
        live.states["media_player.living_room_sonos"]["attributes"]["entity_picture"] = SECRET_TOKEN
        snapshot = live.snapshot()
        assert SECRET_TOKEN not in snapshot.model_dump_json()
        camera = snapshot.security.cameras[0]
        assert camera.last_motion == timestamp
        assert camera.snapshot_source == "ring_recording"
        assert camera.snapshot_url == "/api/cameras/camera.front_doorbell/snapshot"
        with patch.object(live, "_get_bytes", new_callable=AsyncMock) as download:
            live.states["camera.other"] = {"state": "recording"}
            for unsafe in ("camera.other", "../../secret", eid + "?token=x"):
                assert await live.camera_snapshot(unsafe) is None
            download.assert_not_awaited()
            download.return_value = (b"<html>", "image/jpeg")
            assert await live.camera_snapshot(eid) is None
            download.return_value = (b"\xff\xd8\xff\x00", "image/jpeg")
            assert await live.camera_snapshot(eid) == download.return_value
            assert download.await_args.args[0] == "camera_proxy/camera.front_doorbell"

    async def test_camera_preview_tracks_availability(self, live):
        cfg = live._home_config["security"]["cameras"][0]
        eid = cfg["entity_id"]

        async def update(state, **attrs):
            raw = {"state": state, "attributes": attrs}
            await live._receive(
                {"type": "event", "event": {"data": {"entity_id": eid, "new_state": raw}}}
            )
            assert SECRET_TOKEN not in repr(live.states[eid])
            return live.snapshot().security.cameras[0]

        with patch.object(live, "_get_bytes", new_callable=AsyncMock) as download:
            cfg["provider"] = "ring"
            camera = await update("idle")
            assert camera.status == "online" and camera.snapshot_url is None
            assert camera.snapshot_source == "ring_recording"
            assert await live.camera_snapshot(eid) is None

            # Existing mappings can lack a provider. An ID alone cannot supply a frame.
            del cfg["provider"]
            camera = await update("idle", last_video_id=SECRET_TOKEN, video_url=None)
            assert camera.snapshot_source == "ring_recording" and camera.snapshot_url is None
            assert await live.camera_snapshot(eid) is None
            camera = await update("off", last_video_id=SECRET_TOKEN, video_url=SECRET_TOKEN)
            assert camera.status == "offline" and camera.snapshot_url is None
            assert await live.camera_snapshot(eid) is None
            camera = await update("off")
            assert camera.status == "offline" and camera.snapshot_url is None
            assert await live.camera_snapshot(eid) is None
            download.assert_not_awaited()

            camera = await update("idle")
            assert camera.snapshot_source == "camera" and camera.snapshot_url
            download.return_value = (b"\xff\xd8\xff\x00", "image/jpeg")
            assert await live.camera_snapshot(eid) == download.return_value

            async def switch_off(*args):
                await update("off")
                return download.return_value

            download.side_effect = switch_off
            assert await live.camera_snapshot(eid) is None

    async def test_camera_transport_headers_redirects_and_bounds(self, live):
        def handler(request):
            assert request.headers["Authorization"] == f"Bearer {SECRET_TOKEN}"
            if request.url.path.endswith("redirect"):
                return httpx.Response(302, headers={"Location": "https://example.invalid"})
            return httpx.Response(200, headers={"Content-Type": "image/jpeg"}, content=b"12345")

        transport = httpx.MockTransport(handler)
        make_client = httpx.AsyncClient
        with patch(
            "backend.ha_client.httpx.AsyncClient",
            side_effect=lambda **kw: make_client(transport=transport, **kw),
        ):
            assert not await live._get_bytes("redirect", {"image/jpeg"}, 20)
            assert not await live._get_bytes("still", {"image/jpeg"}, 4)
            assert not await live._get_bytes("still", {"image/png"}, 6)
            assert await live._get_bytes("still", {"image/jpeg"}, 6) == (b"12345", "image/jpeg")

    async def test_climate_live_options_steps_and_absent_reading(self, live):
        eid = "climate.main_floor_thermostat"
        attrs = {
            "temperature_unit": "°C",
            "min_temp": 15,
            "max_temp": 30,
            "temperature": 20,
            "target_temp_step": 0.5,
            "hvac_action": "drying",
            "hvac_modes": ["dry", "cool"],
            "fan_modes": ["Auto", "High", "High", "\n", "x" * 65],
            "preset_modes": ["Comfort", "Eco+"],
            "fan_mode": "High",
            "preset_mode": "Eco+",
            "supported_features": 1 | 8 | 16,
        }
        await live._receive(
            {
                "type": "event",
                "event": {
                    "data": {"entity_id": eid, "new_state": {"state": "dry", "attributes": attrs}}
                },
            }
        )
        zone = live.snapshot().climate.thermostats[0]
        assert zone.current_temp_f is None and zone.online and zone.hvac_action == "drying"
        assert zone.hvac_mode == "dry" and zone.hvac_modes == ["dry", "cool"]
        assert zone.fan_modes == ["Auto", "High"] and zone.preset_modes == ["Comfort", "Eco+"]
        assert zone.target_temp_step_f == 0.9 and zone.target_temp_f == 68
        assert not (await live.control_thermostat(eid, ThermostatCommand(target_temp_f=68.5))).ok
        assert not (await live.control_thermostat(eid, ThermostatCommand(preset_mode="away"))).ok
        live._send_ws_command.assert_not_awaited()
        cmd = ThermostatCommand(target_temp_f=68.9, preset_mode="Eco+", fan_mode="high")
        assert (await live.control_thermostat(eid, cmd)).ok
        assert [req.args[0]["service_data"] for req in live._send_ws_command.await_args_list] == [
            {"preset_mode": "Eco+"},
            {"fan_mode": "High"},
            {"temperature": 20.5},
        ]
        live.states[eid]["attributes"]["supported_features"] = 0
        zone = live.snapshot().climate.thermostats[0]
        assert zone.target_temp_f is None and not zone.fan_modes and not zone.preset_modes
        assert not (await live.control_thermostat(eid, cmd)).ok
        live.states[eid]["state"] = "unavailable"
        zone = live.snapshot().climate.thermostats[0]
        assert not zone.online and zone.hvac_mode is None and zone.hvac_modes == []
        assert not (await live.control_thermostat(eid, ThermostatCommand(hvac_mode="cool"))).ok
        assert live._send_ws_command.await_count == 3

    async def test_climate_units_range_history(self, live):
        eid = "climate.main_floor_thermostat"
        live._temperature_unit = "°C"
        attrs = live.states[eid]["attributes"]
        attrs.update(
            current_temperature=20,
            temperature=None,
            min_temp=15,
            max_temp=25,
            target_temp_low=18,
            target_temp_high=21,
            fan_modes=["Auto", "On"],
        )
        thermostat = live.snapshot().climate.thermostats[0]
        assert thermostat.current_temp_f == 68 and thermostat.target_temp_f is None
        assert thermostat.min_temp_f == 59 and thermostat.max_temp_f == 77
        assert not (await live.control_thermostat(eid, ThermostatCommand(target_temp_f=75))).ok
        assert not (await live.control_thermostat(eid, ThermostatCommand(target_temp_low_f=70))).ok
        assert not (await live.control_thermostat(eid, ThermostatCommand(fan_mode="circulate"))).ok
        assert (
            await live.control_thermostat(
                eid, ThermostatCommand(target_temp_low_f=68, target_temp_high_f=77)
            )
        ).ok
        assert live._send_ws_command.await_args.args[0]["service_data"] == {
            "target_temp_low": 20,
            "target_temp_high": 25,
        }
        history = [
            [
                {
                    "entity_id": eid,
                    "last_changed": datetime.now(UTC).isoformat(),
                    "attributes": {"current_temperature": 15},
                }
            ]
        ]
        with patch.object(live, "_get_bytes", new_callable=AsyncMock) as download:
            download.return_value = (json.dumps(history).encode(), "application/json")
            await live._refresh_history([eid])
        assert live.snapshot().climate.thermostats[0].history_24h[0].value == 59

    async def test_climate_history_expires_and_replaces_omitted_series(self, live):
        thermostat = "climate.main_floor_thermostat"
        sensor = "sensor.living_room_temperature"
        ids = [thermostat, sensor]
        stamp = datetime.now(UTC).isoformat()
        history = [
            [
                {
                    "entity_id": thermostat,
                    "last_updated": stamp,
                    "attributes": {"current_temperature": 71},
                }
            ],
            [{"entity_id": sensor, "last_updated": stamp, "state": "72"}],
        ]
        with patch.object(live, "_get_bytes", new_callable=AsyncMock) as download:
            download.return_value = (json.dumps(history).encode(), "application/json")
            await live._refresh_history(ids)
            climate = live.snapshot().climate
            assert climate.thermostats[0].history_24h[0].value == 71
            assert climate.room_sensors[0].history_24h[0].value == 72

            # During a Recorder outage retain only points inside the rolling window.
            live._history[sensor][0].timestamp -= timedelta(days=1)
            download.return_value = None
            await live._refresh_history(ids)
            climate = live.snapshot().climate
            assert climate.thermostats[0].history_24h and not climate.room_sensors[0].history_24h

            download.return_value = (json.dumps(history[1:]).encode(), "application/json")
            await live._refresh_history(ids)
            climate = live.snapshot().climate
            assert not climate.thermostats[0].history_24h and climate.room_sensors[0].history_24h
            download.return_value = (b"[]", "application/json")
            await live._refresh_history(ids)
            assert not live.snapshot().climate.room_sensors[0].history_24h

    async def test_sonos_membership_deltas_and_partial_groups(self, live):
        leader = "media_player.living_room_sonos"
        follower = "media_player.kitchen_sonos"
        new = "media_player.office_speaker"
        for eid in (leader, follower, new):
            live.states[eid]["attributes"]["supported_features"] = 524288
        assert not (await live.set_group(leader, [new])).ok  # Different provider.
        live._send_ws_command.assert_not_awaited()
        office = next(
            item for item in live._home_config["media_players"] if item["entity_id"] == new
        )
        office.update(ecosystem="sonos")
        assert (await live.set_group(leader, [leader, new, new])).ok
        leave, join = [req.args[0] for req in live._send_ws_command.await_args_list]
        assert leave["service"] == "unjoin" and leave["target"] == {"entity_id": [follower]}
        assert join["service"] == "join" and join["target"] == {"entity_id": leader}
        assert join["service_data"] == {"group_members": [new]}

        # A hidden coordinator may never be replaced by its first visible follower.
        members = ["media_player.unlisted", leader, follower]
        for eid in (leader, follower):
            live.states[eid]["attributes"]["group_members"] = members
        snap = live.snapshot()
        assert members[0] not in snap.model_dump_json()
        for player in snap.media_players[:2]:
            assert player.group_read_only and not player.supports_grouping
            assert player.group_leader_id is None and not player.group_members
        assert not (await live.set_group(leader, [new])).ok
        assert not (await live.set_group(new, [leader, follower])).ok
        assert live._send_ws_command.await_count == 2

    async def test_generic_players_require_matching_platform_and_live_features(self, live):
        leader, member = live._home_config["media_players"][:2]
        for cfg, platform in ((leader, "platform_a"), (member, "platform_b")):
            cfg.update(ecosystem="generic", grouping_platform=platform)
            cfg.pop("supports_grouping")
            live.states[cfg["entity_id"]]["attributes"] = {"supported_features": 524288}
        eid = leader["entity_id"]
        mid = member["entity_id"]
        assert not (await live.set_group(eid, [mid])).ok
        member["grouping_platform"] = "platform_a"
        live.states[mid]["attributes"]["supported_features"] = 4
        assert not (await live.set_group(eid, [mid])).ok
        live._send_ws_command.assert_not_awaited()
        live.states[mid]["attributes"]["supported_features"] |= 524288
        assert (await live.set_group(eid, [mid])).ok
        live._send_ws_command.assert_awaited_once()

    async def test_media_devices_and_speedtest(self, live):
        leader = "media_player.living_room_sonos"
        member = "media_player.kitchen_sonos"
        for eid in (leader, member):
            live.states[eid]["attributes"]["supported_features"] = 524288 | 4 | 2048
        assert not (await live.control_media(leader, MediaCommand(action="pause"))).ok
        assert not (
            await live.control_media(leader, MediaCommand(action="select_source", source="unknown"))
        ).ok
        assert not (await live.set_group(leader, ["media_player.unlisted"])).ok
        assert not (await live.control_device("lock.front_door", "turn_off")).ok
        assert not (await live.control_device("cover.main_garage_door", "toggle")).ok
        assert not (await live.control_device("switch.espresso_machine_plug", "open")).ok
        live._send_ws_command.assert_not_awaited()
        assert (await live.set_group(leader, [member])).ok
        assert (
            await live.control_media(leader, MediaCommand(action="set_volume", volume_pct=0))
        ).ok
        assert (await live.control_device("cover.main_garage_door", "close")).ok
        assert (await live.run_speedtest()).ok
        call = live._send_ws_command.await_args.args[0]
        assert call["domain"] == "homeassistant" and call["service"] == "update_entity"
        assert call["target"] == {"entity_id": "sensor.speedtest_download"}

    async def test_no_replay_or_error_leak(self, live):
        live._send_ws_command.side_effect = TimeoutError()
        with patch.object(httpx.AsyncClient, "post", new_callable=AsyncMock) as post:
            assert not (await live.control_device("switch.espresso_machine_plug", "toggle")).ok
            post.assert_not_awaited()
        live._send_ws_command.assert_awaited_once()
        live._send_ws_command.side_effect = None
        live._settings.ha_alarm_code = "098123"
        live._send_ws_command.return_value = {
            "success": False,
            "error": {"message": SECRET_TOKEN + "098123"},
        }
        failed = await live.set_alarm("disarm")
        assert (
            not failed.ok and SECRET_TOKEN not in failed.message and "098123" not in failed.message
        )
        assert live._send_ws_command.await_args.args[0]["service_data"] == {"code": "098123"}


async def test_ws_hydration_ack_removal_and_disconnect():
    """Run the real HA transport against a throwaway localhost WebSocket peer."""
    ready = asyncio.Event()
    disconnected = asyncio.Event()
    target = "light.living_room_main"
    requests = []

    async def handler(ws):
        await ws.send(json.dumps({"type": "auth_required"}))
        assert json.loads(await ws.recv()) == {"type": "auth", "access_token": SECRET_TOKEN}
        await ws.send(json.dumps({"type": "auth_ok"}))
        async for frame in ws:
            msg = json.loads(frame)
            kind = msg["type"]
            requests.append(kind)
            payload = {
                "get_config": {"unit_system": {"temperature": "°F"}},
                "get_states": [
                    {"entity_id": target, "state": "off"},
                    {"entity_id": "camera.secret", "state": "idle"},
                ],
            }.get(kind)
            await ws.send(
                json.dumps({"type": "result", "id": msg["id"], "success": True, "result": payload})
            )
            if kind == "call_service":
                await ws.send(
                    json.dumps(
                        {
                            "type": "event",
                            "event": {"data": {"entity_id": target, "new_state": None}},
                        }
                    )
                )
                break

    async def changed():
        (ready if client.connected else disconnected).set()

    async with websockets.serve(handler, "127.0.0.1", 0) as server:
        url = f"http://127.0.0.1:{server.sockets[0].getsockname()[1]}"
        client = HomeAssistantClient(
            Settings(
                _env_file=None,
                ha_url=url,
                ha_token=SECRET_TOKEN,
                home_config_path="config/home.example.yaml",
            ),
            changed,
        )
        client._home_config["climate"] = {}
        task = asyncio.create_task(client.run_forever())
        try:
            async with asyncio.timeout(4):
                await ready.wait()
                assert set(client.states) == {target}
                assert (await client.control_light(target, LightCommand(is_on=True))).ok
                await disconnected.wait()
            assert not client.connected and not client.states
            assert requests == ["get_config", "subscribe_events", "get_states", "call_service"]
        finally:
            await client.stop()
            await task
