"""Unit tests covering all 8 smart-home domains in HomeSimulator."""

from __future__ import annotations

from backend.models import (
    LightCommand,
    MediaCommand,
    ProbeTarget,
    RoomLightsCommand,
    ThermostatCommand,
)
from backend.simulator import HomeSimulator


class TestRoomsDomain:
    def test_rooms_summary_reflects_lights_climate_and_media(self) -> None:
        sim = HomeSimulator(seed=42)
        snap = sim.snapshot()
        assert len(snap.rooms) == 6
        living = next(r for r in snap.rooms if r.id == "living_room")
        assert living.lights_total == 2
        assert living.lights_on == 2
        assert living.media_playing is True
        assert living.occupancy is True
        assert living.temperature_f is not None

        # Turning off living room lights updates room summary
        sim.control_room_lights("living_room", RoomLightsCommand(is_on=False))
        snap2 = sim.snapshot()
        living2 = next(r for r in snap2.rooms if r.id == "living_room")
        assert living2.lights_on == 0


class TestSecurityDomain:
    def test_ring_alarm_transitions_and_alerts(self) -> None:
        sim = HomeSimulator(seed=42)
        assert sim.security.state == "armed_home"

        res = sim.set_alarm("disarm", actor="tester")
        assert res.ok is True
        assert sim.security.state == "disarmed"
        assert sim.security.changed_by == "tester"
        assert any(a.id == "alert_alarm_disarmed" for a in sim.snapshot().alerts)

        res_away = sim.set_alarm("arm_away")
        assert res_away.ok is True
        assert sim.security.state == "armed_away"
        assert not any(a.id == "alert_alarm_disarmed" for a in sim.snapshot().alerts)

        res_home = sim.set_alarm("arm_home")
        assert res_home.ok is True
        assert sim.security.state == "armed_home"

        bad = sim.set_alarm("invalid_mode")
        assert bad.ok is False


class TestClimateDomain:
    def test_thermostat_target_mode_preset_and_clamping(self) -> None:
        sim = HomeSimulator(seed=42)

        res = sim.control_thermostat(
            "thermostat_main",
            ThermostatCommand(target_temp_f=75.0, hvac_mode="heat", fan_mode="on"),
        )
        assert res.ok is True
        main_t = next(t for t in sim.climate.thermostats if t.id == "thermostat_main")
        assert main_t.target_temp_f == 75.0
        assert main_t.hvac_mode == "heat"
        assert main_t.hvac_action == "heating"
        assert main_t.fan_mode == "on"

        # Temperature drift during ticks moves toward heating target
        before_temp = main_t.current_temp_f
        for _ in range(5):
            sim.tick()
        assert main_t.current_temp_f > before_temp

        # Clamping to max_temp_f
        sim.control_thermostat("thermostat_main", ThermostatCommand(target_temp_f=120.0))
        assert main_t.target_temp_f == main_t.max_temp_f

        # Eco preset adjusts target to 67.0
        sim.control_thermostat("thermostat_main", ThermostatCommand(preset_mode="eco"))
        assert main_t.preset_mode == "eco"
        assert main_t.target_temp_f == 67.0

        # Unknown thermostat
        missing = sim.control_thermostat("thermostat_unknown", ThermostatCommand(target_temp_f=70.0))
        assert missing.ok is False


class TestLightsAndScenesDomain:
    def test_individual_room_scenes_and_all_off(self) -> None:
        sim = HomeSimulator(seed=42)

        res = sim.control_light(
            "light_living_overhead",
            LightCommand(is_on=True, brightness_pct=50, color_temp_k=3000),
        )
        assert res.ok is True
        light = next(lt for lt in sim.lights if lt.id == "light_living_overhead")
        assert light.is_on is True
        assert light.brightness_pct == 50
        assert light.color_temp_k == 3000
        assert (light.power_w or 0.0) > 0.0

        # Scene activation
        scene_res = sim.activate_scene("scene_movie_night")
        assert scene_res.ok is True
        lamp = next(lt for lt in sim.lights if lt.id == "light_living_lamp")
        kitchen = next(lt for lt in sim.lights if lt.id == "light_kitchen_island")
        assert lamp.is_on is True and lamp.brightness_pct == 25
        assert kitchen.is_on is False and kitchen.power_w == 0.0

        # Goodnight scene
        assert sim.activate_scene("scene_goodnight").ok is True
        nightstand = next(lt for lt in sim.lights if lt.id == "light_bedroom_nightstand")
        assert nightstand.is_on is True
        assert sum(1 for lt in sim.lights if lt.is_on) == 1

        # All lights off
        all_off = sim.all_lights_off()
        assert all_off.ok is True
        assert all(not lt.is_on and lt.power_w == 0.0 for lt in sim.lights)

        # Missing entities
        assert sim.control_light("light_missing", LightCommand(is_on=True)).ok is False
        assert sim.control_room_lights("room_missing", RoomLightsCommand(is_on=True)).ok is False
        assert sim.activate_scene("scene_missing").ok is False


class TestMultiRoomMediaDomain:
    def test_grouping_join_unjoin_and_playback_sync(self) -> None:
        sim = HomeSimulator(seed=42)

        # Join a 3rd speaker (patio) into Living Room + Kitchen group
        res = sim.set_group(
            "media_living_sonos",
            ["media_kitchen_sonos", "media_patio_sonos"],
        )
        assert res.ok is True
        living = next(p for p in sim.media_players if p.id == "media_living_sonos")
        kitchen = next(p for p in sim.media_players if p.id == "media_kitchen_sonos")
        patio = next(p for p in sim.media_players if p.id == "media_patio_sonos")

        expected_members = ["media_living_sonos", "media_kitchen_sonos", "media_patio_sonos"]
        assert living.group_members == expected_members
        assert patio.group_leader_id == "media_living_sonos"
        assert patio.state == living.state == "playing"
        assert patio.media_title == living.media_title

        # Controlling playback via follower syncs entire group
        next_res = sim.control_media("media_patio_sonos", MediaCommand(action="next"))
        assert next_res.ok is True
        assert living.media_title == kitchen.media_title == patio.media_title
        assert living.media_position_s == kitchen.media_position_s == patio.media_position_s == 0

        # Volume stays independent per speaker
        sim.control_media("media_kitchen_sonos", MediaCommand(action="set_volume", volume_pct=60))
        assert kitchen.volume_pct == 60
        assert living.volume_pct != 60

        # Pause syncs to all members
        sim.control_media("media_living_sonos", MediaCommand(action="pause"))
        assert living.state == kitchen.state == patio.state == "paused"

        # Remove patio from group -> patio becomes ungrouped
        sim.set_group("media_living_sonos", ["media_kitchen_sonos"])
        assert patio.group_leader_id is None
        assert patio.group_members == []

        # Ungroup leader completely
        ungroup = sim.set_group("media_living_sonos", [])
        assert ungroup.ok is True
        assert living.group_leader_id is None
        assert living.group_members == []
        assert kitchen.group_leader_id is None
        assert kitchen.group_members == []

        # Invalid leader
        assert sim.set_group("media_missing", []).ok is False


class TestAppliancesDomain:
    def test_washer_countdown_tick_and_cycle_complete_alert(self) -> None:
        sim = HomeSimulator(seed=42)
        washer = next(a for a in sim.appliances if a.id == "appliance_washer")
        dryer = next(a for a in sim.appliances if a.id == "appliance_dryer")

        # Dryer starts done with an active completion alert
        assert dryer.status == "done"
        assert any(a.id == "alert_app_done_appliance_dryer" for a in sim.snapshot().alerts)

        # Acknowledge dryer clears its done alert
        ack = sim.control_appliance("appliance_dryer", "acknowledge")
        assert ack.ok is True
        assert dryer.status == "idle"
        assert not any(a.id == "alert_app_done_appliance_dryer" for a in sim.snapshot().alerts)

        # Pause and resume washer
        assert sim.control_appliance("appliance_washer", "pause").ok is True
        assert washer.status == "paused"
        assert sim.control_appliance("appliance_washer", "resume").ok is True
        assert washer.status == "running"

        # Set washer near end and tick until completion (4 ticks per simulated minute)
        washer.remaining_minutes = 2
        washer.progress_pct = 96
        for _ in range(10):
            sim.tick()

        assert washer.status == "done"
        assert washer.remaining_minutes == 0
        assert washer.progress_pct == 100
        assert washer.phase == "Complete"
        assert washer.completed_at is not None
        assert any(a.id == "alert_app_done_appliance_washer" for a in sim.snapshot().alerts)


class TestNetworkDomain:
    def test_probes_tick_and_speedtest(self) -> None:
        sim = HomeSimulator(seed=42)
        initial_history_len = len(sim.network.latency_history)

        for _ in range(10):
            sim.tick()
        assert len(sim.network.latency_history) == initial_history_len + 1

        st_res = sim.run_speedtest()
        assert st_res.ok is True
        assert 915.0 <= sim.network.download_mbps <= 968.0
        assert 860.0 <= sim.network.upload_mbps <= 930.0
        assert sim.network.last_speedtest is not None

        # Live probe override in snapshot
        snap = sim.snapshot(
            live_probes=[
                ProbeTarget(name="Cloudflare DNS", host="1.1.1.1", latency_ms=10.0, online=True),
                ProbeTarget(name="Google DNS", host="8.8.8.8", latency_ms=14.0, online=True),
            ]
        )
        assert snap.network.latency_ms == 12.0
        assert len(snap.network.probes) == 2

        # Offline WAN produces critical alert
        sim.network.wan_online = False
        assert any(a.id == "alert_wan_offline" and a.severity == "critical" for a in sim.snapshot().alerts)


class TestIoTDevicesAndWatchdogDomain:
    def test_battery_offline_watchdog_and_device_control(self) -> None:
        sim = HomeSimulator(seed=42)
        alerts = sim.snapshot().alerts
        alert_ids = {a.id for a in alerts}

        # Seeded low-battery sensor (14%) and offline sensor
        assert "alert_battery_sensor_side_gate" in alert_ids
        assert "alert_offline_sensor_attic_leak" in alert_ids

        # Smart plug toggle
        plug_res = sim.control_device("plug_patio", "turn_on")
        assert plug_res.ok is True
        plug = next(d for d in sim.devices if d.id == "plug_patio")
        assert plug.state == "on"
        assert (plug.power_w or 0.0) > 0.0

        # Lock and garage cover state transitions
        assert sim.control_device("lock_front_door", "unlock").ok is True
        assert next(d for d in sim.devices if d.id == "lock_front_door").state == "unlocked"
        assert sim.control_device("cover_garage_door", "open").ok is True
        assert next(d for d in sim.devices if d.id == "cover_garage_door").state == "open"

        # Read-only sensor cannot be controlled
        ro_res = sim.control_device("sensor_side_gate", "toggle")
        assert ro_res.ok is False
