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
import time
import uuid
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime
from typing import Any
from urllib.parse import urlparse

import httpx
import websockets

from backend.config import Settings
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
from backend.security import mask_ip

logger = logging.getLogger(__name__)


def _to_ws_url(ha_url: str) -> str:
    cleaned = ha_url.strip().rstrip("/")
    parsed = urlparse(cleaned)
    scheme = "wss" if parsed.scheme == "https" else "ws"
    netloc = parsed.netloc or parsed.path
    return f"{scheme}://{netloc}/api/websocket"


def _parse_dt(value: Any) -> datetime:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=UTC)
    if isinstance(value, str) and value:
        try:
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
            return parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)
        except ValueError:
            pass
    return datetime.now(UTC)


def _to_float(value: Any, default: float | None = None) -> float | None:
    if value is None or value in ("unknown", "unavailable", "none", ""):
        return default
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def _to_int(value: Any, default: int | None = None) -> int | None:
    f = _to_float(value)
    return int(round(f)) if f is not None else default


def _parse_remaining_minutes(raw: Any) -> int:
    if raw is None or raw in ("unknown", "unavailable", ""):
        return 0
    text = str(raw).strip()
    if ":" in text:
        parts = text.split(":")
        try:
            if len(parts) == 3:
                return int(parts[0]) * 60 + int(parts[1])
            if len(parts) == 2:
                return int(parts[0]) * 60 + int(parts[1])
        except ValueError:
            return 0
    val = _to_float(text, 0.0) or 0.0
    return max(0, int(round(val)))


class HomeAssistantClient:
    """Async Home Assistant WebSocket + REST client and DashboardSnapshot normalizer."""

    def __init__(
        self,
        settings: Settings,
        on_state_change: Callable[[], Awaitable[None]] | None = None,
    ) -> None:
        self._settings = settings
        self._ha_url = settings.ha_url.strip().rstrip("/")
        self._ws_url = _to_ws_url(self._ha_url)
        self._token = settings.ha_token.strip()
        self._home_config: dict[str, Any] = settings.load_home_config()
        self._on_state_change = on_state_change

        self._states: dict[str, dict[str, Any]] = {}
        self._events: list[ActivityEvent] = []
        self._connected = False
        self._latency_ms: float | None = None
        self._stop_event = asyncio.Event()
        self._ws: Any = None
        self._msg_id = 0
        self._pending: dict[int, asyncio.Future[dict[str, Any]]] = {}
        self._send_lock = asyncio.Lock()

    def __repr__(self) -> str:
        return f"HomeAssistantClient(url={self._ha_url!r}, connected={self._connected})"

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
    ) -> None:
        self._events.insert(
            0,
            ActivityEvent(
                id=f"ha_{uuid.uuid4().hex[:8]}",
                timestamp=datetime.now(UTC),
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

    async def _send_ws_command(self, payload: dict[str, Any], timeout_s: float = 10.0) -> dict[str, Any]:
        if self._ws is None or not self._connected:
            raise RuntimeError("Home Assistant WebSocket is not connected")
        msg_id = self._next_id()
        payload_with_id = {**payload, "id": msg_id}
        loop = asyncio.get_running_loop()
        fut: asyncio.Future[dict[str, Any]] = loop.create_future()
        self._pending[msg_id] = fut
        try:
            async with self._send_lock:
                await self._ws.send(json.dumps(payload_with_id))
            return await asyncio.wait_for(fut, timeout=timeout_s)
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
            except Exception as exc:
                logger.warning("Home Assistant heartbeat ping failed: %s", exc)
                if self._ws is not None:
                    try:
                        await self._ws.close()
                    except Exception:
                        pass
                break

    async def run_forever(self) -> None:
        """Connect to Home Assistant WS with auth, state hydration, events, and backoff."""
        if not self._token:
            logger.warning("HA_TOKEN is not configured; Home Assistant WS client will stay idle.")
            return

        backoff = 1.0
        while not self._stop_event.is_set():
            heartbeat_task: asyncio.Task[None] | None = None
            try:
                async with websockets.connect(self._ws_url, ping_interval=None, close_timeout=5) as ws:
                    self._ws = ws
                    # 1. Auth handshake: expect auth_required -> send auth -> expect auth_ok
                    first_raw = await asyncio.wait_for(ws.recv(), timeout=10.0)
                    first_msg = json.loads(first_raw)
                    if first_msg.get("type") != "auth_required":
                        raise RuntimeError(f"Unexpected HA WS greeting: {first_msg.get('type')}")

                    await ws.send(json.dumps({"type": "auth", "access_token": self._token}))
                    auth_raw = await asyncio.wait_for(ws.recv(), timeout=10.0)
                    auth_msg = json.loads(auth_raw)
                    if auth_msg.get("type") != "auth_ok":
                        logger.error("Home Assistant WebSocket authentication failed (auth_invalid).")
                        self._connected = False
                        await asyncio.sleep(min(backoff, 60.0))
                        backoff = min(backoff * 2.0, 60.0)
                        continue

                    self._connected = True
                    backoff = 1.0
                    logger.info("Connected to Home Assistant WebSocket at %s", self._ws_url)

                    # 2. Hydrate states + subscribe to state_changed
                    get_states_id = self._next_id()
                    sub_id = self._next_id()
                    await ws.send(json.dumps({"id": get_states_id, "type": "get_states"}))
                    await ws.send(
                        json.dumps({"id": sub_id, "type": "subscribe_events", "event_type": "state_changed"})
                    )

                    heartbeat_task = asyncio.create_task(self._heartbeat_loop())

                    # 3. Receive loop
                    async for raw in ws:
                        if self._stop_event.is_set():
                            break
                        msg = json.loads(raw)
                        msg_type = msg.get("type")
                        msg_id = msg.get("id")

                        if msg_id == get_states_id and msg_type == "result" and msg.get("success"):
                            self._states = {
                                item["entity_id"]: item
                                for item in (msg.get("result") or [])
                                if isinstance(item, dict) and "entity_id" in item
                            }
                            if self._on_state_change:
                                await self._on_state_change()
                        elif msg_type == "event":
                            event_data = (msg.get("event") or {}).get("data") or {}
                            entity_id = event_data.get("entity_id")
                            new_state = event_data.get("new_state")
                            if entity_id and isinstance(new_state, dict):
                                self._states[entity_id] = new_state
                                if self._on_state_change:
                                    await self._on_state_change()
                        elif msg_type in ("result", "pong") and msg_id in self._pending:
                            fut = self._pending.get(msg_id)
                            if fut and not fut.done():
                                fut.set_result(msg)

            except asyncio.CancelledError:
                break
            except Exception as exc:
                logger.warning("Home Assistant WS disconnected (%s); reconnecting in %.1fs", type(exc).__name__, backoff)
            finally:
                self._connected = False
                self._ws = None
                if heartbeat_task is not None:
                    heartbeat_task.cancel()
                    try:
                        await heartbeat_task
                    except asyncio.CancelledError:
                        pass
                for fut in list(self._pending.values()):
                    if not fut.done():
                        fut.set_exception(RuntimeError("Home Assistant WebSocket disconnected"))
                self._pending.clear()

            if not self._stop_event.is_set():
                try:
                    await asyncio.wait_for(self._stop_event.wait(), timeout=backoff)
                except TimeoutError:
                    pass
                backoff = min(backoff * 2.0, 60.0)

    # ------------------------------------------------------------------
    # Service Calls (WS primary, HTTP REST fallback)
    # ------------------------------------------------------------------

    async def call_service(
        self,
        domain: str,
        service: str,
        service_data: dict[str, Any] | None = None,
    ) -> CommandResult:
        """Invoke a Home Assistant service via WebSocket or REST fallback."""
        data = dict(service_data or {})
        entity_id = data.get("entity_id")
        entity_str = entity_id if isinstance(entity_id, str) else None

        if self._connected and self._ws is not None:
            try:
                res = await self._send_ws_command(
                    {
                        "type": "call_service",
                        "domain": domain,
                        "service": service,
                        "service_data": data,
                    }
                )
                if res.get("success", False):
                    self._record_event("system", f"HA {domain}.{service}", f"Called {domain}.{service} via WS.")
                    return CommandResult(ok=True, message=f"Called {domain}.{service}", entity_id=entity_str)
                err = (res.get("error") or {}).get("message", "Home Assistant rejected service call")
                return CommandResult(ok=False, message=str(err), entity_id=entity_str)
            except Exception as exc:
                logger.warning("HA WS call_service failed (%s), falling back to REST", type(exc).__name__)

        if not self._token:
            return CommandResult(ok=False, message="Home Assistant token is not configured", entity_id=entity_str)

        url = f"{self._ha_url}/api/services/{domain}/{service}"
        headers = {
            "Authorization": f"Bearer {self._token}",
            "Content-Type": "application/json",
        }
        try:
            async with httpx.AsyncClient(timeout=8.0) as client:
                resp = await client.post(url, headers=headers, json=data)
                resp.raise_for_status()
            self._record_event("system", f"HA {domain}.{service}", f"Called {domain}.{service} via REST.")
            return CommandResult(ok=True, message=f"Called {domain}.{service}", entity_id=entity_str)
        except httpx.HTTPStatusError as exc:
            return CommandResult(
                ok=False,
                message=f"Home Assistant returned HTTP {exc.response.status_code} for {domain}.{service}",
                entity_id=entity_str,
            )
        except Exception as exc:
            return CommandResult(
                ok=False,
                message=f"Failed to reach Home Assistant for {domain}.{service}: {type(exc).__name__}",
                entity_id=entity_str,
            )

    # ------------------------------------------------------------------
    # Domain Control Helpers (mapped to HA services)
    # ------------------------------------------------------------------

    async def set_alarm(self, action: str, actor: str = "dashboard") -> CommandResult:
        sec_cfg = self._home_config.get("security") or {}
        alarm_entity_id = sec_cfg.get("alarm_entity_id", "alarm_control_panel.ring_alarm")
        service_map = {
            "disarm": "alarm_disarm",
            "arm_home": "alarm_arm_home",
            "arm_away": "alarm_arm_away",
        }
        service = service_map.get(action)
        if not service:
            return CommandResult(ok=False, message=f"Unsupported alarm action: {action}")
        return await self.call_service("alarm_control_panel", service, {"entity_id": alarm_entity_id})

    async def control_thermostat(self, thermostat_id: str, cmd: ThermostatCommand) -> CommandResult:
        last_res = CommandResult(ok=True, message="No changes requested", entity_id=thermostat_id)
        if cmd.hvac_mode is not None:
            last_res = await self.call_service(
                "climate", "set_hvac_mode", {"entity_id": thermostat_id, "hvac_mode": cmd.hvac_mode}
            )
            if not last_res.ok:
                return last_res
        if cmd.target_temp_f is not None:
            last_res = await self.call_service(
                "climate", "set_temperature", {"entity_id": thermostat_id, "temperature": cmd.target_temp_f}
            )
            if not last_res.ok:
                return last_res
        if cmd.preset_mode is not None:
            last_res = await self.call_service(
                "climate", "set_preset_mode", {"entity_id": thermostat_id, "preset_mode": cmd.preset_mode}
            )
            if not last_res.ok:
                return last_res
        if cmd.fan_mode is not None:
            last_res = await self.call_service(
                "climate", "set_fan_mode", {"entity_id": thermostat_id, "fan_mode": cmd.fan_mode}
            )
        return last_res

    async def control_light(self, light_id: str, cmd: LightCommand) -> CommandResult:
        if cmd.is_on is False:
            return await self.call_service("light", "turn_off", {"entity_id": light_id})
        payload: dict[str, Any] = {"entity_id": light_id}
        if cmd.brightness_pct is not None:
            payload["brightness_pct"] = cmd.brightness_pct
        if cmd.color_temp_k is not None:
            payload["kelvin"] = cmd.color_temp_k
        return await self.call_service("light", "turn_on", payload)

    async def control_room_lights(self, room_id: str, cmd: RoomLightsCommand) -> CommandResult:
        light_ids = [
            cfg["entity_id"]
            for cfg in (self._home_config.get("lights") or [])
            if cfg.get("room_id") == room_id and cfg.get("entity_id")
        ]
        if not light_ids:
            return CommandResult(ok=False, message=f"No lights configured for room '{room_id}'")
        service = "turn_on" if cmd.is_on else "turn_off"
        payload: dict[str, Any] = {"entity_id": light_ids}
        if cmd.is_on and cmd.brightness_pct is not None:
            payload["brightness_pct"] = cmd.brightness_pct
        return await self.call_service("light", service, payload)

    async def all_lights_off(self) -> CommandResult:
        light_ids = [cfg["entity_id"] for cfg in (self._home_config.get("lights") or []) if cfg.get("entity_id")]
        entity_target: Any = light_ids if light_ids else "all"
        return await self.call_service("light", "turn_off", {"entity_id": entity_target})

    async def activate_scene(self, scene_id: str) -> CommandResult:
        return await self.call_service("scene", "turn_on", {"entity_id": scene_id})

    async def control_media(self, player_id: str, cmd: MediaCommand) -> CommandResult:
        action = cmd.action
        if action == "play":
            return await self.call_service("media_player", "media_play", {"entity_id": player_id})
        if action == "pause":
            return await self.call_service("media_player", "media_pause", {"entity_id": player_id})
        if action == "toggle":
            return await self.call_service("media_player", "media_play_pause", {"entity_id": player_id})
        if action == "next":
            return await self.call_service("media_player", "media_next_track", {"entity_id": player_id})
        if action == "previous":
            return await self.call_service("media_player", "media_previous_track", {"entity_id": player_id})
        if action == "set_volume":
            if cmd.volume_pct is None:
                return CommandResult(ok=False, message="volume_pct is required")
            return await self.call_service(
                "media_player",
                "volume_set",
                {"entity_id": player_id, "volume_level": round(cmd.volume_pct / 100.0, 2)},
            )
        if action in ("mute", "unmute"):
            return await self.call_service(
                "media_player",
                "volume_mute",
                {"entity_id": player_id, "is_volume_muted": action == "mute"},
            )
        if action == "select_source":
            if not cmd.source:
                return CommandResult(ok=False, message="source is required")
            return await self.call_service(
                "media_player",
                "select_source",
                {"entity_id": player_id, "source": cmd.source},
            )
        return CommandResult(ok=False, message=f"Unsupported media action: {action}")

    async def set_group(self, leader_id: str, member_ids: list[str]) -> CommandResult:
        """Group or ungroup speakers via Home Assistant `media_player.join` / `media_player.unjoin`."""
        desired = [mid for mid in member_ids if mid != leader_id]
        leader_state = self._states.get(leader_id) or {}
        current_members = list((leader_state.get("attributes") or {}).get("group_members") or [])

        # Unjoin players removed from the group
        for old_member in current_members:
            if old_member != leader_id and old_member not in desired:
                await self.call_service("media_player", "unjoin", {"entity_id": old_member})

        if not desired:
            return await self.call_service("media_player", "unjoin", {"entity_id": leader_id})

        return await self.call_service(
            "media_player",
            "join",
            {"entity_id": leader_id, "group_members": desired},
        )

    async def control_appliance(self, appliance_id: str, action: str) -> CommandResult:
        return CommandResult(
            ok=True,
            message=f"Appliance action '{action}' recorded for {appliance_id} (read-only HA appliance integration)",
            entity_id=appliance_id,
        )

    async def control_device(self, device_id: str, action: str, actor: str = "dashboard") -> CommandResult:
        domain = device_id.split(".", 1)[0] if "." in device_id else "switch"
        service_map = {
            "lock": ("lock", "lock"),
            "unlock": ("lock", "unlock"),
            "open": ("cover", "open_cover"),
            "close": ("cover", "close_cover"),
            "turn_on": (domain, "turn_on"),
            "turn_off": (domain, "turn_off"),
            "toggle": (domain, "toggle"),
        }
        target = service_map.get(action)
        if not target:
            return CommandResult(ok=False, message=f"Unsupported device action: {action}")
        return await self.call_service(target[0], target[1], {"entity_id": device_id})

    async def run_speedtest(self) -> CommandResult:
        return await self.call_service("speedtestdotnet", "speedtest", {})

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
        alarm_eid = sec_cfg.get("alarm_entity_id", "alarm_control_panel.ring_alarm")
        alarm_raw = self._states.get(alarm_eid) or {}
        raw_alarm_state = str(alarm_raw.get("state") or "disarmed")
        valid_alarm_states = {"disarmed", "armed_home", "armed_away", "arming", "pending", "triggered"}
        alarm_state = raw_alarm_state if raw_alarm_state in valid_alarm_states else "disarmed"

        sensors: list[SecuritySensor] = []
        for scfg in sec_cfg.get("sensors") or []:
            eid = scfg.get("entity_id", "")
            raw = self._states.get(eid) or {}
            st_val = str(raw.get("state") or "unavailable")
            s_type = scfg.get("sensor_type", "contact")
            if st_val in ("unavailable", "unknown"):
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

        cameras: list[SecurityCamera] = []
        for ccfg in sec_cfg.get("cameras") or []:
            eid = ccfg.get("entity_id", "")
            raw = self._states.get(eid) or {}
            st_val = str(raw.get("state") or "unavailable")
            cam_status = "recording" if st_val == "recording" else ("offline" if st_val in ("unavailable", "unknown") else "online")
            motion_raw = self._states.get(ccfg.get("motion_entity", "")) or {}
            bat = _to_int(self._state_val(ccfg.get("battery_entity")))
            cameras.append(
                SecurityCamera(
                    id=eid,
                    name=ccfg.get("name", eid),
                    room_id=ccfg.get("room_id", "entryway"),
                    status=cam_status,  # type: ignore[arg-type]
                    last_motion=_parse_dt(motion_raw.get("last_changed")) if motion_raw else None,
                    battery_pct=bat,
                )
            )

        security = SecuritySystem(
            alarm_entity_id=alarm_eid,
            state=alarm_state,  # type: ignore[arg-type]
            changed_by=(alarm_raw.get("attributes") or {}).get("changed_by"),
            last_changed=_parse_dt(alarm_raw.get("last_changed")),
            pin_required_for_disarm=bool(sec_cfg.get("pin_required_for_disarm", True)),
            sensors=sensors,
            cameras=cameras,
            ring_summaries=ring_summaries or [],
            ring_summarizer_connected=ring_connected,
        )

        # 2. Climate
        clim_cfg = cfg.get("climate") or {}
        thermostats: list[Thermostat] = []
        for tcfg in clim_cfg.get("thermostats") or []:
            eid = tcfg.get("entity_id", "")
            raw = self._states.get(eid) or {}
            attrs = raw.get("attributes") or {}
            hvac_mode = str(raw.get("state") or "off")
            if hvac_mode not in ("off", "heat", "cool", "heat_cool", "auto", "fan_only"):
                hvac_mode = "off"
            hvac_action = str(attrs.get("hvac_action") or "idle")
            if hvac_action not in ("idle", "heating", "cooling", "fan", "off"):
                hvac_action = "idle"
            preset = str(attrs.get("preset_mode") or "home").lower()
            if preset not in ("home", "away", "sleep", "eco"):
                preset = "home"
            fan = str(attrs.get("fan_mode") or "auto").lower()
            if fan not in ("auto", "on", "circulate"):
                fan = "auto"
            hum = _to_float(self._state_val(tcfg.get("humidity_entity"))) or _to_float(attrs.get("current_humidity"))
            thermostats.append(
                Thermostat(
                    id=eid,
                    name=tcfg.get("name", eid),
                    room_id=tcfg.get("room_id", "living_room"),
                    current_temp_f=_to_float(attrs.get("current_temperature"), 70.0) or 70.0,
                    target_temp_f=_to_float(attrs.get("temperature"), 70.0) or 70.0,
                    target_temp_low_f=_to_float(attrs.get("target_temp_low")),
                    target_temp_high_f=_to_float(attrs.get("target_temp_high")),
                    humidity_pct=hum,
                    hvac_mode=hvac_mode,  # type: ignore[arg-type]
                    hvac_action=hvac_action,  # type: ignore[arg-type]
                    preset_mode=preset,  # type: ignore[arg-type]
                    fan_mode=fan,  # type: ignore[arg-type]
                )
            )

        room_sensors: list[RoomClimateSensor] = []
        for rscfg in clim_cfg.get("room_sensors") or []:
            temp = _to_float(self._state_val(rscfg.get("temperature_entity")), 70.0) or 70.0
            hum = _to_float(self._state_val(rscfg.get("humidity_entity")))
            room_sensors.append(
                RoomClimateSensor(
                    id=rscfg.get("id", rscfg.get("room_id", "room")),
                    room_id=rscfg.get("room_id", "living_room"),
                    room_name=rscfg.get("room_name", rscfg.get("room_id", "Room")),
                    temperature_f=temp,
                    humidity_pct=hum,
                )
            )

        climate = ClimateState(
            thermostats=thermostats,
            room_sensors=room_sensors,
            outdoor_temp_f=_to_float(self._state_val(clim_cfg.get("outdoor_temp_entity"))),
            outdoor_condition=self._state_val(clim_cfg.get("outdoor_condition_entity")),
        )

        # 3. Lights & Scenes
        lights: list[LightEntity] = []
        for lcfg in cfg.get("lights") or []:
            eid = lcfg.get("entity_id", "")
            raw = self._states.get(eid) or {}
            attrs = raw.get("attributes") or {}
            is_on = raw.get("state") == "on"
            brightness_255 = _to_float(attrs.get("brightness"))
            brightness_pct = int(round((brightness_255 / 255.0) * 100)) if brightness_255 is not None else (100 if is_on else 0)
            kelvin = _to_int(attrs.get("color_temp_kelvin"))
            if kelvin is None and attrs.get("color_temp"):
                mired = _to_float(attrs.get("color_temp"))
                if mired and mired > 0:
                    kelvin = int(round(1_000_000 / mired))
            lights.append(
                LightEntity(
                    id=eid,
                    name=lcfg.get("name", eid),
                    room_id=lcfg.get("room_id", "living_room"),
                    is_on=is_on,
                    brightness_pct=max(0, min(100, brightness_pct)),
                    color_temp_k=kelvin,
                )
            )

        scenes: list[SceneEntity] = [
            SceneEntity(
                id=scfg.get("entity_id", ""),
                name=scfg.get("name", scfg.get("entity_id", "Scene")),
                icon=scfg.get("icon", "sparkles"),
                room_id=scfg.get("room_id"),
                description=scfg.get("description", ""),
            )
            for scfg in (cfg.get("scenes") or [])
        ]

        # 4. Media Players
        media_players: list[MediaPlayer] = []
        for mcfg in cfg.get("media_players") or []:
            eid = mcfg.get("entity_id", "")
            raw = self._states.get(eid) or {}
            attrs = raw.get("attributes") or {}
            st_val = str(raw.get("state") or "idle")
            if st_val not in ("playing", "paused", "idle", "off", "buffering"):
                st_val = "idle"
            raw_vol = _to_float(attrs.get("volume_level"))
            vol = 0.35 if raw_vol is None else raw_vol
            gm = list(attrs.get("group_members") or [])
            leader_id = gm[0] if len(gm) > 1 else None
            media_players.append(
                MediaPlayer(
                    id=eid,
                    name=mcfg.get("name", eid),
                    room_id=mcfg.get("room_id", "living_room"),
                    state=st_val,  # type: ignore[arg-type]
                    volume_pct=max(0, min(100, int(round(vol * 100)))),
                    is_muted=bool(attrs.get("is_volume_muted", False)),
                    media_title=attrs.get("media_title"),
                    media_artist=attrs.get("media_artist"),
                    media_album=attrs.get("media_album_name"),
                    media_artwork_url=attrs.get("entity_picture"),
                    media_duration_s=_to_int(attrs.get("media_duration")),
                    media_position_s=_to_int(attrs.get("media_position")),
                    source=attrs.get("source"),
                    source_list=list(attrs.get("source_list") or []),
                    group_leader_id=leader_id,
                    group_members=gm if len(gm) > 1 else [],
                    supports_grouping=bool(mcfg.get("supports_grouping", True)),
                    ecosystem=mcfg.get("ecosystem", "sonos"),
                )
            )

        # 5. Appliances (native entities OR smart-plug power fallback)
        appliances: list[Appliance] = []
        for acfg in cfg.get("appliances") or []:
            native_state = self._state_val(acfg.get("state_entity"))
            power_w = _to_float(self._state_val(acfg.get("power_entity")), 0.0) or 0.0
            threshold = float(acfg.get("running_power_threshold_w", 15.0))
            if native_state and native_state not in ("unavailable", "unknown"):
                lower = native_state.lower()
                if lower in ("running", "wash", "rinse", "spin", "drying", "heat"):
                    status = "running"
                elif lower in ("paused", "pause"):
                    status = "paused"
                elif lower in ("end", "complete", "done", "finished"):
                    status = "done"
                elif lower in ("error", "fault"):
                    status = "error"
                else:
                    status = "idle"
                phase = native_state.title() if status == "running" else None
            else:
                status = "running" if power_w >= threshold else "idle"
                phase = "Running" if status == "running" else None

            appliances.append(
                Appliance(
                    id=acfg.get("id", "appliance"),
                    name=acfg.get("name", "Appliance"),
                    appliance_type=acfg.get("appliance_type", "washer"),
                    room_id=acfg.get("room_id", "laundry"),
                    status=status,  # type: ignore[arg-type]
                    cycle_name=self._state_val(acfg.get("cycle_entity")),
                    phase=phase,
                    remaining_minutes=_parse_remaining_minutes(self._state_val(acfg.get("remaining_time_entity"))),
                    door_open=self._state_val(acfg.get("door_entity")) == "on",
                    power_w=power_w,
                )
            )

        # 6. Network
        net_cfg = cfg.get("network") or {}
        probes = live_probes or []
        online_lats = [p.latency_ms for p in probes if p.online and p.latency_ms is not None]
        wan_online = any(p.online for p in probes) if probes else True
        avg_lat = round(sum(online_lats) / len(online_lats), 1) if online_lats else (_to_float(self._state_val(net_cfg.get("ping_ms_entity")), 0.0) or 0.0)
        raw_ip = self._state_val(net_cfg.get("public_ip_entity")) or ""
        network = NetworkStatus(
            wan_online=wan_online,
            isp_name=net_cfg.get("isp_name", "Home Fiber"),
            public_ip_masked=mask_ip(raw_ip) if raw_ip else "•••.•••.•••.•••",
            download_mbps=_to_float(self._state_val(net_cfg.get("download_mbps_entity")), 0.0) or 0.0,
            upload_mbps=_to_float(self._state_val(net_cfg.get("upload_mbps_entity")), 0.0) or 0.0,
            latency_ms=avg_lat,
            dns_blocked_pct=_to_float(self._state_val(net_cfg.get("dns_blocked_pct_entity"))),
            connected_clients=_to_int(self._state_val(net_cfg.get("connected_clients_entity")), 0) or 0,
            probes=probes,
            latency_history=latency_history or [],
        )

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
                    requires_confirm=bool(dcfg.get("requires_confirm", False)),
                    battery_pct=_to_int(self._state_val(dcfg.get("battery_entity"))),
                    online=online,
                    power_w=_to_float(self._state_val(dcfg.get("power_entity"))),
                    last_seen=_parse_dt(raw.get("last_updated")),
                )
            )

        # 8. Rooms
        climate_by_room = {rs.room_id: rs for rs in room_sensors}
        rooms: list[RoomSummary] = []
        for rcfg in cfg.get("rooms") or []:
            rid = rcfg.get("id", "")
            r_lights = [lt for lt in lights if lt.room_id == rid]
            lights_on = sum(1 for lt in r_lights if lt.is_on)
            occ = self._state_val(rcfg.get("occupancy_entity")) == "on"
            media_playing = any(p.room_id == rid and p.state == "playing" for p in media_players)
            cs = climate_by_room.get(rid)
            rooms.append(
                RoomSummary(
                    id=rid,
                    name=rcfg.get("name", rid),
                    floor=rcfg.get("floor", "Main Floor"),
                    icon=rcfg.get("icon", "home"),
                    temperature_f=cs.temperature_f if cs else None,
                    humidity_pct=cs.humidity_pct if cs else None,
                    lights_on=lights_on,
                    lights_total=len(r_lights),
                    occupancy=occ or media_playing or lights_on > 0,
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
        for app in appliances:
            if app.status == "done":
                alerts.append(
                    DashboardAlert(
                        id=f"alert_app_done_{app.id}",
                        severity="info",
                        domain="appliances",
                        title=f"{app.name} cycle complete",
                        message=f"{app.name} finished its cycle.",
                    )
                )
        for dev in devices:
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
            scenes=scenes,
            media_players=media_players,
            appliances=appliances,
            network=network,
            host=host,
            devices=devices,
            alerts=alerts,
            recent_events=self._events[:25],
        )
