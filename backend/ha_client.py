"""Async Home Assistant WebSocket & REST client with entity normalization.

Connects to Home Assistant's WebSocket API (`ws://<host>/api/websocket`),
hydrates entity states, subscribes to `state_changed` events, maintains a
heartbeat ping with exponential-backoff reconnection, and normalizes raw HA
states + `config/home.yaml` mappings into the typed `DashboardSnapshot` schema.

SECURITY: `HA_TOKEN` is never logged, serialized, or exposed in errors.
"""

from __future__ import annotations

import asyncio
import json
import logging
import math
import re
import time
import uuid
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from typing import Any, get_args
from urllib.parse import urlparse

import httpx
import websockets

from backend.config import Settings, is_secure_endpoint
from backend.models import (
    ActivityEvent,
    AlarmState,
    Appliance,
    ClimateState,
    CommandResult,
    DashboardAlert,
    DashboardSnapshot,
    HistoryPoint,
    HostHealth,
    HvacAction,
    HvacMode,
    IoTDevice,
    LightCommand,
    LightEntity,
    LightZone,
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
from backend.security import mask_ip

logger = logging.getLogger(__name__)
# The library's DEBUG frames include the HA auth token, alarm codes and HA state.
_wire_log = logging.Logger("ha_transport")
_wire_log.disabled = True


def _to_ws_url(ha_url: str) -> str:
    parsed = urlparse(ha_url.strip().rstrip("/"))
    if (
        parsed.scheme not in ("http", "https")
        or not parsed.hostname
        or parsed.username is not None
        or parsed.password is not None
        or parsed.path
        or parsed.params
        or parsed.query
        or parsed.fragment
    ):
        raise ValueError("Use a Home Assistant origin without credentials, path, or query.")
    scheme = "wss" if parsed.scheme == "https" else "ws"
    return f"{scheme}://{parsed.netloc}/api/websocket"


@asynccontextmanager
async def ha_websocket(ha_url: str, token: str) -> AsyncIterator[Any]:
    """One authenticated socket, shared by setup and normal operation."""
    if not is_secure_endpoint(ha_url):
        raise ValueError("Use HTTPS or a loopback address for Home Assistant.")
    uri = _to_ws_url(ha_url)
    parsed = urlparse(uri)
    # An explicit host/port blocks cross-origin redirects in websockets.
    opts = {"proxy": None} if int(websockets.__version__.split(".")[0]) >= 15 else {}
    connection = websockets.connect(
        uri,
        host=parsed.hostname,
        port=parsed.port or (443 if parsed.scheme == "wss" else 80),
        open_timeout=10,
        ping_interval=None,
        close_timeout=5,
        max_size=16 * 1024 * 1024,
        logger=_wire_log,
        **opts,
    )
    async with connection as ws:
        if connection.uri != uri:
            raise ConnectionError("Home Assistant redirected the connection.")
        async with asyncio.timeout(12):
            if json.loads(await ws.recv()).get("type") != "auth_required":
                raise ConnectionError("Unexpected Home Assistant handshake.")
            await ws.send(json.dumps({"type": "auth", "access_token": token}))
            if json.loads(await ws.recv()).get("type") != "auth_ok":
                raise PermissionError("Home Assistant authentication failed.")
        yield ws


def _parse_dt(value: Any) -> datetime | None:
    if isinstance(value, str) and value:
        try:
            value = datetime.fromisoformat(value)
        except ValueError:
            return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=UTC)
    return None


def _to_float(value: Any, default: float | None = None) -> float | None:
    try:
        val = float(value)
        return val if math.isfinite(val) else default
    except (TypeError, ValueError, OverflowError):
        return default


def _to_int(value: Any, default: int | None = None) -> int | None:
    f = _to_float(value)
    return int(round(f)) if f is not None else default


def _minutes(value: str | None, unit: str | None, now: datetime) -> int | None:
    """LG ThinQ reports an end timestamp and a duration; support older H:MM durations too."""
    if not value:
        return None
    stamp = _parse_dt(value) if "T" in value else None
    if stamp is not None:
        return max(0, math.ceil((stamp - now).total_seconds() / 60))
    duration = re.fullmatch(r"(\d{1,3}):([0-5]\d)(?::([0-5]\d))?", value)
    if duration:
        return int(duration[1]) * 60 + int(duration[2]) + int(int(duration[3] or 0) > 0)
    v = _to_float(value)
    if v is None or v < 0 or v > 1e7:
        return None
    return math.ceil(v * {"s": 1 / 60, "h": 60, "ms": 1 / 60000}.get(unit, 1))


def _valid_id(eid: Any, domain: str) -> bool:
    return isinstance(eid, str) and bool(re.fullmatch(rf"{domain}\.[a-z0-9_]+", eid))


def _unavailable() -> CommandResult:
    return CommandResult(ok=False, message="Device not found or unavailable.")


def _strings(values: Any) -> list[str]:
    return [v for v in values if isinstance(v, str)] if isinstance(values, list) else []


# Keep only what this adapter reads. HA camera attributes can include signed
# recording URLs and bearer tokens. Trackers can carry precise coordinates.
_ATTRIBUTES = {
    "alarm_control_panel": {"changed_by", "code_arm_required"},
    "binary_sensor": {"device_class"},
    "climate": {
        "current_temperature",
        "current_humidity",
        "temperature",
        "temperature_unit",
        "target_temp_step",
        "supported_features",
        "target_temp_low",
        "target_temp_high",
        "min_temp",
        "max_temp",
        "hvac_action",
        "preset_mode",
        "fan_mode",
        "hvac_modes",
        "preset_modes",
        "fan_modes",
    },
    "light": {
        "entity_id",
        "brightness",
        "color_temp_kelvin",
        "color_temp",
        "rgb_color",
        "color_mode",
        "supported_color_modes",
        "min_color_temp_kelvin",
        "max_color_temp_kelvin",
    },
    "media_player": {
        "media_title",
        "media_artist",
        "media_album_name",
        "media_duration",
        "media_position",
        "media_position_updated_at",
        "source",
        "source_list",
        "group_members",
        "volume_level",
        "is_volume_muted",
        "supported_features",
    },
    "sensor": {"unit_of_measurement"},
    "select": {"options"},
    "weather": {"temperature", "temperature_unit"},
}


def _project_state(eid: str, raw: dict[str, Any]) -> dict[str, Any]:
    projected = {key: raw.get(key) for key in ("state", "last_changed", "last_updated")}
    attrs = raw.get("attributes")
    allowed = _ATTRIBUTES.get(eid.partition(".")[0], set())
    if allowed and isinstance(attrs, dict):
        projected["attributes"] = {k: attrs[k] for k in allowed if k in attrs}
    if eid.startswith("sensor.") and isinstance(attrs, dict):
        # Keep only a recognized event type, never arbitrary provider data.
        category = attrs.get("category")
        if category in ("motion", "ding", "on_demand"):
            projected["activity_kind"] = category
    if eid.startswith("camera.") and isinstance(attrs, dict):
        # HA's Ring camera extracts a frame from the latest recording. Neither
        # the signed recording URL nor its identifier may enter our cache.
        url = attrs.get("video_url")
        projected["recording_available"] = isinstance(url, str) and bool(url.strip())
        projected["ring_camera"] = "video_url" in attrs and "last_video_id" in attrs
    return projected


def mapped_ids(value: Any) -> set[str]:
    """Limit the retained HA state cache and broadcasts to explicit mappings."""
    if isinstance(value, dict):
        return {
            eid
            for k, v in value.items()
            for eid in (
                [v]
                if isinstance(v, str) and str(k).endswith(("entity", "entity_id"))
                else mapped_ids(v)
            )
        }
    if isinstance(value, list):
        return {eid for item in value for eid in mapped_ids(item)}
    return set()


# Home Assistant MediaPlayerEntityFeature masks. Each command must be supported.
_MEDIA_FEATURES = {
    "play": 16384,
    "pause": 1,
    "previous": 16,
    "next": 32,
    "set_volume": 4,
    "mute": 8,
    "unmute": 8,
    "select_source": 2048,
}
MEDIA_GROUPING = 524288
_COLOR_MODES = {"xy", "hs", "rgb", "rgbw", "rgbww"}
_RUNNING = {
    "running",
    "working",
    "wash",
    "washing",
    "rinse",
    "rinsing",
    "spin",
    "spinning",
    "dry",
    "drying",
    "heat",
    "heating",
    "cooling",
    "cool_down",
    "end_cooling",
    "cleaning",
    "detecting",
    "prewash",
    "soaking",
    "presteam",
    "steam",
    "steam_softening",
    "sterilize",
    "refreshing",
    "wrinkle_care",
    "dispensing",
    "softening",
    "rinse_hold",
    "add_drain",
    "night_dry",
    "smart_grid_run",
    "display_loadsize",
    "detergent_amount",
    "draining",
}
_DONE = {"end", "complete", "completed", "done", "finished", "running_end", "cleaning_is_done"}
_IDLE = {
    "off",
    "idle",
    "power_off",
    "power_on",
    "initial",
    "initializing",
    "standby",
    "ready",
    "sleep",
    "cancel",
}


class HomeAssistantClient:
    """Async Home Assistant WebSocket + REST client and DashboardSnapshot normalizer."""

    def __init__(
        self,
        settings: Settings,
        on_state_change: Callable[[], Awaitable[None]] | None = None,
    ) -> None:
        self._settings = settings
        self._ha_url = settings.ha_url.strip().rstrip("/")
        self._ha_local = self._ha_url in {"http://127.0.0.1:8123", "http://localhost:8123"}
        self._ws_url = _to_ws_url(self._ha_url)
        self._token = settings.ha_token.strip()
        self._home_config: dict[str, Any] = settings.load_home_config()
        self._on_state_change = on_state_change
        self._mapped = mapped_ids(self._home_config)
        security = self._home_config.get("security") or {}
        self._motion_sources = {
            camera["motion_entity"]: camera.get("name", camera["entity_id"])
            for camera in security.get("cameras") or []
            if camera.get("motion_entity")
        }
        self._activity_sources = {
            camera["activity_entity"]: camera
            for camera in security.get("cameras") or []
            if camera.get("activity_entity")
        }
        self._motion_times: dict[str, datetime] = {}
        self._camera_slots = asyncio.Semaphore(2)
        self._history: dict[str, list[HistoryPoint]] = {}
        self._acknowledged: dict[str, datetime | None] = {}
        self._start_after: dict[str, float] = {}
        self._temperature_unit = "°F"

        self._states: dict[str, dict[str, Any]] = {}
        self._events: list[ActivityEvent] = []
        self._connected = False
        self._latency_ms: float | None = None
        self._stop_event = asyncio.Event()
        self._ws: Any = None
        self._msg_id = 0
        self._pending: dict[int, asyncio.Future[dict[str, Any]]] = {}
        self._send_lock = asyncio.Lock()
        self._group_lock = asyncio.Lock()

    def __repr__(self) -> str:
        return f"HomeAssistantClient(connected={self._connected})"

    @property
    def connected(self) -> bool:
        return self._connected

    @property
    def latency_ms(self) -> float | None:
        return self._latency_ms

    @property
    def states(self) -> dict[str, dict[str, Any]]:
        return self._states

    def _next_id(self) -> int:
        self._msg_id += 1
        return self._msg_id

    def _record_event(
        self,
        domain: str,
        title: str,
        detail: str,
        severity: str = "info",
        actor: str = "ha",
        timestamp: datetime | None = None,
    ) -> None:
        self._events.insert(
            0,
            ActivityEvent(
                id=f"ha_{uuid.uuid4().hex[:8]}",
                timestamp=timestamp or datetime.now(UTC),
                domain=domain,  # type: ignore[arg-type]
                severity=severity,  # type: ignore[arg-type]
                title=title,
                detail=detail,
                actor=actor,
            ),
        )
        del self._events[50:]

    # ------------------------------------------------------------------
    # WebSocket Lifecycle
    # ------------------------------------------------------------------

    async def stop(self) -> None:
        """Signal background loop to stop and close any active socket."""
        self._stop_event.set()
        if self._ws is not None:
            try:
                await self._ws.close()
            except Exception:
                pass
        self._connected = False

    async def _send_ws_command(
        self, payload: dict[str, Any], timeout_s: float = 10.0
    ) -> dict[str, Any]:
        socket = self._ws
        async with asyncio.timeout(timeout_s):
            async with self._send_lock:
                # Never carry a queued command across a disconnect and re-auth.
                if socket is None or socket is not self._ws or not self._connected:
                    raise ConnectionError("Home Assistant WebSocket is not connected")
                msg_id = self._next_id()
                future = asyncio.get_running_loop().create_future()
                self._pending[msg_id] = future
                try:
                    await socket.send(json.dumps({**payload, "id": msg_id}))
                except BaseException:
                    self._pending.pop(msg_id, None)
                    raise
            try:
                return await future
            finally:
                self._pending.pop(msg_id, None)

    async def _heartbeat_loop(self) -> None:
        while not self._stop_event.is_set() and self._connected:
            await asyncio.sleep(25.0)
            if not self._connected or self._stop_event.is_set():
                break
            try:
                start = time.perf_counter()
                await self._send_ws_command({"type": "ping"}, timeout_s=8.0)
                self._latency_ms = round((time.perf_counter() - start) * 1000.0, 1)
                await self._notify()
            except Exception as exc:
                logger.warning("Home Assistant heartbeat ping failed: %s", type(exc).__name__)
                if self._ws is not None:
                    try:
                        await self._ws.close()
                    except Exception:
                        pass
                break

    async def _hydrate(self, ws: Any) -> None:
        """Subscribe before fetching the initial tree so concurrent changes aren't lost."""

        async def request(kind: str, **fields: str) -> Any:
            request_id = self._next_id()
            await ws.send(json.dumps({"id": request_id, "type": kind, **fields}))
            while True:
                message = json.loads(await ws.recv())
                # Events queued before get_states are superseded by its response.
                if message.get("id") == request_id and message.get("type") == "result":
                    if not message.get("success"):
                        raise RuntimeError("Home Assistant initialization failed.")
                    return message.get("result")

        async with asyncio.timeout(30):
            config = await request("get_config")
            self._temperature_unit = (config.get("unit_system") or {}).get("temperature", "°F")
            await request("subscribe_events", event_type="state_changed")
            states = await request("get_states")
            self._states = {
                item["entity_id"]: _project_state(item["entity_id"], item)
                for item in states
                if isinstance(item, dict) and item.get("entity_id") in self._mapped
            }
            for eid in self._motion_sources:
                self._remember_motion(eid)

    async def _notify(self) -> None:
        if self._on_state_change:
            try:
                await self._on_state_change()
            except Exception as exc:
                logger.warning("Could not publish the HA snapshot (%s)", type(exc).__name__)

    def _remember_motion(self, eid: str) -> datetime | None:
        value = self._value(eid)
        if value == "on":
            value = self._states[eid].get("last_changed")
        timestamp = _parse_dt(value)
        if timestamp:
            self._motion_times[eid] = timestamp
        return timestamp

    def _record_change(self, eid: str) -> None:
        # Record semantic changes only. Command receipts are persisted by the API.
        value = self._value(eid)
        if eid in self._motion_sources and self._remember_motion(eid):
            self._record_event("security", self._motion_sources[eid], "Motion detected.")
        if eid in self._activity_sources and (timestamp := _parse_dt(value)):
            camera = self._activity_sources[eid]
            kind = self._states[eid].get("activity_kind")
            if kind != "motion" or not self._push_available(camera.get("motion_entity")):
                detail = {
                    "motion": "Motion detected",
                    "ding": "Doorbell rang",
                    "on_demand": "Live view opened",
                }.get(kind, "Camera activity")
                self._record_event(
                    "security",
                    camera.get("name", "Camera"),
                    f"{detail} · Ring history",
                    timestamp=timestamp,
                )
        if eid.startswith("alarm_control_panel.") and value in get_args(AlarmState):
            self._record_event(
                "security",
                "Alarm state changed",
                value.replace("_", " ").title(),
                severity="critical" if value == "triggered" else "info",
            )
        for app in self._home_config.get("appliances") or []:
            if app.get("state_entity") != eid or not value:
                continue
            name = app.get("name", app["id"])
            if value.lower() in _DONE:
                self._record_event("appliances", f"{name} finished", "Cycle complete.")
            elif value.lower() in ("error", "power_fail", "fault"):
                self._record_event(
                    "appliances", name, "Check the appliance for details.", "warning"
                )

    async def _receive(self, message: dict[str, Any]) -> None:
        if message.get("type") == "event":
            data = (message.get("event") or {}).get("data") or {}
            eid = data.get("entity_id")
            if eid not in self._mapped:
                return
            previous = self._state_val(eid)
            state = data.get("new_state")
            if isinstance(state, dict):
                self._states[eid] = _project_state(eid, state)
                if previous != self._state_val(eid):
                    self._record_change(eid)
            else:
                self._states.pop(eid, None)
            await self._notify()
        elif message.get("type") in {"result", "pong"}:
            fut = self._pending.get(message.get("id"))
            if fut and not fut.done():
                fut.set_result(message)

    async def run_forever(self) -> None:
        if not self._token:
            logger.warning("HA_TOKEN is not configured; Home Assistant client is idle.")
            return
        if not is_secure_endpoint(self._ha_url):
            logger.warning("Use HTTPS or a loopback address for Home Assistant.")
            return
        backoff = 1.0
        while not self._stop_event.is_set():
            workers: list[asyncio.Task[None]] = []
            try:
                async with ha_websocket(self._ha_url, self._token) as ws:
                    await self._hydrate(ws)
                    self._ws = ws
                    self._connected = True
                    backoff = 1.0
                    await self._notify()
                    workers = [
                        asyncio.create_task(self._heartbeat_loop()),
                        asyncio.create_task(self._history_loop()),
                    ]
                    async for raw in ws:
                        if self._stop_event.is_set():
                            break
                        await self._receive(json.loads(raw))
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                logger.warning(
                    "Home Assistant WS disconnected (%s); retry in %.1fs",
                    type(exc).__name__,
                    backoff,
                )
            finally:
                self._connected = False
                self._ws = None
                self._latency_ms = None
                self._states.clear()
                self._history.clear()
                for fut in list(self._pending.values()):
                    if not fut.done():
                        fut.set_exception(ConnectionError("Home Assistant disconnected"))
                self._pending.clear()
                for worker in workers:
                    worker.cancel()
                await asyncio.gather(*workers, return_exceptions=True)
                if not self._stop_event.is_set():
                    await self._notify()

            if not self._stop_event.is_set():
                try:
                    await asyncio.wait_for(self._stop_event.wait(), timeout=backoff)
                except TimeoutError:
                    pass
                backoff = min(backoff * 2.0, 60.0)

    async def _get_bytes(
        self,
        path: str,
        kinds: set[str],
        limit: int,
        params: dict[str, str] | None = None,
    ) -> tuple[bytes, str] | None:
        """Bound both wall time and response size. Never forward auth via redirects/proxies."""
        if not self._connected or not self._token or not is_secure_endpoint(self._ha_url):
            return None
        headers = {"Authorization": f"Bearer {self._token}", "Accept-Encoding": "identity"}
        try:
            async with (
                asyncio.timeout(18),
                httpx.AsyncClient(
                    trust_env=False,
                    follow_redirects=False,
                    timeout=12.0,
                ) as client,
                client.stream(
                    "GET",
                    f"{self._ha_url}/api/{path}",
                    headers=headers,
                    params=params,
                ) as resp,
            ):
                mime = resp.headers.get("content-type", "").partition(";")[0].strip().lower()
                if (
                    resp.status_code != 200
                    or mime not in kinds
                    or resp.headers.get("content-encoding", "identity") != "identity"
                ):
                    return None
                content = bytearray()
                async for chunk in resp.aiter_bytes(chunk_size=65536):
                    if len(content) + len(chunk) > limit:
                        return None
                    content.extend(chunk)
                return bytes(content), mime
        except (TimeoutError, httpx.HTTPError):
            return None

    def _push_available(self, eid: str | None) -> bool | None:
        if not eid:
            return None
        # An event entity has state unknown before the first event.
        return self._connected and self._state_val(eid) not in (None, "unavailable")

    def _camera(self, cfg: dict[str, Any]) -> SecurityCamera:
        eid = cfg.get("entity_id", "")
        raw = self._states.get(eid) or {}
        state = self._value(eid)
        online = self._connected and _valid_id(eid, "camera") and state not in (None, "", "off")
        ring = cfg.get("provider") == "ring" or raw.get("ring_camera") is True
        preview = online and (not ring or raw.get("recording_available") is True)
        # Only a reviewed Ring Live View entity may launch HA's own player.
        # A signed recording attribute alone never authorizes a link.
        live_view = (
            online
            and self._ha_local
            and cfg.get("provider") == "ring"
            and cfg.get("live_view") is True
            and not eid.endswith("_last_recording")
        )
        motion_id = cfg.get("motion_entity")
        motion = _parse_dt(self._value(motion_id)) or self._motion_times.get(motion_id)
        if self._binary(motion_id):
            motion = _parse_dt(self._states[motion_id].get("last_changed"))
        activity_id = cfg.get("activity_entity")
        activity = _parse_dt(self._value(activity_id))
        kind = self._states[activity_id].get("activity_kind", "activity") if activity else None
        if activity and kind == "motion" and (not motion or activity > motion):
            motion = activity
        if motion and (not activity or motion > activity):
            activity, kind = motion, "motion"
        return SecurityCamera(
            last_activity=activity,
            activity_kind=kind,
            motion_feed_available=self._push_available(motion_id),
            id=eid,
            name=cfg.get("name", eid),
            room_id=cfg.get("room_id", "entryway"),
            status="offline" if not online else "recording" if state == "recording" else "online",
            last_motion=motion,
            snapshot_source="ring_recording" if ring else "camera",
            snapshot_url=f"/api/cameras/{eid}/snapshot" if preview else None,
            live_view_available=live_view,
            battery_pct=_to_int(self._state_val(cfg.get("battery_entity"))),
        )

    async def camera_snapshot(self, camera_id: str) -> tuple[bytes, str] | None:
        cameras = (self._home_config.get("security") or {}).get("cameras") or []
        cfg = self._target(camera_id, "camera", cameras)
        if not cfg:
            return None
        signatures = {"image/jpeg": b"\xff\xd8\xff", "image/png": b"\x89PNG\r\n\x1a\n"}
        async with self._camera_slots:
            if self._camera(cfg).snapshot_url is None:
                return None
            result = await self._get_bytes(
                f"camera_proxy/{camera_id}", set(signatures), 5 * 1024 * 1024
            )
        if (
            result
            and result[0].startswith(signatures[result[1]])
            and self._camera(cfg).snapshot_url
        ):
            return result
        return None

    async def _history_loop(self) -> None:
        """Backfill the last day from Recorder, then refresh in 10-minute batches."""
        climate = self._home_config.get("climate") or {}
        ids = [
            cfg.get("entity_id")
            for cfg in climate.get("thermostats") or []
            if _valid_id(cfg.get("entity_id"), "climate")
        ] + [
            cfg.get("temperature_entity")
            for cfg in climate.get("room_sensors") or []
            if _valid_id(cfg.get("temperature_entity"), "sensor")
        ]
        if not ids:
            return
        while True:
            for offset in range(0, len(ids), 12):
                try:
                    await self._refresh_history(ids[offset : offset + 12])
                except (ValueError, TypeError, AttributeError):
                    logger.warning("Home Assistant returned invalid climate history.")
            await self._notify()
            await asyncio.sleep(600)

    async def _refresh_history(self, ids: list[str]) -> None:
        start = datetime.now(UTC) - timedelta(days=1)
        data = await self._get_bytes(
            f"history/period/{start.isoformat()}",
            {"application/json"},
            8 * 1024 * 1024,
            params={"filter_entity_id": ",".join(ids), "significant_changes_only": "0"},
        )
        if not data:
            return
        batch = json.loads(data[0])
        if not isinstance(batch, list):
            raise ValueError("Invalid Home Assistant history batch.")
        # A successful response may omit entities with no points in the window.
        refreshed: dict[str, list[HistoryPoint]] = {eid: [] for eid in ids}
        for series in batch:
            if not series or not isinstance(series, list):
                continue
            eid = series[0].get("entity_id")
            if eid not in ids:
                continue
            points: dict[int, HistoryPoint] = {}
            for item in series:
                timestamp = _parse_dt(item.get("last_updated") or item.get("last_changed"))
                if timestamp is None or timestamp < start:
                    continue
                value = (
                    (item.get("attributes") or {}).get("current_temperature")
                    if eid.startswith("climate.")
                    else item.get("state")
                )
                temp = self._fahrenheit(eid, value)
                if temp is not None:
                    points[int(timestamp.timestamp()) // 600] = HistoryPoint(
                        timestamp=timestamp, value=temp
                    )
            refreshed[eid] = list(points.values())[-145:]
        self._history.update(refreshed)

    def _history_24h(self, eid: str) -> list[HistoryPoint]:
        # Recorder may be unreachable. Even between polls the window keeps moving.
        now = datetime.now(UTC)
        start = now - timedelta(days=1)
        return [p for p in self._history.get(eid, []) if start <= p.timestamp <= now]

    async def call_service(
        self,
        domain: str,
        service: str,
        service_data: dict[str, Any] | None = None,
    ) -> CommandResult:
        """Send once. A lost acknowledgement is ambiguous and must never replay a command."""
        data = dict(service_data or {})
        target = data.pop("entity_id", None)
        ids = target if isinstance(target, list) else [target]
        if (
            not self._connected
            or not ids
            or not all(
                isinstance(eid, str)
                and eid in self._mapped
                and (domain != "light" or self._individual_light(eid))
                and _valid_id(eid, "sensor" if domain == "homeassistant" else domain)
                for eid in ids
            )
        ):
            return _unavailable()
        try:
            res = await self._send_ws_command(
                {
                    "type": "call_service",
                    "domain": domain,
                    "service": service,
                    "service_data": data,
                    "target": {"entity_id": target},
                },
                timeout_s=90 if service == "update_entity" else 12,
            )
        except Exception:
            return CommandResult(
                ok=False, message="No acknowledgement. Check device state before retrying."
            )
        if res.get("success") is not True:
            # Error payloads can echo service data including alarm codes.
            return CommandResult(ok=False, message="Home Assistant rejected the action.")
        return CommandResult(
            ok=True,
            message="Home Assistant accepted the action.",
            entity_id=target if isinstance(target, str) else None,
        )

    def _target(
        self, eid: str, domain: str, configs: list[dict[str, Any]]
    ) -> dict[str, Any] | None:
        if self._connected and _valid_id(eid, domain) and self._is_online(eid):
            return next((cfg for cfg in configs if cfg.get("entity_id") == eid), None)
        return None

    # ------------------------------------------------------------------
    # Domain Control Helpers (mapped to HA services)
    # ------------------------------------------------------------------

    async def set_alarm(self, action: str, actor: str = "dashboard") -> CommandResult:
        eid = (self._home_config.get("security") or {}).get("alarm_entity_id")
        if (
            not self._connected
            or not _valid_id(eid, "alarm_control_panel")
            or not self._is_online(eid)
        ):
            return _unavailable()
        service = {
            "disarm": "alarm_disarm",
            "arm_home": "alarm_arm_home",
            "arm_away": "alarm_arm_away",
        }.get(action)
        if not service:
            return CommandResult(ok=False, message="Unsupported alarm action.")
        payload = {"entity_id": eid}
        code = self._settings.ha_alarm_code
        if code and (action == "disarm" or self._state_attrs(eid).get("code_arm_required", True)):
            payload["code"] = code
        return await self.call_service("alarm_control_panel", service, payload)

    async def control_thermostat(self, thermostat_id: str, cmd: ThermostatCommand) -> CommandResult:
        configs = (self._home_config.get("climate") or {}).get("thermostats") or []
        cfg = self._target(thermostat_id, "climate", configs)
        thermostat = self._thermostat(cfg) if cfg else None
        if not thermostat or not thermostat.online:
            return _unavailable()
        changes: list[tuple[str, dict[str, Any]]] = []
        for field, choice, options in (
            ("hvac_mode", cmd.hvac_mode, thermostat.hvac_modes),
            ("preset_mode", cmd.preset_mode, thermostat.preset_modes),
            ("fan_mode", cmd.fan_mode, thermostat.fan_modes),
        ):
            if choice is None:
                continue
            if choice not in (options or []):
                # Older clients lower-cased fan/preset names. Preserve the provider's spelling.
                matches = [v for v in options or [] if v.casefold() == choice.casefold()]
                if len(matches) != 1:
                    return CommandResult(ok=False, message="Unsupported thermostat setting.")
                choice = matches[0]
            changes.append(("set_" + field, {field: choice}))

        temp, low, high = cmd.target_temp_f, cmd.target_temp_low_f, cmd.target_temp_high_f
        targets: dict[str, float] = {}
        if low is not None or high is not None:
            if (
                temp is not None
                or low is None
                or high is None
                or low >= high
                or thermostat.target_temp_low_f is None
                or thermostat.target_temp_high_f is None
            ):
                return CommandResult(ok=False, message="Choose both limits of a valid range.")
            targets = {"target_temp_low": low, "target_temp_high": high}
        elif temp is not None:
            if thermostat.target_temp_f is None:
                return CommandResult(ok=False, message="This thermostat has no single target.")
            targets = {"temperature": temp}
        if targets:
            if not all(
                thermostat.min_temp_f <= v <= thermostat.max_temp_f for v in targets.values()
            ):
                return CommandResult(ok=False, message="Temperature outside thermostat limits.")
            step = thermostat.target_temp_step_f
            if step is not None:
                for value in targets.values():
                    offset = value - thermostat.min_temp_f
                    if abs(offset - round(offset / step) * step) > 0.051:
                        return CommandResult(ok=False, message=f"Use {step:g}°F temperature steps.")
            if self._celsius(thermostat_id):
                targets = {key: round((v - 32) * 5 / 9, 1) for key, v in targets.items()}
                if low is not None and targets["target_temp_low"] >= targets["target_temp_high"]:
                    return CommandResult(ok=False, message="Choose a wider temperature range.")
            changes.append(("set_temperature", targets))
        if not changes:
            return CommandResult(ok=False, message="Choose a thermostat setting.")
        for service, payload in changes:
            result = await self.call_service(
                "climate", service, {"entity_id": thermostat_id, **payload}
            )
            if not result.ok:
                return result
        return result

    def _individual_light(self, eid: str) -> bool:
        # A Hue Room or Zone can cover the entire home. Never send an
        # aggregate entity, even if an old mapping lists it as a bulb.
        return (
            _valid_id(eid, "light")
            and "entity_id" not in self._state_attrs(eid)
            and all(eid != z.get("entity_id") for z in self._home_config.get("light_zones") or [])
        )

    def _fixtures(self) -> list[LightEntity]:
        configs = {
            item["entity_id"]: item
            for item in self._home_config.get("lights") or []
            if self._individual_light(item.get("entity_id"))
        }
        return [self._light(cfg) for cfg in configs.values()]

    def _zones(self, lights: list[LightEntity]) -> list[LightZone]:
        zones = []
        for cfg in self._home_config.get("light_zones") or []:
            eid = cfg.get("entity_id", "")
            if not _valid_id(eid, "light"):
                continue
            members = set(_strings(self._state_attrs(eid).get("entity_id")))
            active = self._connected and self._state_val(eid) in {"on", "off"}
            zones.append(
                LightZone(
                    id=f"zone:{eid}",
                    name=cfg.get("name", eid),
                    light_ids=[lt.id for lt in lights if active and lt.id in members],
                )
            )
        return zones

    async def control_light(self, light_id: str, cmd: LightCommand) -> CommandResult:
        cfg = self._target(light_id, "light", self._home_config.get("lights") or [])
        if (
            not cfg
            or not self._individual_light(light_id)
            or self._state_val(light_id) not in ("on", "off")
        ):
            return _unavailable()
        light = self._light(cfg)
        if cmd.is_on is False or cmd.brightness_pct == 0:
            result = await self.call_service("light", "turn_off", {"entity_id": light_id})
            if result.ok:
                result.message = f"Turning off {light.name}"
            return result
        if not cmd.model_dump(exclude_none=True):
            return CommandResult(ok=False, message="Choose a light setting.")
        payload: dict[str, Any] = {"entity_id": light_id}
        settings: list[str] = []
        if cmd.brightness_pct is not None:
            if not light.supports_dimming:
                return CommandResult(ok=False, message="This light cannot dim.")
            payload["brightness_pct"] = cmd.brightness_pct
            settings.append(f"{cmd.brightness_pct}%")
        if cmd.color_temp_k is not None:
            if (
                not light.supports_color_temp
                or not light.min_kelvin <= cmd.color_temp_k <= light.max_kelvin
            ):
                return CommandResult(ok=False, message="Unsupported color temperature.")
            payload["color_temp_kelvin"] = cmd.color_temp_k
            settings.append(f"{cmd.color_temp_k} K")
        if cmd.rgb_color is not None:
            if not light.supports_color:
                return CommandResult(ok=False, message="This light does not support RGB colors.")
            payload["rgb_color"] = list(cmd.rgb_color)
            settings.append("Color requested")
        result = await self.call_service("light", "turn_on", payload)
        if result.ok:
            result.message = (
                " · ".join([light.name, *settings]) if settings else f"Turning on {light.name}"
            )
        return result

    async def _set_lights(self, room_id: str | None, cmd: RoomLightsCommand) -> CommandResult:
        if not self._connected:
            return _unavailable()
        lights = self._fixtures()
        zone = None
        if room_id and room_id.startswith("zone:"):
            zone = next((z for z in self._zones(lights) if z.id == room_id), None)
            if not zone:
                return _unavailable()
            lights = [lt for lt in lights if lt.id in zone.light_ids]
        elif room_id is not None:
            lights = [lt for lt in lights if lt.room_id == room_id]
        # Never substitute HA's broad "all" target when no IDs are mapped.
        targets = [lt.id for lt in lights if lt.online and _valid_id(lt.id, "light")]
        if not targets:
            return CommandResult(ok=False, message="No lights are mapped and available.")
        turning_on = cmd.is_on and cmd.brightness_pct != 0
        payload: dict[str, Any] = {"entity_id": targets}
        if turning_on and cmd.brightness_pct is not None:
            if not any(lt.online and lt.supports_dimming for lt in lights):
                return CommandResult(ok=False, message="No dimmable lights are available.")
            payload["brightness_pct"] = cmd.brightness_pct
        result = await self.call_service("light", "turn_on" if turning_on else "turn_off", payload)
        if result.ok:
            count = len(targets)
            skipped = len(lights) - count
            verb = "Turning on" if turning_on else "Turning off"
            room_name = (
                zone.name
                if zone
                else next(
                    (
                        r.get("name")
                        for r in self._home_config.get("rooms") or []
                        if room_id is not None and r.get("id") == room_id
                    ),
                    None,
                )
            )
            prefix = f"{room_name} · " if room_name else ""
            result.message = f"{prefix}{verb} {count} {'light' if count == 1 else 'lights'}"
            if skipped:
                result.message += f" · {skipped} unavailable"
            result.details = {"count": count, "unavailable": skipped}
        return result

    async def control_room_lights(self, room_id: str, cmd: RoomLightsCommand) -> CommandResult:
        return await self._set_lights(room_id, cmd)

    async def all_lights_off(self) -> CommandResult:
        return await self._set_lights(None, RoomLightsCommand(is_on=False))

    async def activate_scene(self, scene_id: str) -> CommandResult:
        # A scene is "unknown" until its first activation.
        scene = next(
            (s for s in self._home_config.get("scenes") or [] if s.get("entity_id") == scene_id),
            None,
        )
        if not scene or not self._scene_available(scene_id):
            return _unavailable()
        result = await self.call_service("scene", "turn_on", {"entity_id": scene_id})
        if result.ok:
            result.message = f"Activating {scene.get('name', scene_id)}"
        return result

    async def control_media(self, player_id: str, cmd: MediaCommand) -> CommandResult:
        cfg = self._target(player_id, "media_player", self._home_config.get("media_players") or [])
        if not cfg:
            return _unavailable()
        player = self._media(cfg)
        action = cmd.action
        if action not in (player.supported_actions or []):
            return CommandResult(ok=False, message="Unsupported playback action.")
        service = {
            "play": "media_play",
            "pause": "media_pause",
            "toggle": "media_play_pause",
            "next": "media_next_track",
            "previous": "media_previous_track",
            "set_volume": "volume_set",
            "mute": "volume_mute",
            "unmute": "volume_mute",
            "select_source": "select_source",
        }[action]
        payload: dict[str, Any] = {"entity_id": player_id}
        if action == "set_volume":
            if cmd.volume_pct is None:
                return CommandResult(ok=False, message="Choose a volume.")
            payload["volume_level"] = cmd.volume_pct / 100
        elif action in ("mute", "unmute"):
            payload["is_volume_muted"] = action == "mute"
        elif action == "select_source":
            if cmd.source not in player.source_list:
                return CommandResult(ok=False, message="Choose an available source.")
            payload["source"] = cmd.source
        return await self.call_service("media_player", service, payload)

    async def set_group(self, leader_id: str, member_ids: list[str]) -> CommandResult:
        if self._group_lock.locked():
            return CommandResult(ok=False, message="A speaker group is already changing.")
        async with self._group_lock:
            return await self._apply_group(leader_id, member_ids)

    async def _apply_group(self, leader_id: str, member_ids: list[str]) -> CommandResult:
        configs = self._home_config.get("media_players") or []
        desired = list(dict.fromkeys(mid for mid in member_ids if mid != leader_id))
        current = _strings(self._state_attrs(leader_id).get("group_members"))
        # Group changes can detach other speakers. Validate the whole plan before sending anything.
        if len(current) > 1 and current[0] != leader_id:
            return CommandResult(ok=False, message="Edit this group from its leader.")
        members = {leader_id, *desired, *current}
        systems = set()
        for eid in members:
            cfg = self._target(eid, "media_player", configs)
            if not cfg or not self._media(cfg).supports_grouping:
                return CommandResult(ok=False, message="Speaker not found or grouping unavailable.")
            peers = _strings(self._state_attrs(eid).get("group_members"))
            if len(peers) > 1 and (peers[0] != leader_id or set(peers) != set(current)):
                return CommandResult(
                    ok=False, message="Detach this speaker from its current group first."
                )
            systems.add((cfg.get("ecosystem", "generic"), cfg.get("grouping_platform")))
        if len(systems) > 1:
            return CommandResult(ok=False, message="Choose speakers from the same system.")
        leaving = [eid for eid in current if eid != leader_id and eid not in desired]
        joining = [eid for eid in desired if eid not in current]
        if leaving:
            result = await self.call_service("media_player", "unjoin", {"entity_id": leaving})
            if not result.ok:
                return result
        if joining:
            # A concurrent external group change can affect speakers outside this plan.
            for eid in [leader_id, *joining]:
                peers = _strings(self._state_attrs(eid).get("group_members"))
                if not self._is_online(eid) or (
                    len(peers) > 1
                    and (eid != leader_id or peers[0] != leader_id or set(peers) - set(current))
                ):
                    return CommandResult(
                        ok=False, message="Speaker group changed. Review it and try again."
                    )
            result = await self.call_service(
                "media_player",
                "join",
                {"entity_id": leader_id, "group_members": joining},
            )
            if not result.ok:
                if leaving:
                    result.message = (
                        "Some speakers may have left the group. Check playback before retrying."
                    )
                return result
        return CommandResult(
            ok=True,
            message="Speaker group update accepted."
            if leaving or joining
            else "Group already set.",
            entity_id=leader_id,
        )

    def _ready_for_start(self, cfg: dict[str, Any], states: dict[str, Any]) -> bool:
        """Allow only an explicit, native Start in a ready cycle with Remote Start enabled."""
        selector = cfg.get("operation_entity")
        sensor = cfg.get("state_entity")
        remote = cfg.get("remote_start_entity")
        door = cfg.get("door_entity")
        if not (
            self.connected
            and cfg.get("appliance_type") in {"washer", "dryer"}
            and _valid_id(selector, "select")
            and _valid_id(sensor, "sensor")
            and _valid_id(remote, "binary_sensor")
            and {selector, sensor, remote} <= self._mapped
        ):
            return False
        mode = states.get(selector) or {}
        return (
            mode.get("state") not in (None, "unavailable")
            and "start" in _strings((mode.get("attributes") or {}).get("options"))
            and (states.get(sensor) or {}).get("state") in {"initial", "ready"}
            and (states.get(remote) or {}).get("state") == "on"
            and (not door or (states.get(door) or {}).get("state") == "off")
        )

    async def _start_native(self, cfg: dict[str, Any]) -> CommandResult:
        # Recheck HA after confirmation. Never repeat a request with an uncertain outcome.
        selector = cfg["operation_entity"]
        if self._start_after.get(selector, 0) > time.monotonic():
            return CommandResult(ok=False, message="Check the machine before starting again.")
        self._start_after[selector] = time.monotonic() + 30
        socket = self._ws
        try:
            reply = await self._send_ws_command({"type": "get_states"}, timeout_s=3)
            if reply.get("success") is not True:
                return _unavailable()
            wanted = {
                cfg.get(k)
                for k in ("operation_entity", "state_entity", "remote_start_entity", "door_entity")
            }
            current = {s["entity_id"]: s for s in reply["result"] if s.get("entity_id") in wanted}
            if (
                socket is not self._ws
                or not self._ready_for_start(cfg, current)
                or not self._ready_for_start(cfg, self._states)
            ):
                return CommandResult(
                    ok=False, message="Start canceled. Check Remote Start and cycle status."
                )
        except (TimeoutError, ConnectionError, TypeError, KeyError, AttributeError):
            return CommandResult(ok=False, message="Unable to verify the cycle. Start canceled.")
        return await self.call_service(
            "select", "select_option", {"entity_id": selector, "option": "start"}
        )

    async def control_appliance(self, appliance_id: str, action: str) -> CommandResult:
        cfg = next(
            (a for a in self._home_config.get("appliances") or [] if a.get("id") == appliance_id),
            None,
        )
        if not self._connected or not cfg:
            return _unavailable()
        appliance = self._appliance(cfg, datetime.now(UTC))
        if action not in (appliance.supported_actions or []):
            return CommandResult(
                ok=False, message="Action unavailable. Check the cycle and remote start setting."
            )
        if action == "acknowledge":
            self._acknowledged[appliance.id] = appliance.completed_at
            return CommandResult(ok=True, message="Cycle alert dismissed.", entity_id=appliance.id)
        if action == "start" and cfg.get("operation_entity"):
            return await self._start_native(cfg)
        return await self.call_service("button", "press", {"entity_id": self._button(cfg, action)})

    async def control_device(
        self, device_id: str, action: str, actor: str = "dashboard"
    ) -> CommandResult:
        cfg = next(
            (d for d in self._home_config.get("devices") or [] if d.get("entity_id") == device_id),
            None,
        )
        if not cfg or not self._connected or not self._is_online(device_id):
            return _unavailable()
        category = cfg.get("category")
        domain = "switch" if category == "plug" else category
        services = {
            "switch": {"toggle": "toggle", "turn_on": "turn_on", "turn_off": "turn_off"},
            "lock": {"lock": "lock", "unlock": "unlock"},
            "cover": {"open": "open_cover", "close": "close_cover"},
        }
        service = services.get(domain, {}).get(action)
        if not service or not _valid_id(device_id, domain):
            return CommandResult(ok=False, message="Unsupported device action.")
        return await self.call_service(domain, service, {"entity_id": device_id})

    @property
    def speedtest_configured(self) -> bool:
        return bool((self._home_config.get("network") or {}).get("download_mbps_entity"))

    def _speedtest_entity(self) -> str | None:
        eid = (self._home_config.get("network") or {}).get("download_mbps_entity")
        return eid if self._connected and _valid_id(eid, "sensor") and eid in self._states else None

    async def run_speedtest(self) -> CommandResult:
        eid = self._speedtest_entity()
        if not eid:
            return CommandResult(
                ok=False, message="Configure a Speedtest.net download sensor first."
            )
        return await self.call_service("homeassistant", "update_entity", {"entity_id": eid})

    # ------------------------------------------------------------------
    # Normalization: Raw HA States + YAML Mapping -> DashboardSnapshot
    # ------------------------------------------------------------------

    def _state_val(self, entity_id: str | None) -> str | None:
        if not entity_id:
            return None
        st = self._states.get(entity_id)
        return str(st.get("state")) if st and st.get("state") is not None else None

    def _state_attrs(self, entity_id: str | None) -> dict[str, Any]:
        if not entity_id:
            return {}
        st = self._states.get(entity_id)
        attrs = st.get("attributes") if st else None
        return attrs if isinstance(attrs, dict) else {}

    def _is_online(self, entity_id: str | None) -> bool:
        val = self._state_val(entity_id)
        return val is not None and val not in ("unavailable", "unknown")

    def _value(self, eid: str | None) -> str | None:
        return self._state_val(eid) if self._is_online(eid) else None

    def _binary(self, eid: str | None) -> bool | None:
        return {"on": True, "off": False}.get(self._state_val(eid))

    def _power(self, eid: str | None) -> float | None:
        value = _to_float(self._state_val(eid))
        unit = self._state_attrs(eid).get("unit_of_measurement", "W")
        if value is None or unit not in ("W", "kW"):
            return None
        return value * 1000 if unit == "kW" else value

    def _celsius(self, eid: str) -> bool:
        climate = self._home_config.get("climate") or {}
        attrs = self._state_attrs(eid)
        unit = attrs.get("temperature_unit") or attrs.get("unit_of_measurement")
        return (unit or climate.get("temperature_unit") or self._temperature_unit) in ("C", "°C")

    def _fahrenheit(self, eid: str, value: Any) -> float | None:
        numeric = _to_float(value)
        if numeric is None:
            return None
        return round(numeric * 1.8 + 32, 1) if self._celsius(eid) else numeric

    def _thermostat(self, cfg: dict[str, Any]) -> Thermostat | None:
        eid = cfg["entity_id"]
        if not self._connected or not _valid_id(eid, "climate"):
            return None
        mode = self._state_val(eid)
        online = mode in get_args(HvacMode)
        attrs = self._state_attrs(eid) if online else {}
        # ClimateEntityFeature. Older sources may supply only values and option lists.
        flags = _to_int(attrs.get("supported_features"))
        single = flags is None or bool(flags & 1)
        dual = flags is None or bool(flags & 2)
        step = _to_float(attrs.get("target_temp_step"))
        step_f = None
        if step is not None and 0.1 <= step <= 10:
            step_f = round(step * (1.8 if self._celsius(eid) else 1), 3)

        def choices(key: str, feature: int) -> list[str]:
            if flags is not None and not flags & feature:
                return []
            values = _strings(attrs.get(key))
            return list(
                dict.fromkeys(v for v in values if v.strip() and v.isprintable() and len(v) <= 64)
            )

        action = attrs.get("hvac_action")
        presets = choices("preset_modes", 16)
        fans = choices("fan_modes", 8)
        preset = attrs.get("preset_mode")
        fan = attrs.get("fan_mode")
        humidity = _to_float(
            self._state_val(cfg.get("humidity_entity")), _to_float(attrs.get("current_humidity"))
        )
        minimum = self._fahrenheit(eid, attrs.get("min_temp"))
        maximum = self._fahrenheit(eid, attrs.get("max_temp"))
        return Thermostat(
            id=eid,
            name=cfg.get("name", eid),
            room_id=cfg.get("room_id", "unassigned"),
            online=online,
            current_temp_f=self._fahrenheit(eid, attrs.get("current_temperature")),
            humidity_pct=humidity,
            target_temp_step_f=step_f,
            target_temp_f=self._fahrenheit(eid, attrs.get("temperature")) if single else None,
            target_temp_low_f=self._fahrenheit(eid, attrs.get("target_temp_low")) if dual else None,
            target_temp_high_f=self._fahrenheit(eid, attrs.get("target_temp_high"))
            if dual
            else None,
            min_temp_f=minimum if minimum is not None else 55,
            max_temp_f=maximum if maximum is not None else 85,
            hvac_mode=mode if online else None,
            hvac_action=action if action in get_args(HvacAction) else None,
            preset_mode=preset if preset in presets else None,
            fan_mode=fan if fan in fans else None,
            hvac_modes=[m for m in _strings(attrs.get("hvac_modes")) if m in get_args(HvacMode)],
            preset_modes=presets,
            fan_modes=fans,
            history_24h=self._history_24h(eid),
        )

    def _light(self, cfg: dict[str, Any]) -> LightEntity:
        eid = cfg["entity_id"]
        attrs = self._state_attrs(eid)
        on = self._state_val(eid) == "on"
        brightness = _to_float(attrs.get("brightness"))
        # Hue's minimum level (1/255) rounds to zero, which means off to the slider.
        pct = round(brightness / 255 * 100) if brightness is not None else 100
        modes = set(_strings(attrs.get("supported_color_modes")))
        kelvin = _to_int(attrs.get("color_temp_kelvin"))
        legacy = _to_float(attrs.get("color_temp"))
        if kelvin is None and legacy and legacy > 0:
            kelvin = round(1_000_000 / legacy)
        # HA derives RGB values even for warm whites. Keep the active mode explicit.
        active_mode = attrs.get("color_mode")
        rgb = attrs.get("rgb_color")
        if active_mode in _COLOR_MODES:
            kelvin = None
        if (
            active_mode not in _COLOR_MODES
            or not isinstance(rgb, (list, tuple))
            or len(rgb) != 3
            or not all(type(v) is int and 0 <= v <= 255 for v in rgb)
        ):
            rgb = None
        dimming = bool(modes - {"onoff", "unknown"}) if modes else brightness is not None
        return LightEntity(
            id=eid,
            name=cfg.get("name", eid),
            room_id=cfg.get("room_id", "unassigned"),
            is_on=on,
            online=self._connected and self._state_val(eid) in ("on", "off"),
            brightness_pct=max(1, min(100, pct)) if on else 0,
            color_temp_k=kelvin,
            supports_dimming=dimming,
            supports_color=bool(modes & _COLOR_MODES),
            rgb_color=rgb,
            supports_color_temp="color_temp" in modes if modes else kelvin is not None,
            min_kelvin=max(1000, _to_int(attrs.get("min_color_temp_kelvin")) or 2000),
            max_kelvin=min(10000, _to_int(attrs.get("max_color_temp_kelvin")) or 6535),
            power_w=self._power(cfg.get("power_entity")),
        )

    def _scene_available(self, eid: str) -> bool:
        return (
            self._connected
            and _valid_id(eid, "scene")
            and self._state_val(eid) not in (None, "unavailable")
        )

    def _media(self, cfg: dict[str, Any]) -> MediaPlayer:
        eid = cfg["entity_id"]
        attrs = self._state_attrs(eid)
        raw = self._state_val(eid)
        volume = _to_float(attrs.get("volume_level"))
        members = _strings(attrs.get("group_members"))
        ecosystem = cfg.get("ecosystem", "generic")
        platform = cfg.get("grouping_platform")
        # Never relabel a follower as leader when the real leader is outside
        # this household's mapping. A partial group is read-only.
        partial = False
        if len(members) > 1:
            players = {p["entity_id"]: p for p in self._home_config.get("media_players") or []}
            partial = eid not in members or any(
                mid not in players
                or mid not in self._mapped
                or not self._is_online(mid)
                or players[mid].get("supports_grouping") is False
                or players[mid].get("ecosystem", "generic") != ecosystem
                or players[mid].get("grouping_platform") != platform
                or not (
                    (_to_int(self._state_attrs(mid).get("supported_features")) or 0)
                    & MEDIA_GROUPING
                )
                for mid in members
            )
            if any(mid not in players or mid not in self._mapped for mid in members):
                members = []
        features = _to_int(attrs.get("supported_features")) or 0
        online = self._connected and self._is_online(eid)
        actions = [a for a, flag in _MEDIA_FEATURES.items() if features & flag]
        if ("pause" if raw == "playing" else "play") in actions:
            actions.append("toggle")
        position = _to_int(attrs.get("media_position"))
        updated = _parse_dt(attrs.get("media_position_updated_at"))
        duration = _to_int(attrs.get("media_duration"))
        if raw == "playing" and updated and position is not None and duration:
            position = min(
                duration, position + max(0, int((datetime.now(UTC) - updated).total_seconds()))
            )
        return MediaPlayer(
            id=eid,
            name=cfg.get("name", eid),
            room_id=cfg.get("room_id", "unassigned"),
            online=online,
            supported_actions=actions if online else [],
            state=raw if raw in ("playing", "paused", "idle", "off", "buffering") else "idle",
            volume_pct=max(0, min(100, round(volume * 100))) if volume is not None else None,
            is_muted=bool(attrs.get("is_volume_muted", False)),
            media_title=attrs.get("media_title"),
            media_artist=attrs.get("media_artist"),
            media_album=attrs.get("media_album_name"),
            # HA entity_picture can carry an access token. Never forward it to the SPA.
            media_duration_s=duration,
            media_position_s=position,
            source=attrs.get("source"),
            source_list=_strings(attrs.get("source_list")),
            group_leader_id=members[0] if len(members) > 1 else None,
            group_members=members if len(members) > 1 else [],
            supports_grouping=online
            and not partial
            and (ecosystem != "generic" or bool(platform))
            and bool(features & MEDIA_GROUPING)
            and cfg.get("supports_grouping", True),
            grouping_platform=platform,
            group_read_only=partial,
            ecosystem=ecosystem,
        )

    def _button(self, cfg: dict[str, Any], action: str) -> str | None:
        eid = cfg.get(f"{action}_entity")
        if action == "resume" and not eid:
            eid = cfg.get("start_entity")
        # A HA button state equals the last press timestamp, "unknown" before the first.
        if _valid_id(eid, "button") and self._state_val(eid) not in (None, "unavailable"):
            return eid
        return None

    def _appliance(self, cfg: dict[str, Any], now: datetime) -> Appliance:
        eid = cfg.get("state_entity")
        native = (self._value(eid) or "").strip().lower().replace(" ", "_")
        power = self._power(cfg.get("power_entity"))
        aid = cfg["id"]
        if native in _RUNNING:
            status = "running"
        elif native in ("paused", "pause"):
            status = "paused"
        elif native in _DONE:
            status = "done"
        elif native in ("error", "fault", "power_fail", "as_pop_up"):
            status = "error"
        elif native in _IDLE:
            status = "idle"
        elif not native and power is not None:
            status = (
                "running" if power >= float(cfg.get("running_power_threshold_w", 15)) else "idle"
            )
        else:
            status = "unavailable"

        completed = (
            _parse_dt((self._states.get(eid) or {}).get("last_changed"))
            if status == "done"
            else None
        )
        phase = native.replace("_", " ").title() if status == "running" and native else None
        progress = _to_int(self._value(cfg.get("progress_entity")))
        remaining = None
        if status == "done":
            progress, remaining = 100, 0
        elif status in ("running", "paused"):
            rem_id = cfg.get("remaining_time_entity")
            tot_id = cfg.get("total_time_entity")
            remaining = _minutes(
                self._value(rem_id), self._state_attrs(rem_id).get("unit_of_measurement"), now
            )
            total = _minutes(
                self._value(tot_id), self._state_attrs(tot_id).get("unit_of_measurement"), now
            )
            if progress is None and total and remaining is not None and remaining <= total:
                progress = min(99, round(100 * (total - remaining) / total))
        else:
            progress = None

        door = cfg.get("door_entity")
        # A lock sensor reports a latch, not an open door.
        open_now = (
            self._binary(door)
            if door and "lock" not in door and self._state_attrs(door).get("device_class") != "lock"
            else None
        )
        actions: list[str] = []
        if status == "done":
            if aid not in self._acknowledged or completed != self._acknowledged[aid]:
                actions.append("acknowledge")
        elif native:
            self._acknowledged.pop(aid, None)
        remote = cfg.get("remote_start_entity")
        remote_enabled = _valid_id(remote, "binary_sensor") and self._binary(remote)
        if native and self._connected and (not door or open_now is False) and remote_enabled:
            if status == "running" and self._button(cfg, "pause"):
                actions.append("pause")
            if status in ("idle", "paused") and native not in (
                "off",
                "power_off",
                "sleep",
                "cancel",
                "initializing",
            ):
                action = "resume" if status == "paused" else "start"
                if action == "start" and cfg.get("operation_entity"):
                    if (
                        self._ready_for_start(cfg, self._states)
                        and self._start_after.get(cfg["operation_entity"], 0) <= time.monotonic()
                    ):
                        actions.append(action)
                elif self._button(cfg, action):
                    actions.append(action)
            if status in ("paused", "error", "done") and self._button(cfg, "reset"):
                actions.append("reset")
        return Appliance(
            id=aid,
            name=cfg.get("name", aid),
            room_id=cfg.get("room_id", "unassigned"),
            appliance_type=cfg.get("appliance_type", "washer"),
            remote_start_enabled=self._binary(remote) if self.connected and remote else None,
            start_configured=bool(cfg.get("operation_entity") or cfg.get("start_entity")),
            powered_off=native in {"off", "power_off"},
            status=status,
            supported_actions=actions if self._connected else [],
            phase=phase,
            phases=_strings(cfg.get("phases")),
            cycle_name=self._value(cfg.get("cycle_entity")),
            progress_pct=progress if progress is not None and 0 <= progress <= 100 else None,
            remaining_minutes=remaining,
            completed_at=completed,
            door_open=open_now,
            power_w=power,
        )

    def _network(self, probes: list[ProbeTarget], history: list[HistoryPoint]) -> NetworkStatus:
        cfg = self._home_config.get("network") or {}
        online = [p.latency_ms for p in probes if p.online and p.latency_ms is not None]
        raw_ip = self._value(cfg.get("public_ip_entity"))
        download = cfg.get("download_mbps_entity")
        return NetworkStatus(
            wan_online=any(p.online for p in probes) if probes else None,
            isp_name=cfg.get("isp_name", "Internet"),
            public_ip_masked=mask_ip(raw_ip or ""),
            download_mbps=_to_float(self._value(download)),
            upload_mbps=_to_float(self._value(cfg.get("upload_mbps_entity"))),
            latency_ms=round(sum(online) / len(online), 1)
            if online
            else (None if probes else _to_float(self._value(cfg.get("ping_ms_entity")))),
            jitter_ms=None,
            packet_loss_pct=round(sum(p.packet_loss_pct for p in probes) / len(probes), 1)
            if probes
            else None,
            uptime_pct_24h=None,
            supports_speedtest=bool(self._speedtest_entity()),
            dns_blocked_pct=_to_float(self._value(cfg.get("dns_blocked_pct_entity"))),
            connected_clients=_to_int(self._value(cfg.get("connected_clients_entity"))),
            last_speedtest=_parse_dt((self._states.get(download) or {}).get("last_updated"))
            if self._is_online(download)
            else None,
            probes=probes,
            latency_history=history,
        )

    def snapshot(
        self,
        host_health: HostHealth | None = None,
        live_probes: list[ProbeTarget] | None = None,
        ring_summaries: list[RingSummaryItem] | None = None,
        ring_connected: bool = False,
        latency_history: list[HistoryPoint] | None = None,
    ) -> DashboardSnapshot:
        """Normalize raw HA states and `home.yaml` mapping into a typed DashboardSnapshot."""
        now = datetime.now(UTC)
        cfg = self._home_config
        home_name = (cfg.get("home") or {}).get("name", "Cardoni Home")

        # 1. Security
        sec_cfg = cfg.get("security") or {}
        alarm_eid = sec_cfg.get("alarm_entity_id") or ""
        alarm_raw = self._states.get(alarm_eid) or {}
        raw_alarm_state = self._state_val(alarm_eid)
        alarm_state = (
            raw_alarm_state
            if self._connected and raw_alarm_state in get_args(AlarmState)
            else "unavailable"
        )

        sensors: list[SecuritySensor] = []
        for scfg in sec_cfg.get("sensors") or []:
            eid = scfg.get("entity_id", "")
            raw = self._states.get(eid) or {}
            st_val = str(raw.get("state") or "unavailable")
            s_type = scfg.get("sensor_type", "contact")
            if st_val not in ("on", "off"):
                norm_state = "unavailable"
            elif s_type == "contact":
                norm_state = "open" if st_val == "on" else "closed"
            else:
                norm_state = "detected" if st_val == "on" else "clear"
            bat = _to_int(self._state_val(scfg.get("battery_entity")))
            sensors.append(
                SecuritySensor(
                    id=eid,
                    name=scfg.get("name", eid),
                    room_id=scfg.get("room_id", "entryway"),
                    sensor_type=s_type,
                    state=norm_state,  # type: ignore[arg-type]
                    battery_pct=bat,
                    last_changed=_parse_dt(raw.get("last_changed")),
                )
            )

        cameras = [self._camera(cfg) for cfg in sec_cfg.get("cameras") or []]

        security = SecuritySystem(
            alarm_entity_id=alarm_eid,
            state=alarm_state,  # type: ignore[arg-type]
            changed_by=(alarm_raw.get("attributes") or {}).get("changed_by"),
            last_changed=_parse_dt(alarm_raw.get("last_changed")),
            pin_required_for_disarm=True,
            sensors=sensors,
            cameras=cameras,
            ring_summaries=ring_summaries or [],
            ring_summarizer_connected=ring_connected,
        )

        clim_cfg = cfg.get("climate") or {}
        thermostats = [
            t for item in clim_cfg.get("thermostats") or [] if (t := self._thermostat(item))
        ]
        room_sensors: list[RoomClimateSensor] = []
        for item in clim_cfg.get("room_sensors") or []:
            eid = item.get("temperature_entity")
            temp = self._fahrenheit(eid, self._value(eid))
            if temp is None:
                continue
            room_sensors.append(
                RoomClimateSensor(
                    id=item.get("id", eid),
                    room_id=item.get("room_id", "unassigned"),
                    room_name=item.get("room_name", item.get("room_id", "Room")),
                    temperature_f=temp,
                    humidity_pct=_to_float(self._value(item.get("humidity_entity"))),
                    history_24h=self._history_24h(eid),
                )
            )
        outdoor = clim_cfg.get("outdoor_temp_entity")
        condition = clim_cfg.get("outdoor_condition_entity")
        temperature = self._fahrenheit(outdoor, self._value(outdoor))
        if temperature is None and _valid_id(condition, "weather") and self._is_online(condition):
            temperature = self._fahrenheit(
                condition, self._state_attrs(condition).get("temperature")
            )
        climate = ClimateState(
            thermostats=thermostats,
            room_sensors=room_sensors,
            outdoor_temp_f=temperature,
            outdoor_condition=self._value(condition),
        )
        lights = self._fixtures()
        scenes = [
            SceneEntity(
                id=item["entity_id"],
                name=item.get("name", item["entity_id"]),
                online=self._scene_available(item["entity_id"]),
                icon=item.get("icon", "sparkles"),
                room_id=item.get("room_id"),
                description=item.get("description", ""),
            )
            for item in cfg.get("scenes") or []
        ]
        media_players = [self._media(item) for item in cfg.get("media_players") or []]
        appliances = [self._appliance(item, now) for item in cfg.get("appliances") or []]
        network = self._network(live_probes or [], latency_history or [])

        # 7. IoT Devices
        devices: list[IoTDevice] = []
        for dcfg in cfg.get("devices") or []:
            eid = dcfg.get("entity_id", "")
            raw = self._states.get(eid) or {}
            st_val = str(raw.get("state") or "unavailable")
            online = st_val not in ("unavailable", "unknown")
            devices.append(
                IoTDevice(
                    id=eid,
                    name=dcfg.get("name", eid),
                    room_id=dcfg.get("room_id", "entryway"),
                    category=dcfg.get("category", "switch"),
                    state=st_val,
                    requires_confirm=dcfg.get("category") in ("lock", "cover")
                    or bool(dcfg.get("requires_confirm")),
                    battery_pct=_to_int(self._state_val(dcfg.get("battery_entity"))),
                    online=online,
                    power_w=self._power(dcfg.get("power_entity")),
                    last_seen=_parse_dt(raw.get("last_updated")),
                )
            )

        # 8. Rooms
        climate_by_room = {rs.room_id: rs for rs in room_sensors}
        thermostat_by_room = {t.room_id: t for t in thermostats}
        rooms: list[RoomSummary] = []
        for rcfg in cfg.get("rooms") or []:
            rid = rcfg.get("id", "")
            r_lights = [lt for lt in lights if lt.room_id == rid]
            lights_on = sum(1 for lt in r_lights if lt.is_on)
            occ = self._binary(rcfg.get("occupancy_entity"))
            media_playing = any(p.room_id == rid and p.state == "playing" for p in media_players)
            cs = climate_by_room.get(rid)
            zone = thermostat_by_room.get(rid)
            rooms.append(
                RoomSummary(
                    id=rid,
                    name=rcfg.get("name", rid),
                    floor=rcfg.get("floor", "Main Floor"),
                    icon=rcfg.get("icon", "home"),
                    temperature_f=cs.temperature_f if cs else zone.current_temp_f if zone else None,
                    humidity_pct=cs.humidity_pct if cs else zone.humidity_pct if zone else None,
                    lights_on=lights_on,
                    lights_total=len(r_lights),
                    occupancy=occ,
                    media_playing=media_playing,
                )
            )

        # 9. Alerts
        alerts: list[DashboardAlert] = []
        if not self._connected:
            alerts.append(
                DashboardAlert(
                    id="alert_ha_disconnected",
                    severity="warning",
                    domain="system",
                    title="Home Assistant Reconnecting",
                    message="Live WebSocket stream to Home Assistant is currently disconnected.",
                )
            )
        if alarm_state == "triggered":
            alerts.append(
                DashboardAlert(
                    id="alert_alarm_triggered",
                    severity="critical",
                    domain="security",
                    title="Alarm triggered",
                    message="Check the alarm panel and sensors.",
                )
            )
        elif self._connected and alarm_eid and alarm_state == "unavailable":
            alerts.append(
                DashboardAlert(
                    id="alert_alarm_unavailable",
                    severity="warning",
                    domain="security",
                    title="Alarm unavailable",
                    message="Check the alarm panel in Home Assistant.",
                )
            )
        for app in appliances:
            if app.status == "error":
                alerts.append(
                    DashboardAlert(
                        id=f"alert_app_error_{app.id}",
                        severity="warning",
                        domain="appliances",
                        title=f"{app.name} needs attention",
                        message="Check the appliance for details.",
                    )
                )
            if app.status == "done" and (
                app.id not in self._acknowledged or self._acknowledged[app.id] != app.completed_at
            ):
                alerts.append(
                    DashboardAlert(
                        id=f"alert_app_done_{app.id}",
                        severity="info",
                        domain="appliances",
                        title=f"{app.name} cycle complete",
                        message=f"{app.name} finished its cycle.",
                    )
                )
        for dev in devices if self._connected else []:
            if not dev.online:
                alerts.append(
                    DashboardAlert(
                        id=f"alert_offline_{dev.id}",
                        severity="warning",
                        domain="devices",
                        title=f"{dev.name} Offline",
                        message=f"{dev.name} is currently unavailable in Home Assistant.",
                    )
                )
            if dev.battery_pct is not None and dev.battery_pct <= 20:
                alerts.append(
                    DashboardAlert(
                        id=f"alert_battery_{dev.id}",
                        severity="warning",
                        domain="devices",
                        title=f"Low Battery: {dev.name}",
                        message=f"Battery level is {dev.battery_pct}%.",
                    )
                )
        for sensor in sensors:
            if sensor.state == "detected" and sensor.sensor_type in (
                "smoke",
                "flood",
                "glass_break",
                "tamper",
            ):
                alerts.append(
                    DashboardAlert(
                        id=f"alert_detection_{sensor.id}",
                        severity="critical",
                        domain="security",
                        title=sensor.name,
                        message=f"{sensor.sensor_type.replace('_', ' ').capitalize()} detected.",
                    )
                )
        for sensor in [*sensors, *cameras]:
            if sensor.battery_pct is not None and sensor.battery_pct <= 20:
                alerts.append(
                    DashboardAlert(
                        id=f"alert_battery_{sensor.id}",
                        severity="warning",
                        domain="security",
                        title=f"Low Battery: {sensor.name}",
                        message=f"Security sensor battery level is {sensor.battery_pct}%.",
                    )
                )

        host = host_health or HostHealth(
            ha_connected=self._connected,
            ha_mode="ha",
            ha_latency_ms=self._latency_ms,
        )

        return DashboardSnapshot(
            generated_at=now,
            mode="ha",
            home_name=home_name,
            rooms=rooms,
            security=security,
            climate=climate,
            lights=lights,
            light_zones=self._zones(lights),
            scenes=scenes,
            media_players=media_players,
            appliances=appliances,
            network=network,
            host=host.model_copy(update={"ha_local": self._ha_local}),
            devices=devices,
            alerts=alerts,
            recent_events=self._events[:25],
        )
