"""Typed domain models for the Cardoni Home Dashboard MVP.

Shared contract between FastAPI BFF, Home Assistant adapter, Home Simulator,
and React/TypeScript frontend (mirrored in frontend/src/types/dashboard.ts).
"""

from __future__ import annotations

from datetime import datetime
from typing import Annotated, Any, Literal, Self

from pydantic import BaseModel, Field, model_validator

# --- Rooms & Areas ---


class RoomSummary(BaseModel):
    id: str
    name: str
    floor: str = "Main Floor"
    icon: str = "home"
    temperature_f: float | None = None
    humidity_pct: float | None = None
    lights_on: int = 0
    lights_total: int = 0
    occupancy: bool | None = False
    media_playing: bool = False


# --- Security & Ring Alarm ---

AlarmState = Literal[
    "unavailable",
    "disarmed",
    "armed_home",
    "armed_away",
    "arming",
    "pending",
    "triggered",
]


class SecuritySensor(BaseModel):
    id: str
    name: str
    room_id: str
    sensor_type: Literal["contact", "motion", "glass_break", "smoke", "flood", "tamper"]
    state: Literal["closed", "open", "clear", "detected", "triggered", "unavailable"]
    battery_pct: int | None = None
    last_changed: datetime | None


class SecurityCamera(BaseModel):
    last_activity: datetime | None = None
    activity_kind: Literal["motion", "ding", "on_demand", "activity"] | None = None
    motion_feed_available: bool | None = None
    id: str
    name: str
    room_id: str
    status: Literal["online", "offline", "recording"]
    last_motion: datetime | None = None
    last_event_summary: str | None = None
    snapshot_source: Literal["camera", "ring_recording"] = "camera"
    snapshot_url: str | None = None
    live_view_available: bool = False
    battery_pct: int | None = None


class RingSummaryItem(BaseModel):
    id: str
    camera: str
    timestamp: datetime
    summary: str
    severity: Literal["info", "attention", "alert"] = "info"


class SecuritySystem(BaseModel):
    alarm_entity_id: str = "alarm_control_panel.ring_alarm"
    state: AlarmState = "armed_home"
    delay_seconds_remaining: int = 0
    changed_by: str | None = None
    last_changed: datetime | None
    pin_required_for_disarm: bool = True
    sensors: list[SecuritySensor] = Field(default_factory=list)
    cameras: list[SecurityCamera] = Field(default_factory=list)
    ring_summaries: list[RingSummaryItem] = Field(default_factory=list)
    ring_summarizer_connected: bool = False


# --- Climate & Thermostat ---

HvacMode = Literal["off", "heat", "cool", "heat_cool", "auto", "fan_only", "dry"]
HvacAction = Literal[
    "idle", "heating", "cooling", "fan", "off", "drying", "defrosting", "preheating"
]
ClimateChoice = Annotated[str, Field(min_length=1, max_length=64, pattern=r"^[^\x00-\x1f\x7f]+$")]


class HistoryPoint(BaseModel):
    timestamp: datetime
    value: float


class Thermostat(BaseModel):
    id: str
    name: str
    room_id: str
    online: bool = True
    current_temp_f: float | None
    target_temp_step_f: float | None = None
    target_temp_f: float | None
    target_temp_low_f: float | None = None
    target_temp_high_f: float | None = None
    humidity_pct: float | None = None
    hvac_mode: HvacMode | None = "heat_cool"
    hvac_action: HvacAction | None = "idle"
    preset_mode: str | None = "home"
    fan_mode: str | None = "auto"
    hvac_modes: list[HvacMode] | None = None
    preset_modes: list[str] | None = None
    fan_modes: list[str] | None = None
    min_temp_f: float = 55.0
    max_temp_f: float = 85.0
    history_24h: list[HistoryPoint] = Field(default_factory=list)


class RoomClimateSensor(BaseModel):
    id: str
    room_id: str
    room_name: str
    temperature_f: float
    humidity_pct: float | None = None
    history_24h: list[HistoryPoint] = Field(default_factory=list)


class ClimateState(BaseModel):
    thermostats: list[Thermostat] = Field(default_factory=list)
    room_sensors: list[RoomClimateSensor] = Field(default_factory=list)
    outdoor_temp_f: float | None = None
    outdoor_condition: str | None = None


# --- Lights & Scenes ---

ColorChannel = Annotated[int, Field(strict=True, ge=0, le=255)]
RgbColor = tuple[ColorChannel, ColorChannel, ColorChannel]


class LightEntity(BaseModel):
    online: bool = True
    id: str
    name: str
    room_id: str
    is_on: bool = False
    brightness_pct: int = Field(default=100, ge=0, le=100)
    color_temp_k: int | None = None
    min_kelvin: int = 2200
    max_kelvin: int = 6500
    supports_dimming: bool = True
    supports_color_temp: bool = True
    supports_color: bool = False
    rgb_color: RgbColor | None = None
    power_w: float | None = None


class LightZone(BaseModel):
    id: str
    name: str
    light_ids: list[str]


class SceneEntity(BaseModel):
    online: bool = True
    id: str
    name: str
    icon: str = "sparkles"
    room_id: str | None = None
    description: str = ""


# --- Music & Multi-Room Speaker Grouping ---


class MediaPlayer(BaseModel):
    online: bool = True
    supported_actions: list[str] | None = None
    id: str
    name: str
    room_id: str
    state: Literal["playing", "paused", "idle", "off", "buffering"] = "idle"
    volume_pct: int | None = Field(default=35, ge=0, le=100)
    is_muted: bool = False
    media_title: str | None = None
    media_artist: str | None = None
    media_album: str | None = None
    media_artwork_url: str | None = None
    media_duration_s: int | None = None
    media_position_s: int | None = None
    source: str | None = None
    source_list: list[str] = Field(default_factory=list)
    group_leader_id: str | None = None
    group_members: list[str] = Field(default_factory=list)
    supports_grouping: bool = True
    grouping_platform: str | None = None
    group_read_only: bool = False
    ecosystem: Literal["sonos", "airplay", "music_assistant", "chromecast", "generic"] = "sonos"


# --- Smart Appliances (Washer & Dryer) ---

ApplianceStatus = Literal["idle", "running", "paused", "done", "error", "unavailable"]


class Appliance(BaseModel):
    remote_start_enabled: bool | None = None
    start_configured: bool = False
    powered_off: bool = False
    supported_actions: list[str] | None = None
    id: str
    name: str
    appliance_type: Literal["washer", "dryer", "dishwasher"]
    room_id: str
    status: ApplianceStatus = "idle"
    cycle_name: str | None = None
    phase: str | None = None
    phases: list[str] = Field(default_factory=list)
    progress_pct: int | None = Field(default=0, ge=0, le=100)
    remaining_minutes: int | None = 0
    door_open: bool | None = False
    power_w: float | None = 0.0
    completed_at: datetime | None = None


# --- Internet, Network Monitoring & Host Status ---


class ProbeTarget(BaseModel):
    name: str
    host: str
    latency_ms: float | None = None
    packet_loss_pct: float = 0.0
    online: bool = True


class NetworkStatus(BaseModel):
    speedtest_provider: Literal["home_assistant", "macos"] | None = None
    jitter_history: list[HistoryPoint] = Field(default_factory=list)
    packet_loss_history: list[HistoryPoint] = Field(default_factory=list)
    wan_online: bool | None = True
    supports_speedtest: bool = True
    isp_name: str = "Home Fiber"
    public_ip_masked: str = "•••.•••.42.18"
    download_mbps: float | None = 0.0
    upload_mbps: float | None = 0.0
    latency_ms: float | None = 0.0
    jitter_ms: float | None = 0.0
    packet_loss_pct: float | None = 0.0
    dns_blocked_pct: float | None = None
    connected_clients: int | None = 0
    uptime_pct_24h: float | None = 99.98
    probes: list[ProbeTarget] = Field(default_factory=list)
    latency_history: list[HistoryPoint] = Field(default_factory=list)
    last_speedtest: datetime | None = None


class HostHealth(BaseModel):
    hostname: str = "home-mac-mini"
    platform: str = "macOS (Dedicated Host)"
    cpu_pct: float = 0.0
    memory_pct: float = 0.0
    disk_pct: float = 0.0
    uptime_seconds: int | None = 0
    ha_connected: bool = True
    ha_local: bool = False
    ha_mode: Literal["demo", "ha"] = "demo"
    ha_latency_ms: float | None = None
    mesh_vpn_status: Literal["connected", "local_only", "degraded"] | None = "connected"


# --- General IoT Constellation & Watchdog ---


class IoTDevice(BaseModel):
    id: str
    name: str
    room_id: str
    category: Literal["lock", "cover", "plug", "switch", "sensor", "presence"]
    state: str
    requires_confirm: bool = False
    battery_pct: int | None = None
    online: bool = True
    power_w: float | None = None
    last_seen: datetime | None


class ActivityEvent(BaseModel):
    id: str
    timestamp: datetime
    domain: Literal[
        "security", "climate", "lights", "media", "appliances", "network", "devices", "system"
    ]
    severity: Literal["info", "warning", "critical"] = "info"
    title: str
    detail: str
    actor: str = "dashboard"


# --- Full Dashboard Snapshot ---


class DashboardAlert(BaseModel):
    id: str
    severity: Literal["info", "warning", "critical"]
    domain: str
    title: str
    message: str


class DashboardSnapshot(BaseModel):
    generated_at: datetime
    mode: Literal["demo", "ha"]
    home_name: str = "Cardoni Home"
    rooms: list[RoomSummary] = Field(default_factory=list)
    security: SecuritySystem
    climate: ClimateState
    lights: list[LightEntity] = Field(default_factory=list)
    light_zones: list[LightZone] = Field(default_factory=list)
    scenes: list[SceneEntity] = Field(default_factory=list)
    media_players: list[MediaPlayer] = Field(default_factory=list)
    appliances: list[Appliance] = Field(default_factory=list)
    network: NetworkStatus
    host: HostHealth
    devices: list[IoTDevice] = Field(default_factory=list)
    alerts: list[DashboardAlert] = Field(default_factory=list)
    recent_events: list[ActivityEvent] = Field(default_factory=list)


# --- Control Commands ---


class AlarmCommand(BaseModel):
    action: Literal["disarm", "arm_home", "arm_away"]
    pin: str | None = None
    confirmed: bool = False


class ThermostatCommand(BaseModel):
    target_temp_f: float | None = Field(default=None, allow_inf_nan=False)
    target_temp_low_f: float | None = Field(default=None, allow_inf_nan=False)
    target_temp_high_f: float | None = Field(default=None, allow_inf_nan=False)
    hvac_mode: HvacMode | None = None
    preset_mode: ClimateChoice | None = None
    fan_mode: ClimateChoice | None = None


class LightCommand(BaseModel):
    is_on: bool | None = None
    brightness_pct: int | None = Field(default=None, ge=0, le=100)
    color_temp_k: int | None = Field(default=None, ge=1000, le=10000)
    rgb_color: RgbColor | None = None

    @model_validator(mode="after")
    def single_color_mode(self) -> Self:
        if self.rgb_color is not None and self.color_temp_k is not None:
            raise ValueError("Choose either an RGB color or a white temperature.")
        return self


class RoomLightsCommand(BaseModel):
    is_on: bool
    brightness_pct: int | None = Field(default=None, ge=0, le=100)


class MediaCommand(BaseModel):
    action: Literal[
        "play",
        "pause",
        "toggle",
        "next",
        "previous",
        "set_volume",
        "mute",
        "unmute",
        "select_source",
    ]
    volume_pct: int | None = Field(default=None, ge=0, le=100)
    source: str | None = Field(default=None, max_length=256)


class MediaGroupCommand(BaseModel):
    leader_id: str
    member_ids: list[str] = Field(max_length=100)


class DeviceCommand(BaseModel):
    action: Literal["toggle", "turn_on", "turn_off", "lock", "unlock", "open", "close"]
    pin: str | None = None
    confirmed: bool = False


class CommandResult(BaseModel):
    ok: bool
    message: str
    entity_id: str | None = None
    details: dict[str, Any] = Field(default_factory=dict)
