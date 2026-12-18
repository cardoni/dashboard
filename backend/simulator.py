"""Deterministic, live-ticking smart-home simulator for the Cardoni Home Dashboard MVP.

Models all 8 dashboard domains (Rooms, Security & Ring, Climate, Lights & Scenes,
Multi-Room Media, Washer & Dryer Appliances, Network & WAN, and IoT Constellation)
with realistic state transitions, telemetry drift, alerts, and activity events.
"""

from __future__ import annotations

import random
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from backend.models import (
    ActivityEvent,
    Appliance,
    ClimateState,
    CommandResult,
    DashboardAlert,
    DashboardSnapshot,
    HistoryPoint,
    HostHealth,
    IoTDevice,
    LightCommand,
    LightEntity,
    MediaCommand,
    MediaPlayer,
    NetworkStatus,
    ProbeTarget,
    RingSummaryItem,
    RoomClimateSensor,
    RoomLightsCommand,
    RoomSummary,
    SceneEntity,
    SecurityCamera,
    SecuritySensor,
    SecuritySystem,
    Thermostat,
    ThermostatCommand,
)

DEMO_PLAYLIST: list[dict[str, Any]] = [
    {
        "title": "Midnight City (Acoustic Sessions)",
        "artist": "M83",
        "album": "Hurry Up, We're Dreaming",
        "duration_s": 244,
        "artwork_url": None,
    },
    {
        "title": "Golden Hour",
        "artist": "Khruangbin & Leon Bridges",
        "album": "Texas Sun",
        "duration_s": 252,
        "artwork_url": None,
    },
    {
        "title": "Sunset Lover",
        "artist": "Petit Biscuit",
        "album": "Presence",
        "duration_s": 238,
        "artwork_url": None,
    },
    {
        "title": "Electric Feel",
        "artist": "MGMT",
        "album": "Oracular Spectacular",
        "duration_s": 229,
        "artwork_url": None,
    },
]

ROOM_DEFINITIONS: list[dict[str, str]] = [
    {"id": "living_room", "name": "Living Room", "floor": "Main Floor", "icon": "sofa"},
    {"id": "kitchen", "name": "Kitchen", "floor": "Main Floor", "icon": "utensils"},
    {"id": "primary_bedroom", "name": "Primary Bedroom", "floor": "Main Floor", "icon": "bed"},
    {"id": "laundry_room", "name": "Laundry Room", "floor": "Main Floor", "icon": "shirt"},
    {"id": "entryway", "name": "Entryway", "floor": "Main Floor", "icon": "door-open"},
    {"id": "home_office", "name": "Home Office", "floor": "Upstairs", "icon": "laptop"},
]


class HomeSimulator:
    """In-memory deterministic smart-home simulator for Cardoni Home."""

    def __init__(self, seed: int = 42, home_name: str = "Cardoni Home") -> None:
        self.home_name = home_name
        self._rng = random.Random(seed)
        self._started_at = datetime.now(UTC)
        self._tick_count = 0
        self._playlist_index = 0
        self._washer_tick_accum = 0.0
        self._events: list[ActivityEvent] = []

        now = self._started_at
        self._init_security(now)
        self._init_climate(now)
        self._init_lights_and_scenes()
        self._init_media()
        self._init_appliances(now)
        self._init_network(now)
        self._init_devices(now)
        self._init_events(now)

    # ------------------------------------------------------------------
    # Initializers
    # ------------------------------------------------------------------

    def _make_history(
        self,
        now: datetime,
        base: float,
        spread: float,
        points: int = 24,
        step_minutes: int = 60,
        decimals: int = 1,
    ) -> list[HistoryPoint]:
        result: list[HistoryPoint] = []
        val = base
        for i in range(points - 1, -1, -1):
            ts = now - timedelta(minutes=i * step_minutes)
            delta = self._rng.uniform(-spread * 0.35, spread * 0.35)
            val = max(base - spread, min(base + spread, val + delta))
            result.append(HistoryPoint(timestamp=ts, value=round(val, decimals)))
        return result

    def _init_security(self, now: datetime) -> None:
        sensors = [
            SecuritySensor(
                id="sensor_front_door",
                name="Front Door",
                room_id="entryway",
                sensor_type="contact",
                state="closed",
                battery_pct=94,
                last_changed=now - timedelta(hours=3, minutes=12),
            ),
            SecuritySensor(
                id="sensor_back_patio",
                name="Back Patio",
                room_id="living_room",
                sensor_type="contact",
                state="closed",
                battery_pct=88,
                last_changed=now - timedelta(hours=5, minutes=40),
            ),
            SecuritySensor(
                id="sensor_garage_entry",
                name="Garage Entry",
                room_id="entryway",
                sensor_type="contact",
                state="closed",
                battery_pct=91,
                last_changed=now - timedelta(hours=1, minutes=25),
            ),
            SecuritySensor(
                id="sensor_living_motion",
                name="Living Room Motion",
                room_id="living_room",
                sensor_type="motion",
                state="clear",
                battery_pct=82,
                last_changed=now - timedelta(minutes=14),
            ),
            SecuritySensor(
                id="sensor_office_motion",
                name="Office Motion",
                room_id="home_office",
                sensor_type="motion",
                state="detected",
                battery_pct=76,
                last_changed=now - timedelta(minutes=2),
            ),
            SecuritySensor(
                id="sensor_kitchen_glass",
                name="Kitchen Glass Break",
                room_id="kitchen",
                sensor_type="glass_break",
                state="clear",
                battery_pct=95,
                last_changed=now - timedelta(days=2),
            ),
            SecuritySensor(
                id="sensor_laundry_flood",
                name="Laundry Flood",
                room_id="laundry_room",
                sensor_type="flood",
                state="clear",
                battery_pct=87,
                last_changed=now - timedelta(days=4),
            ),
            SecuritySensor(
                id="sensor_hallway_smoke",
                name="Hallway Smoke",
                room_id="entryway",
                sensor_type="smoke",
                state="clear",
                battery_pct=96,
                last_changed=now - timedelta(days=7),
            ),
        ]

        cameras = [
            SecurityCamera(
                id="cam_front_doorbell",
                name="Front Doorbell",
                room_id="entryway",
                status="online",
                last_motion=now - timedelta(minutes=28),
                last_event_summary="UPS courier placed a small package by the porch pillar and departed.",
                snapshot_url="https://images.unsplash.com/photo-1558036117-15d82a90b9b1?auto=format&fit=crop&w=640&q=80",
                battery_pct=None,
            ),
            SecurityCamera(
                id="cam_driveway",
                name="Driveway Floodlight",
                room_id="entryway",
                status="online",
                last_motion=now - timedelta(hours=1, minutes=15),
                last_event_summary="Family SUV pulled into the driveway; floodlights activated for 90 seconds.",
                snapshot_url="https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=640&q=80",
                battery_pct=None,
            ),
            SecurityCamera(
                id="cam_backyard",
                name="Backyard",
                room_id="living_room",
                status="online",
                last_motion=now - timedelta(hours=2, minutes=45),
                last_event_summary="Minor foliage movement near the patio chairs; no person detected.",
                snapshot_url="https://images.unsplash.com/photo-1600596542815-ffad4c1539a9?auto=format&fit=crop&w=640&q=80",
                battery_pct=84,
            ),
            SecurityCamera(
                id="cam_garage",
                name="Garage Interior",
                room_id="entryway",
                status="online",
                last_motion=now - timedelta(hours=1, minutes=12),
                last_event_summary="Garage door closed after vehicle entry; interior lights turned off.",
                snapshot_url="https://images.unsplash.com/photo-1558618666-fcd25c85cd64?auto=format&fit=crop&w=640&q=80",
                battery_pct=None,
            ),
        ]

        summaries = [
            RingSummaryItem(
                id="ring_sum_1",
                camera="Front Doorbell",
                timestamp=now - timedelta(minutes=28),
                summary="Delivery driver left a cardboard box near the front mat and walked back to the van.",
                severity="attention",
            ),
            RingSummaryItem(
                id="ring_sum_2",
                camera="Driveway Floodlight",
                timestamp=now - timedelta(hours=1, minutes=15),
                summary="Dark SUV entered the driveway and parked inside the two-car garage.",
                severity="info",
            ),
            RingSummaryItem(
                id="ring_sum_3",
                camera="Backyard",
                timestamp=now - timedelta(hours=2, minutes=45),
                summary="Wind rustled the patio umbrella; perimeter remained clear.",
                severity="info",
            ),
            RingSummaryItem(
                id="ring_sum_4",
                camera="Garage Interior",
                timestamp=now - timedelta(hours=1, minutes=12),
                summary="Overhead garage door closed completely; interior motion cleared.",
                severity="info",
            ),
        ]

        self.security = SecuritySystem(
            alarm_entity_id="alarm_control_panel.ring_alarm",
            state="armed_home",
            delay_seconds_remaining=0,
            changed_by="Cardoni Household",
            last_changed=now - timedelta(hours=1, minutes=5),
            pin_required_for_disarm=True,
            sensors=sensors,
            cameras=cameras,
            ring_summaries=summaries,
            ring_summarizer_connected=True,
        )

    def _init_climate(self, now: datetime) -> None:
        thermostats = [
            Thermostat(
                id="thermostat_main",
                name="Main Floor Ecobee",
                room_id="living_room",
                current_temp_f=70.4,
                target_temp_f=70.0,
                target_temp_low_f=68.0,
                target_temp_high_f=73.0,
                humidity_pct=45.0,
                hvac_mode="heat_cool",
                hvac_action="idle",
                preset_mode="home",
                fan_mode="auto",
                min_temp_f=55.0,
                max_temp_f=85.0,
                history_24h=self._make_history(now, 70.2, 1.4),
            ),
            Thermostat(
                id="thermostat_office",
                name="Upstairs Office",
                room_id="home_office",
                current_temp_f=72.1,
                target_temp_f=70.0,
                target_temp_low_f=68.0,
                target_temp_high_f=72.0,
                humidity_pct=43.0,
                hvac_mode="cool",
                hvac_action="cooling",
                preset_mode="home",
                fan_mode="auto",
                min_temp_f=55.0,
                max_temp_f=85.0,
                history_24h=self._make_history(now, 71.5, 1.8),
            ),
        ]

        room_specs = [
            ("living_room", "Living Room", 70.4, 45.0),
            ("kitchen", "Kitchen", 71.2, 47.0),
            ("primary_bedroom", "Primary Bedroom", 68.8, 44.0),
            ("laundry_room", "Laundry Room", 72.8, 51.0),
            ("entryway", "Entryway", 69.5, 43.0),
            ("home_office", "Home Office", 72.1, 43.0),
        ]
        room_sensors = [
            RoomClimateSensor(
                id=f"climate_{room_id}",
                room_id=room_id,
                room_name=room_name,
                temperature_f=temp,
                humidity_pct=hum,
                history_24h=self._make_history(now, temp, 1.6),
            )
            for room_id, room_name, temp, hum in room_specs
        ]

        self.climate = ClimateState(
            thermostats=thermostats,
            room_sensors=room_sensors,
            outdoor_temp_f=64.0,
            outdoor_condition="Clear Evening",
        )

    def _init_lights_and_scenes(self) -> None:
        self.lights: list[LightEntity] = [
            LightEntity(
                id="light_living_overhead",
                supports_color=True,
                name="Living Room Ceiling",
                room_id="living_room",
                is_on=True,
                brightness_pct=72,
                color_temp_k=2900,
                power_w=24.0,
            ),
            LightEntity(
                id="light_living_lamp",
                supports_color=True,
                name="Living Room Floor Lamp",
                room_id="living_room",
                is_on=True,
                brightness_pct=55,
                color_temp_k=2700,
                power_w=9.5,
            ),
            LightEntity(
                id="light_kitchen_island",
                name="Kitchen Island Pendants",
                room_id="kitchen",
                is_on=True,
                brightness_pct=85,
                color_temp_k=3200,
                power_w=28.0,
            ),
            LightEntity(
                id="light_kitchen_under",
                name="Kitchen Under-Cabinet",
                room_id="kitchen",
                is_on=True,
                brightness_pct=65,
                color_temp_k=3000,
                power_w=12.0,
            ),
            LightEntity(
                id="light_office_desk",
                supports_color=True,
                name="Office Desk Lamp",
                room_id="home_office",
                is_on=True,
                brightness_pct=90,
                color_temp_k=4200,
                power_w=14.0,
            ),
            LightEntity(
                id="light_office_ceiling",
                name="Office Recessed",
                room_id="home_office",
                is_on=False,
                brightness_pct=80,
                color_temp_k=4000,
                power_w=0.0,
            ),
            LightEntity(
                id="light_bedroom_overhead",
                name="Bedroom Overhead",
                room_id="primary_bedroom",
                is_on=False,
                brightness_pct=60,
                color_temp_k=2700,
                power_w=0.0,
            ),
            LightEntity(
                id="light_bedroom_nightstand",
                name="Bedroom Nightstands",
                room_id="primary_bedroom",
                is_on=True,
                brightness_pct=30,
                color_temp_k=2400,
                power_w=4.5,
            ),
            LightEntity(
                id="light_entryway_pendant",
                name="Entryway Pendant",
                room_id="entryway",
                is_on=True,
                brightness_pct=60,
                color_temp_k=2800,
                power_w=11.0,
            ),
            LightEntity(
                id="light_laundry_bar",
                name="Laundry LED Bar",
                room_id="laundry_room",
                is_on=False,
                brightness_pct=100,
                color_temp_k=4500,
                power_w=0.0,
            ),
        ]

        self.scenes: list[SceneEntity] = [
            SceneEntity(
                id="scene_movie_night",
                name="Movie Night",
                icon="film",
                room_id="living_room",
                description="Warm dim living room lamps, kitchen off",
            ),
            SceneEntity(
                id="scene_morning_energize",
                name="Morning Energize",
                icon="sun",
                room_id=None,
                description="Crisp daylight white across main living areas",
            ),
            SceneEntity(
                id="scene_dinner_party",
                name="Dinner Party",
                icon="utensils",
                room_id="kitchen",
                description="Inviting warm glow in kitchen, living room, and entryway",
            ),
            SceneEntity(
                id="scene_goodnight",
                name="Goodnight",
                icon="moon",
                room_id=None,
                description="Soft bedroom nightstands only; all other lights off",
            ),
            SceneEntity(
                id="scene_all_off",
                name="All Off",
                icon="power",
                room_id=None,
                description="Turn off every light in the house",
            ),
        ]

    def _init_media(self) -> None:
        track = DEMO_PLAYLIST[self._playlist_index]
        sources = ["Spotify", "Apple Music", "AirPlay", "TV HDMI-ARC", "Radio"]
        self.media_players: list[MediaPlayer] = [
            MediaPlayer(
                id="media_living_sonos",
                name="Living Room Sonos Arc",
                room_id="living_room",
                state="playing",
                volume_pct=42,
                is_muted=False,
                media_title=track["title"],
                media_artist=track["artist"],
                media_album=track["album"],
                media_artwork_url=track["artwork_url"],
                media_duration_s=track["duration_s"],
                media_position_s=96,
                source="Spotify",
                source_list=sources,
                group_leader_id="media_living_sonos",
                group_members=["media_living_sonos", "media_kitchen_sonos"],
                supports_grouping=True,
                ecosystem="sonos",
            ),
            MediaPlayer(
                id="media_kitchen_sonos",
                name="Kitchen Sonos Era 100",
                room_id="kitchen",
                state="playing",
                volume_pct=36,
                is_muted=False,
                media_title=track["title"],
                media_artist=track["artist"],
                media_album=track["album"],
                media_artwork_url=track["artwork_url"],
                media_duration_s=track["duration_s"],
                media_position_s=96,
                source="Spotify",
                source_list=sources,
                group_leader_id="media_living_sonos",
                group_members=["media_living_sonos", "media_kitchen_sonos"],
                supports_grouping=True,
                ecosystem="sonos",
            ),
            MediaPlayer(
                id="media_office_homepod",
                name="Office HomePod",
                room_id="home_office",
                state="paused",
                volume_pct=28,
                is_muted=False,
                media_title="Lo-Fi Focus Beats",
                media_artist="Chillhop Radio",
                media_album="Evening Study",
                media_artwork_url=None,
                media_duration_s=195,
                media_position_s=54,
                source="Apple Music",
                source_list=["Apple Music", "AirPlay", "Podcasts"],
                group_leader_id=None,
                group_members=[],
                supports_grouping=True,
                ecosystem="airplay",
            ),
            MediaPlayer(
                id="media_bedroom_sonos",
                name="Primary Bedroom Sonos One",
                room_id="primary_bedroom",
                state="idle",
                volume_pct=22,
                is_muted=False,
                source="Spotify",
                source_list=sources,
                group_leader_id=None,
                group_members=[],
                supports_grouping=True,
                ecosystem="sonos",
            ),
            MediaPlayer(
                id="media_patio_sonos",
                name="Patio Sonos Move",
                room_id="living_room",
                state="idle",
                volume_pct=30,
                is_muted=False,
                source="Spotify",
                source_list=sources,
                group_leader_id=None,
                group_members=[],
                supports_grouping=True,
                ecosystem="sonos",
            ),
        ]

    def _init_appliances(self, now: datetime) -> None:
        self.appliances: list[Appliance] = [
            Appliance(
                id="appliance_washer",
                name="Front-Load Washer",
                appliance_type="washer",
                room_id="laundry_room",
                status="running",
                cycle_name="Normal Warm",
                phase="Rinse",
                phases=["Fill", "Wash", "Rinse", "Spin", "Complete"],
                progress_pct=64,
                remaining_minutes=18,
                door_open=False,
                power_w=420.0,
                completed_at=None,
            ),
            Appliance(
                id="appliance_dryer",
                name="Smart Dryer",
                appliance_type="dryer",
                room_id="laundry_room",
                status="done",
                cycle_name="Permanent Press",
                phase="Complete",
                phases=["Heat", "Tumble", "Cool Down", "Complete"],
                progress_pct=100,
                remaining_minutes=0,
                door_open=False,
                power_w=3.2,
                completed_at=now - timedelta(minutes=11),
            ),
        ]

    def _init_network(self, now: datetime) -> None:
        self.network = NetworkStatus(
            wan_online=True,
            isp_name="Fiber 1 Gbps",
            public_ip_masked="•••.•••.42.18",
            download_mbps=942.4,
            upload_mbps=886.1,
            latency_ms=8.4,
            jitter_ms=1.1,
            packet_loss_pct=0.0,
            dns_blocked_pct=18.4,
            connected_clients=41,
            uptime_pct_24h=99.98,
            probes=[
                ProbeTarget(name="Cloudflare", host="1.1.1.1", latency_ms=7.8, packet_loss_pct=0.0, online=True),
                ProbeTarget(name="Google DNS", host="8.8.8.8", latency_ms=9.1, packet_loss_pct=0.0, online=True),
                ProbeTarget(name="Local Gateway", host="192.168.1.1", latency_ms=1.2, packet_loss_pct=0.0, online=True),
            ],
            latency_history=self._make_history(now, 8.5, 3.2, points=24, step_minutes=60, decimals=1),
            jitter_history=self._make_history(now, 1.1, 0.5, points=24, step_minutes=60, decimals=1),
            last_speedtest=now - timedelta(hours=2, minutes=15),
        )
        self.network.packet_loss_history = [
            HistoryPoint(timestamp=point.timestamp, value=0) for point in self.network.latency_history
        ]

    def _sample_network(self, now: datetime) -> None:
        for history, value in (
            (self.network.latency_history, self.network.latency_ms),
            (self.network.jitter_history, self.network.jitter_ms),
            (self.network.packet_loss_history, self.network.packet_loss_pct),
        ):
            if value is not None:
                history.append(HistoryPoint(timestamp=now, value=value))
                del history[:-48]

    def _init_devices(self, now: datetime) -> None:
        self.devices: list[IoTDevice] = [
            IoTDevice(
                id="lock_front_door",
                name="Front Door Smart Lock",
                room_id="entryway",
                category="lock",
                state="locked",
                requires_confirm=True,
                battery_pct=88,
                online=True,
                power_w=None,
                last_seen=now - timedelta(seconds=18),
            ),
            IoTDevice(
                id="cover_garage_door",
                name="Garage Door",
                room_id="entryway",
                category="cover",
                state="closed",
                requires_confirm=True,
                battery_pct=None,
                online=True,
                power_w=None,
                last_seen=now - timedelta(seconds=24),
            ),
            IoTDevice(
                id="plug_patio",
                name="Patio Smart Plug",
                room_id="living_room",
                category="plug",
                state="off",
                requires_confirm=False,
                battery_pct=None,
                online=True,
                power_w=0.0,
                last_seen=now - timedelta(seconds=9),
            ),
            IoTDevice(
                id="plug_coffee",
                name="Coffee Maker Plug",
                room_id="kitchen",
                category="plug",
                state="on",
                requires_confirm=False,
                battery_pct=None,
                online=True,
                power_w=18.5,
                last_seen=now - timedelta(seconds=5),
            ),
            IoTDevice(
                id="plug_office_ups",
                name="Office UPS Plug",
                room_id="home_office",
                category="plug",
                state="on",
                requires_confirm=False,
                battery_pct=None,
                online=True,
                power_w=142.0,
                last_seen=now - timedelta(seconds=4),
            ),
            IoTDevice(
                id="sensor_side_gate",
                name="Side Gate Contact Sensor",
                room_id="entryway",
                category="sensor",
                state="closed",
                requires_confirm=False,
                battery_pct=14,
                online=True,
                power_w=None,
                last_seen=now - timedelta(minutes=6),
            ),
            IoTDevice(
                id="sensor_attic_leak",
                name="Attic HVAC Pan Sensor",
                room_id="home_office",
                category="sensor",
                state="unavailable",
                requires_confirm=False,
                battery_pct=41,
                online=False,
                power_w=None,
                last_seen=now - timedelta(hours=3, minutes=42),
            ),
        ]

    def _init_events(self, now: datetime) -> None:
        self._events = [
            ActivityEvent(
                id=f"evt_{uuid.uuid4().hex[:8]}",
                timestamp=now - timedelta(minutes=11),
                domain="appliances",
                severity="warning",
                title="Dryer cycle complete",
                detail="Smart Dryer finished Permanent Press cycle; door still closed.",
                actor="system",
            ),
            ActivityEvent(
                id=f"evt_{uuid.uuid4().hex[:8]}",
                timestamp=now - timedelta(minutes=28),
                domain="security",
                severity="info",
                title="Front Doorbell package delivery",
                detail="Ring Summarizer detected a courier placing a parcel on the front porch.",
                actor="ring",
            ),
            ActivityEvent(
                id=f"evt_{uuid.uuid4().hex[:8]}",
                timestamp=now - timedelta(minutes=42),
                domain="media",
                severity="info",
                title="Multi-room audio grouped",
                detail="Living Room Sonos Arc grouped with Kitchen Sonos Era 100.",
                actor="dashboard",
            ),
            ActivityEvent(
                id=f"evt_{uuid.uuid4().hex[:8]}",
                timestamp=now - timedelta(hours=1, minutes=5),
                domain="security",
                severity="info",
                title="Alarm set to Armed Home",
                detail="All perimeter contact sensors verified closed.",
                actor="dashboard",
            ),
            ActivityEvent(
                id=f"evt_{uuid.uuid4().hex[:8]}",
                timestamp=now - timedelta(hours=3, minutes=42),
                domain="devices",
                severity="warning",
                title="Attic HVAC Pan Sensor offline",
                detail="No Zigbee heartbeat received for over 3 hours.",
                actor="watchdog",
            ),
        ]

    # ------------------------------------------------------------------
    # Helpers
    # ------------------------------------------------------------------

    def _record_event(
        self,
        domain: str,
        title: str,
        detail: str,
        severity: str = "info",
        actor: str = "dashboard",
    ) -> None:
        self._events.insert(
            0,
            ActivityEvent(
                id=f"evt_{uuid.uuid4().hex[:8]}",
                timestamp=datetime.now(UTC),
                domain=domain,  # type: ignore[arg-type]
                severity=severity,  # type: ignore[arg-type]
                title=title,
                detail=detail,
                actor=actor,
            ),
        )
        del self._events[50:]

    def _update_thermostat_action(self, t: Thermostat) -> None:
        if t.hvac_mode == "off":
            t.hvac_action = "off"
        elif t.hvac_mode == "fan_only":
            t.hvac_action = "fan"
        elif t.hvac_mode == "heat":
            t.hvac_action = "heating" if t.current_temp_f < t.target_temp_f - 0.3 else "idle"
        elif t.hvac_mode == "cool":
            t.hvac_action = "cooling" if t.current_temp_f > t.target_temp_f + 0.3 else "idle"
        else:  # heat_cool / auto
            low = t.target_temp_low_f if t.target_temp_low_f is not None else t.target_temp_f - 1.5
            high = t.target_temp_high_f if t.target_temp_high_f is not None else t.target_temp_f + 1.5
            if t.current_temp_f < low - 0.2:
                t.hvac_action = "heating"
            elif t.current_temp_f > high + 0.2:
                t.hvac_action = "cooling"
            else:
                t.hvac_action = "idle"

    def _recalc_light_power(self, light: LightEntity) -> None:
        if not light.is_on or light.brightness_pct == 0:
            light.power_w = 0.0
        else:
            base_w = 24.0 if "ceiling" in light.id or "pendant" in light.id or "island" in light.id else 14.0
            light.power_w = round(base_w * (light.brightness_pct / 100.0), 1)

    def _find_player(self, player_id: str) -> MediaPlayer | None:
        return next((p for p in self.media_players if p.id == player_id), None)

    def _sync_group_from_leader(self, leader: MediaPlayer) -> None:
        if not leader.group_members:
            return
        for member_id in leader.group_members:
            member = self._find_player(member_id)
            if member is None or member.id == leader.id:
                continue
            member.state = leader.state
            member.media_title = leader.media_title
            member.media_artist = leader.media_artist
            member.media_album = leader.media_album
            member.media_artwork_url = leader.media_artwork_url
            member.media_duration_s = leader.media_duration_s
            member.media_position_s = leader.media_position_s
            member.source = leader.source
            member.group_leader_id = leader.id
            member.group_members = list(leader.group_members)

    # ------------------------------------------------------------------
    # Live Tick
    # ------------------------------------------------------------------

    def tick(self) -> None:
        """Advance timers, temperatures, media progress, appliances, and network metrics."""
        now = datetime.now(UTC)
        self._tick_count += 1

        # 1. Climate gentle drift toward target when heating/cooling
        room_sensor_map = {s.room_id: s for s in self.climate.room_sensors}
        for t in self.climate.thermostats:
            self._update_thermostat_action(t)
            if t.hvac_action == "heating":
                t.current_temp_f = round(t.current_temp_f + self._rng.uniform(0.05, 0.14), 1)
            elif t.hvac_action == "cooling":
                t.current_temp_f = round(t.current_temp_f - self._rng.uniform(0.05, 0.14), 1)
            else:
                drift = self._rng.uniform(-0.05, 0.05)
                t.current_temp_f = round(t.current_temp_f + drift, 1)
            self._update_thermostat_action(t)
            if t.room_id in room_sensor_map:
                room_sensor_map[t.room_id].temperature_f = t.current_temp_f

        for s in self.climate.room_sensors:
            if s.room_id not in {t.room_id for t in self.climate.thermostats}:
                s.temperature_f = round(s.temperature_f + self._rng.uniform(-0.04, 0.04), 1)

        # 2. Media playback progression (3s per tick)
        processed_groups: set[str] = set()
        for player in self.media_players:
            if player.state != "playing":
                continue
            leader_id = player.group_leader_id or player.id
            if leader_id in processed_groups:
                continue
            processed_groups.add(leader_id)
            leader = self._find_player(leader_id) or player
            if leader.media_duration_s:
                pos = (leader.media_position_s or 0) + 3
                if pos >= leader.media_duration_s:
                    self._playlist_index = (self._playlist_index + 1) % len(DEMO_PLAYLIST)
                    nxt = DEMO_PLAYLIST[self._playlist_index]
                    leader.media_title = nxt["title"]
                    leader.media_artist = nxt["artist"]
                    leader.media_album = nxt["album"]
                    leader.media_artwork_url = nxt["artwork_url"]
                    leader.media_duration_s = nxt["duration_s"]
                    leader.media_position_s = 0
                else:
                    leader.media_position_s = pos
                self._sync_group_from_leader(leader)

        # 3. Appliance progress
        for app in self.appliances:
            if app.status != "running":
                continue
            self._washer_tick_accum += 0.25  # ~12s per simulated minute for lively demo
            if self._washer_tick_accum >= 1.0:
                self._washer_tick_accum = 0.0
                if app.remaining_minutes > 1:
                    app.remaining_minutes -= 1
                    app.progress_pct = min(99, app.progress_pct + 2)
                    if app.progress_pct >= 82:
                        app.phase = "Spin" if app.appliance_type == "washer" else "Cool Down"
                        app.power_w = round(510.0 + self._rng.uniform(-15, 15), 1)
                    elif app.progress_pct >= 55:
                        app.phase = "Rinse" if app.appliance_type == "washer" else "Tumble"
                        app.power_w = round(415.0 + self._rng.uniform(-15, 15), 1)
                else:
                    app.remaining_minutes = 0
                    app.progress_pct = 100
                    app.phase = "Complete"
                    app.status = "done"
                    app.power_w = 3.0
                    app.completed_at = now
                    self._record_event(
                        "appliances",
                        f"{app.name} cycle complete",
                        f"{app.name} finished {app.cycle_name or 'cycle'}.",
                        severity="warning",
                        actor="system",
                    )

        # 4. Network live telemetry jitter
        base_lat = max(4.2, min(22.0, self.network.latency_ms + self._rng.uniform(-0.6, 0.6)))
        self.network.latency_ms = round(base_lat, 1)
        self.network.jitter_ms = round(max(0.3, min(4.5, self.network.jitter_ms + self._rng.uniform(-0.2, 0.2))), 1)
        self.network.download_mbps = round(
            max(860.0, min(975.0, self.network.download_mbps + self._rng.uniform(-6.0, 6.0))), 1
        )
        self.network.upload_mbps = round(
            max(810.0, min(940.0, self.network.upload_mbps + self._rng.uniform(-5.0, 5.0))), 1
        )
        for probe in self.network.probes:
            if probe.online and probe.latency_ms is not None:
                delta = self._rng.uniform(-0.4, 0.4) if probe.host != "192.168.1.1" else self._rng.uniform(-0.1, 0.1)
                probe.latency_ms = round(max(0.6, probe.latency_ms + delta), 1)

        if self._tick_count % 10 == 0:
            self._sample_network(now)

        # 5. Update online IoT last_seen timestamps
        for dev in self.devices:
            if dev.online:
                dev.last_seen = now
                if dev.id == "plug_office_ups" and dev.state == "on":
                    dev.power_w = round(max(115.0, min(175.0, (dev.power_w or 142.0) + self._rng.uniform(-3.0, 3.0))), 1)

    # ------------------------------------------------------------------
    # Control Commands
    # ------------------------------------------------------------------

    def set_alarm(self, action: str, actor: str = "dashboard") -> CommandResult:
        mapping = {
            "disarm": "disarmed",
            "arm_home": "armed_home",
            "arm_away": "armed_away",
        }
        if action not in mapping:
            return CommandResult(ok=False, message=f"Unsupported alarm action: {action}")
        new_state = mapping[action]
        self.security.state = new_state  # type: ignore[assignment]
        self.security.changed_by = actor
        self.security.last_changed = datetime.now(UTC)
        label = new_state.replace("_", " ").title()
        self._record_event(
            "security",
            f"Ring Alarm {label}",
            f"Alarm state changed to {label}.",
            severity="warning" if new_state == "disarmed" else "info",
            actor=actor,
        )
        return CommandResult(
            ok=True,
            message=f"Alarm set to {label}",
            entity_id=self.security.alarm_entity_id,
            details={"state": new_state},
        )

    def control_thermostat(self, thermostat_id: str, cmd: ThermostatCommand) -> CommandResult:
        t = next((item for item in self.climate.thermostats if item.id == thermostat_id), None)
        if t is None:
            return CommandResult(ok=False, message=f"Thermostat '{thermostat_id}' not found")
        if cmd.target_temp_f is not None:
            clamped = max(t.min_temp_f, min(t.max_temp_f, round(cmd.target_temp_f, 1)))
            t.target_temp_f = clamped
            if t.hvac_mode in ("heat_cool", "auto"):
                t.target_temp_low_f = round(clamped - 1.5, 1)
                t.target_temp_high_f = round(clamped + 1.5, 1)
        if cmd.hvac_mode is not None:
            t.hvac_mode = cmd.hvac_mode
        if cmd.preset_mode is not None:
            t.preset_mode = cmd.preset_mode
            if cmd.preset_mode == "eco":
                t.target_temp_f = 67.0
            elif cmd.preset_mode == "sleep":
                t.target_temp_f = 68.0
        if cmd.fan_mode is not None:
            t.fan_mode = cmd.fan_mode
        self._update_thermostat_action(t)
        self._record_event(
            "climate",
            f"{t.name} updated",
            f"Target {t.target_temp_f}°F, mode {t.hvac_mode}, preset {t.preset_mode}.",
        )
        return CommandResult(
            ok=True,
            message=f"Updated {t.name}",
            entity_id=t.id,
            details={"target_temp_f": t.target_temp_f, "hvac_mode": t.hvac_mode, "hvac_action": t.hvac_action},
        )

    def control_light(self, light_id: str, cmd: LightCommand) -> CommandResult:
        light = next((item for item in self.lights if item.id == light_id), None)
        if light is None:
            return CommandResult(ok=False, message=f"Light '{light_id}' not found")
        if cmd.rgb_color is not None:
            if not light.supports_color or cmd.color_temp_k is not None:
                return CommandResult(ok=False, message="Choose a supported light color.")
            light.rgb_color = cmd.rgb_color
            light.color_temp_k = None
            light.is_on = True
        if cmd.is_on is not None:
            light.is_on = cmd.is_on
        if cmd.brightness_pct is not None:
            light.brightness_pct = cmd.brightness_pct
            if cmd.is_on is None:
                light.is_on = cmd.brightness_pct > 0
        if cmd.color_temp_k is not None:
            light.rgb_color = None
            light.color_temp_k = max(light.min_kelvin, min(light.max_kelvin, cmd.color_temp_k))
        self._recalc_light_power(light)
        state_str = f"on ({light.brightness_pct}%)" if light.is_on else "off"
        self._record_event("lights", f"{light.name} {state_str}", f"Adjusted {light.name} to {state_str}.")
        return CommandResult(
            ok=True,
            message=f"{light.name} set to {state_str}",
            entity_id=light.id,
            details={"is_on": light.is_on, "brightness_pct": light.brightness_pct, "color_temp_k": light.color_temp_k},
        )

    def control_room_lights(self, room_id: str, cmd: RoomLightsCommand) -> CommandResult:
        matched = [lt for lt in self.lights if lt.room_id == room_id]
        if not matched:
            return CommandResult(ok=False, message=f"No lights found for room '{room_id}'")
        for lt in matched:
            lt.is_on = cmd.is_on
            if cmd.brightness_pct is not None:
                lt.brightness_pct = cmd.brightness_pct
            self._recalc_light_power(lt)
        action_label = "turned on" if cmd.is_on else "turned off"
        room_label = next((room["name"] for room in ROOM_DEFINITIONS if room["id"] == room_id), room_id)
        self._record_event("lights", f"Room lights {action_label}", f"{len(matched)} lights in {room_label} {action_label}.")
        return CommandResult(
            ok=True,
            message=f"{room_label} lights {action_label}",
            entity_id=room_id,
            details={"count": len(matched), "is_on": cmd.is_on},
        )

    def all_lights_off(self) -> CommandResult:
        for lt in self.lights:
            lt.is_on = False
            self._recalc_light_power(lt)
        self._record_event("lights", "All lights turned off", "Turned off all 10 home lights.")
        return CommandResult(ok=True, message="All lights turned off", details={"lights_off": len(self.lights)})

    def activate_scene(self, scene_id: str) -> CommandResult:
        scene = next((s for s in self.scenes if s.id == scene_id), None)
        if scene is None:
            return CommandResult(ok=False, message=f"Scene '{scene_id}' not found")

        if scene_id == "scene_movie_night":
            for lt in self.lights:
                if lt.id == "light_living_lamp":
                    lt.rgb_color = None
                    lt.is_on, lt.brightness_pct, lt.color_temp_k = True, 25, 2400
                elif lt.id == "light_living_overhead":
                    lt.rgb_color = None
                    lt.is_on, lt.brightness_pct, lt.color_temp_k = True, 12, 2400
                else:
                    lt.is_on = False
        elif scene_id == "scene_morning_energize":
            for lt in self.lights:
                if lt.room_id in ("living_room", "kitchen", "home_office", "entryway"):
                    lt.rgb_color = None
                    lt.is_on, lt.brightness_pct, lt.color_temp_k = True, 92, 4800
                else:
                    lt.is_on = False
        elif scene_id == "scene_dinner_party":
            for lt in self.lights:
                if lt.room_id in ("living_room", "kitchen", "entryway"):
                    lt.rgb_color = None
                    lt.is_on, lt.brightness_pct, lt.color_temp_k = True, 70, 2700
                else:
                    lt.is_on = False
        elif scene_id == "scene_goodnight":
            for lt in self.lights:
                if lt.id == "light_bedroom_nightstand":
                    lt.rgb_color = None
                    lt.is_on, lt.brightness_pct, lt.color_temp_k = True, 18, 2200
                else:
                    lt.is_on = False
        elif scene_id == "scene_all_off":
            for lt in self.lights:
                lt.is_on = False

        for lt in self.lights:
            self._recalc_light_power(lt)

        self._record_event("lights", f"Scene activated: {scene.name}", scene.description or f"Activated {scene.name}.")
        return CommandResult(ok=True, message=f"Activated scene '{scene.name}'", entity_id=scene.id)

    def control_media(self, player_id: str, cmd: MediaCommand) -> CommandResult:
        player = self._find_player(player_id)
        if player is None:
            return CommandResult(ok=False, message=f"Media player '{player_id}' not found")

        leader = self._find_player(player.group_leader_id) if player.group_leader_id else player
        if leader is None:
            leader = player

        action = cmd.action
        if action == "set_volume":
            if cmd.volume_pct is None:
                return CommandResult(ok=False, message="volume_pct is required for set_volume")
            player.volume_pct = max(0, min(100, cmd.volume_pct))
            player.is_muted = False
            return CommandResult(
                ok=True,
                message=f"{player.name} volume set to {player.volume_pct}%",
                entity_id=player.id,
                details={"volume_pct": player.volume_pct},
            )
        if action == "mute":
            player.is_muted = True
            return CommandResult(ok=True, message=f"{player.name} muted", entity_id=player.id)
        if action == "unmute":
            player.is_muted = False
            return CommandResult(ok=True, message=f"{player.name} unmuted", entity_id=player.id)

        # Playback / track / source commands apply to leader and sync to grouped members
        if action == "play":
            leader.state = "playing"
            if not leader.media_title:
                track = DEMO_PLAYLIST[self._playlist_index]
                leader.media_title = track["title"]
                leader.media_artist = track["artist"]
                leader.media_album = track["album"]
                leader.media_artwork_url = track["artwork_url"]
                leader.media_duration_s = track["duration_s"]
                leader.media_position_s = 0
        elif action == "pause":
            leader.state = "paused"
        elif action == "toggle":
            leader.state = "paused" if leader.state == "playing" else "playing"
            if leader.state == "playing" and not leader.media_title:
                track = DEMO_PLAYLIST[self._playlist_index]
                leader.media_title = track["title"]
                leader.media_artist = track["artist"]
                leader.media_album = track["album"]
                leader.media_artwork_url = track["artwork_url"]
                leader.media_duration_s = track["duration_s"]
                leader.media_position_s = 0
        elif action in ("next", "previous"):
            step = 1 if action == "next" else -1
            self._playlist_index = (self._playlist_index + step) % len(DEMO_PLAYLIST)
            track = DEMO_PLAYLIST[self._playlist_index]
            leader.media_title = track["title"]
            leader.media_artist = track["artist"]
            leader.media_album = track["album"]
            leader.media_artwork_url = track["artwork_url"]
            leader.media_duration_s = track["duration_s"]
            leader.media_position_s = 0
            leader.state = "playing"
        elif action == "select_source":
            if not cmd.source:
                return CommandResult(ok=False, message="source is required for select_source")
            leader.source = cmd.source

        self._sync_group_from_leader(leader)
        self._record_event("media", f"{leader.name}: {action}", f"Executed {action} on {leader.name}.")
        return CommandResult(
            ok=True,
            message=f"Executed {action} on {leader.name}",
            entity_id=player.id,
            details={"state": leader.state, "media_title": leader.media_title},
        )

    def set_group(self, leader_id: str, member_ids: list[str]) -> CommandResult:
        """Multi-room speaker grouping state machine."""
        leader = self._find_player(leader_id)
        if leader is None:
            return CommandResult(ok=False, message=f"Leader player '{leader_id}' not found")

        # Deduplicate while preserving leader first
        ordered_members: list[str] = [leader_id]
        for mid in member_ids:
            if mid != leader_id and self._find_player(mid) is not None and mid not in ordered_members:
                ordered_members.append(mid)

        # Detach any player currently in the leader's old group that is no longer included
        old_group = set(leader.group_members)
        for pid in old_group - set(ordered_members):
            p = self._find_player(pid)
            if p is not None:
                p.group_leader_id = None
                p.group_members = []
                if p.state == "playing":
                    p.state = "idle"

        # Detach incoming members from any other existing groups
        for pid in ordered_members:
            p = self._find_player(pid)
            if p is None or not p.group_leader_id or p.group_leader_id == leader_id:
                continue
            prev_leader = self._find_player(p.group_leader_id)
            if prev_leader is not None:
                remaining = [m for m in prev_leader.group_members if m != pid]
                if len(remaining) <= 1:
                    for rem_id in remaining:
                        rem = self._find_player(rem_id)
                        if rem is not None:
                            rem.group_leader_id = None
                            rem.group_members = []
                else:
                    new_prev_leader_id = remaining[0]
                    for rem_id in remaining:
                        rem = self._find_player(rem_id)
                        if rem is not None:
                            rem.group_leader_id = new_prev_leader_id
                            rem.group_members = list(remaining)

        if len(ordered_members) <= 1:
            leader.group_leader_id = None
            leader.group_members = []
            self._record_event("media", f"Ungrouped {leader.name}", f"{leader.name} is now playing solo.")
            return CommandResult(
                ok=True,
                message=f"Ungrouped {leader.name}",
                entity_id=leader.id,
                details={"group_members": []},
            )

        leader.group_leader_id = leader.id
        leader.group_members = list(ordered_members)
        self._sync_group_from_leader(leader)
        names = [self._find_player(mid).name for mid in ordered_members if self._find_player(mid)]  # type: ignore[union-attr]
        self._record_event(
            "media",
            f"Speaker group updated ({len(ordered_members)} rooms)",
            f"Leader: {leader.name}. Members: {', '.join(names)}.",
        )
        return CommandResult(
            ok=True,
            message=f"Grouped {len(ordered_members)} speakers under {leader.name}",
            entity_id=leader.id,
            details={"leader_id": leader.id, "group_members": ordered_members},
        )

    def control_appliance(self, appliance_id: str, action: str) -> CommandResult:
        app = next((a for a in self.appliances if a.id == appliance_id), None)
        if app is None:
            return CommandResult(ok=False, message=f"Appliance '{appliance_id}' not found")

        if action == "start":
            app.status = "running"
            app.cycle_name = app.cycle_name or ("Normal Warm" if app.appliance_type == "washer" else "Permanent Press")
            app.phase = app.phases[0] if app.phases else "Running"
            app.progress_pct = 5
            app.remaining_minutes = 45 if app.appliance_type == "washer" else 50
            app.door_open = False
            app.power_w = 430.0 if app.appliance_type == "washer" else 2400.0
            app.completed_at = None
        elif action == "pause":
            if app.status == "running":
                app.status = "paused"
                app.power_w = 5.0
        elif action == "resume":
            if app.status == "paused":
                app.status = "running"
                app.power_w = 420.0 if app.appliance_type == "washer" else 2200.0
        elif action in ("acknowledge", "reset"):
            app.status = "idle"
            app.phase = None
            app.progress_pct = 0
            app.remaining_minutes = 0
            app.power_w = 1.5
            app.completed_at = None
        else:
            return CommandResult(ok=False, message=f"Unsupported appliance action: {action}")

        self._record_event("appliances", f"{app.name}: {action}", f"{app.name} is now {app.status}.")
        return CommandResult(
            ok=True,
            message=f"{app.name} {action} succeeded",
            entity_id=app.id,
            details={"status": app.status, "progress_pct": app.progress_pct},
        )

    def control_device(self, device_id: str, action: str, actor: str = "dashboard") -> CommandResult:
        dev = next((d for d in self.devices if d.id == device_id), None)
        if dev is None:
            return CommandResult(ok=False, message=f"Device '{device_id}' not found")

        if dev.category == "lock":
            if action == "lock":
                dev.state = "locked"
            elif action == "unlock":
                dev.state = "unlocked"
            elif action == "toggle":
                dev.state = "unlocked" if dev.state == "locked" else "locked"
            else:
                return CommandResult(ok=False, message=f"Action '{action}' not valid for lock")
        elif dev.category == "cover":
            if action == "open":
                dev.state = "open"
            elif action == "close":
                dev.state = "closed"
            elif action == "toggle":
                dev.state = "open" if dev.state == "closed" else "closed"
            else:
                return CommandResult(ok=False, message=f"Action '{action}' not valid for cover")
        elif dev.category in ("plug", "switch"):
            if action == "turn_on":
                dev.state = "on"
            elif action == "turn_off":
                dev.state = "off"
            elif action == "toggle":
                dev.state = "off" if dev.state == "on" else "on"
            else:
                return CommandResult(ok=False, message=f"Action '{action}' not valid for {dev.category}")
            dev.power_w = 0.0 if dev.state == "off" else (142.0 if "ups" in dev.id else 22.0)
        else:
            return CommandResult(ok=False, message=f"Device '{dev.name}' is read-only")

        dev.last_seen = datetime.now(UTC)
        self._record_event(
            "devices",
            f"{dev.name} {dev.state}",
            f"{dev.name} set to {dev.state}.",
            severity="warning" if dev.requires_confirm and dev.state in ("unlocked", "open") else "info",
            actor=actor,
        )
        return CommandResult(
            ok=True,
            message=f"{dev.name} is now {dev.state}",
            entity_id=dev.id,
            details={"state": dev.state},
        )

    def run_speedtest(self) -> CommandResult:
        now = datetime.now(UTC)
        self.network.download_mbps = round(self._rng.uniform(915.0, 968.0), 1)
        self.network.upload_mbps = round(self._rng.uniform(860.0, 930.0), 1)
        self.network.latency_ms = round(self._rng.uniform(6.8, 10.2), 1)
        self.network.jitter_ms = round(self._rng.uniform(0.7, 1.8), 1)
        self.network.last_speedtest = now
        self._sample_network(now)
        self._record_event(
            "network",
            "WAN speedtest completed",
            f"{self.network.download_mbps} Mbps down / {self.network.upload_mbps} Mbps up ({self.network.latency_ms} ms).",
        )
        return CommandResult(
            ok=True,
            message="Speedtest completed",
            details={
                "download_mbps": self.network.download_mbps,
                "upload_mbps": self.network.upload_mbps,
                "latency_ms": self.network.latency_ms,
                "jitter_ms": self.network.jitter_ms,
            },
        )

    # ------------------------------------------------------------------
    # Snapshot Computation
    # ------------------------------------------------------------------

    def _compute_rooms(self) -> list[RoomSummary]:
        climate_by_room = {s.room_id: s for s in self.climate.room_sensors}
        rooms: list[RoomSummary] = []
        for rdef in ROOM_DEFINITIONS:
            rid = rdef["id"]
            room_lights = [lt for lt in self.lights if lt.room_id == rid]
            lights_on = sum(1 for lt in room_lights if lt.is_on)
            motion_detected = any(
                s.room_id == rid and s.sensor_type == "motion" and s.state == "detected"
                for s in self.security.sensors
            )
            media_playing = any(p.room_id == rid and p.state == "playing" for p in self.media_players)
            c_sensor = climate_by_room.get(rid)
            rooms.append(
                RoomSummary(
                    id=rid,
                    name=rdef["name"],
                    floor=rdef["floor"],
                    icon=rdef["icon"],
                    temperature_f=c_sensor.temperature_f if c_sensor else None,
                    humidity_pct=c_sensor.humidity_pct if c_sensor else None,
                    lights_on=lights_on,
                    lights_total=len(room_lights),
                    occupancy=motion_detected or media_playing or lights_on > 0,
                    media_playing=media_playing,
                )
            )
        return rooms

    def _compute_alerts(self) -> list[DashboardAlert]:
        alerts: list[DashboardAlert] = []

        # Security alarm state
        if self.security.state == "triggered":
            alerts.append(
                DashboardAlert(
                    id="alert_alarm_triggered",
                    severity="critical",
                    domain="security",
                    title="Ring Alarm Triggered",
                    message="Security alarm has been triggered. Verify cameras and sensors immediately.",
                )
            )
        elif self.security.state == "disarmed":
            alerts.append(
                DashboardAlert(
                    id="alert_alarm_disarmed",
                    severity="info",
                    domain="security",
                    title="Ring Alarm Disarmed",
                    message="Perimeter alarm is currently disarmed.",
                )
            )

        # Open contact / triggered hazard sensors
        for sensor in self.security.sensors:
            if sensor.sensor_type == "contact" and sensor.state == "open":
                alerts.append(
                    DashboardAlert(
                        id=f"alert_open_{sensor.id}",
                        severity="warning",
                        domain="security",
                        title=f"{sensor.name} Open",
                        message=f"Contact sensor {sensor.name} is currently open.",
                    )
                )
            elif sensor.sensor_type in ("flood", "smoke", "glass_break") and sensor.state in ("detected", "triggered"):
                alerts.append(
                    DashboardAlert(
                        id=f"alert_hazard_{sensor.id}",
                        severity="critical",
                        domain="security",
                        title=f"{sensor.name} Alert",
                        message=f"{sensor.name} reported {sensor.state}.",
                    )
                )

        # Appliance cycle complete / error
        for app in self.appliances:
            if app.status == "done":
                alerts.append(
                    DashboardAlert(
                        id=f"alert_app_done_{app.id}",
                        severity="info",
                        domain="appliances",
                        title=f"{app.name.replace('Smart ', '')} cycle complete",
                        message=f"{app.name} finished {app.cycle_name or 'its cycle'} and is ready to unload.",
                    )
                )
            elif app.status == "error":
                alerts.append(
                    DashboardAlert(
                        id=f"alert_app_err_{app.id}",
                        severity="critical",
                        domain="appliances",
                        title=f"{app.name} Error",
                        message=f"{app.name} reported a fault and requires attention.",
                    )
                )

        # Low battery & offline watchdog across IoT devices and security sensors
        for dev in self.devices:
            if not dev.online:
                alerts.append(
                    DashboardAlert(
                        id=f"alert_offline_{dev.id}",
                        severity="warning",
                        domain="devices",
                        title=f"{dev.name} Offline",
                        message=f"{dev.name} has not checked in recently.",
                    )
                )
            if dev.battery_pct is not None and dev.battery_pct <= 20:
                alerts.append(
                    DashboardAlert(
                        id=f"alert_battery_{dev.id}",
                        severity="warning",
                        domain="devices",
                        title=f"Low Battery: {dev.name}",
                        message=f"Battery level is at {dev.battery_pct}%. Replace soon.",
                    )
                )

        for sensor in self.security.sensors:
            if sensor.battery_pct is not None and sensor.battery_pct <= 20:
                alerts.append(
                    DashboardAlert(
                        id=f"alert_battery_{sensor.id}",
                        severity="warning",
                        domain="security",
                        title=f"Low Battery: {sensor.name}",
                        message=f"Security sensor battery is at {sensor.battery_pct}%.",
                    )
                )

        if not self.network.wan_online:
            alerts.append(
                DashboardAlert(
                    id="alert_wan_offline",
                    severity="critical",
                    domain="network",
                    title="Internet Offline",
                    message="WAN connectivity probes are failing.",
                )
            )

        return alerts

    def snapshot(
        self,
        host_health: HostHealth | None = None,
        live_probes: list[ProbeTarget] | None = None,
        ring_summaries: list[RingSummaryItem] | None = None,
        ring_connected: bool | None = None,
    ) -> DashboardSnapshot:
        """Build a full typed DashboardSnapshot from current simulator state."""
        now = datetime.now(UTC)

        network = self.network.model_copy(deep=True)
        if live_probes:
            network.probes = live_probes
            online_latencies = [p.latency_ms for p in live_probes if p.online and p.latency_ms is not None]
            if online_latencies:
                network.latency_ms = round(sum(online_latencies) / len(online_latencies), 1)
                network.wan_online = True

        security = self.security.model_copy(deep=True)
        if ring_summaries:
            security.ring_summaries = ring_summaries
        if ring_connected is not None:
            security.ring_summarizer_connected = ring_connected

        host = host_health or HostHealth(
            hostname="cardoni-mac-mini",
            platform="macOS (Dedicated Host)",
            cpu_pct=round(14.0 + self._rng.uniform(-2.0, 3.0), 1),
            memory_pct=round(41.5 + self._rng.uniform(-1.0, 1.5), 1),
            disk_pct=36.2,
            uptime_seconds=int((now - self._started_at).total_seconds()) + 432_000,
            ha_connected=True,
            ha_mode="demo",
            ha_latency_ms=2.4,
            mesh_vpn_status="connected",
        )

        return DashboardSnapshot(
            generated_at=now,
            mode="demo",
            home_name=self.home_name,
            rooms=self._compute_rooms(),
            security=security,
            climate=self.climate.model_copy(deep=True),
            lights=[lt.model_copy(deep=True) for lt in self.lights],
            scenes=[sc.model_copy(deep=True) for sc in self.scenes],
            media_players=[mp.model_copy(deep=True) for mp in self.media_players],
            appliances=[ap.model_copy(deep=True) for ap in self.appliances],
            network=network,
            host=host,
            devices=[dv.model_copy(deep=True) for dv in self.devices],
            alerts=self._compute_alerts(),
            recent_events=[ev.model_copy(deep=True) for ev in self._events[:25]],
        )
