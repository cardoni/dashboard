"""FastAPI Backend-for-Frontend (BFF) for the Cardoni Home Dashboard MVP.

Provides the REST control API, live WebSocket snapshot broadcaster (`/ws`),
strict CORS/WS-origin and PIN+confirmation security enforcement, SQLite
telemetry persistence, and static SPA serving for the built React frontend.
"""

from __future__ import annotations

import asyncio
import logging
import os
import uuid
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from backend.config import Settings, get_settings
from backend.ha_client import HomeAssistantClient
from backend.models import (
    ActivityEvent,
    AlarmCommand,
    CommandResult,
    DashboardSnapshot,
    DeviceCommand,
    LightCommand,
    MediaCommand,
    MediaGroupCommand,
    ProbeTarget,
    RingSummaryItem,
    RoomLightsCommand,
    ThermostatCommand,
)
from backend.probes import collect_host_health, fetch_ring_summaries, probe_wan_targets
from backend.security import is_allowed_ws_origin, verify_sensitive_action
from backend.simulator import HomeSimulator
from backend.storage import TelemetryStore

logger = logging.getLogger(__name__)

_PROJECT_ROOT = Path(__file__).resolve().parent.parent
_FRONTEND_DIST = _PROJECT_ROOT / "frontend" / "dist"


class ApplianceActionCommand(BaseModel):
    action: Literal["start", "pause", "resume", "reset", "acknowledge"]


class ConnectionManager:
    """Manages active `/ws` dashboard clients and broadcasts snapshots."""

    def __init__(self) -> None:
        self._connections: set[WebSocket] = set()

    async def connect(self, ws: WebSocket) -> None:
        await ws.accept()
        self._connections.add(ws)

    def disconnect(self, ws: WebSocket) -> None:
        self._connections.discard(ws)

    async def broadcast_json(self, payload: str) -> None:
        if not self._connections:
            return
        stale: list[WebSocket] = []
        for ws in list(self._connections):
            try:
                await ws.send_text(payload)
            except Exception:
                stale.append(ws)
        for ws in stale:
            self._connections.discard(ws)


class DashboardRuntime:
    """Holds live state, storage, simulator/HA adapter, and cached probes for an app instance."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.store = TelemetryStore(settings.dashboard_db_path)
        self.ws_manager = ConnectionManager()
        self.simulator = HomeSimulator(seed=42)
        self.ha_client: HomeAssistantClient | None = None
        if settings.dashboard_mode == "ha":
            self.ha_client = HomeAssistantClient(settings=settings, on_state_change=self.broadcast_snapshot)

        self._live_probes: list[ProbeTarget] = []
        self._ring_connected: bool | None = None
        self._ring_summaries: list[RingSummaryItem] = []
        self._tasks: list[asyncio.Task[Any]] = []
        self._stop_event = asyncio.Event()

    def build_snapshot(self) -> DashboardSnapshot:
        if self.settings.dashboard_mode == "ha" and self.ha_client is not None:
            host = collect_host_health(
                mode="ha",
                ha_connected=self.ha_client.connected,
                ha_latency_ms=self.ha_client.latency_ms,
            )
            return self.ha_client.snapshot(
                host_health=host,
                live_probes=self._live_probes or None,
                ring_summaries=self._ring_summaries,
                ring_connected=bool(self._ring_connected),
                latency_history=self.store.get_series("wan_latency_ms", limit=48),
            )

        host = collect_host_health(mode="demo", ha_connected=True, ha_latency_ms=2.4)
        return self.simulator.snapshot(
            host_health=host,
            live_probes=self._live_probes or None,
            ring_summaries=self._ring_summaries if self._ring_connected else None,
            ring_connected=self._ring_connected,
        )

    async def broadcast_snapshot(self) -> None:
        snap = self.build_snapshot()
        await self.ws_manager.broadcast_json(snap.model_dump_json())

    def log_audit(self, domain: str, title: str, detail: str, severity: str = "info", actor: str = "dashboard") -> None:
        self.store.record_event(
            ActivityEvent(
                id=f"audit_{uuid.uuid4().hex[:10]}",
                timestamp=datetime.now(UTC),
                domain=domain,  # type: ignore[arg-type]
                severity=severity,  # type: ignore[arg-type]
                title=title,
                detail=detail,
                actor=actor,
            )
        )

    async def _demo_ticker_loop(self) -> None:
        while not self._stop_event.is_set():
            try:
                await asyncio.wait_for(self._stop_event.wait(), timeout=3.0)
                break
            except TimeoutError:
                pass
            self.simulator.tick()
            self.store.record_metric("wan_latency_ms", self.simulator.network.latency_ms)
            await self.broadcast_snapshot()

    async def _probes_loop(self) -> None:
        while not self._stop_event.is_set():
            try:
                targets = self.settings.probe_targets()
                if targets and self.settings.dashboard_mode == "ha":
                    probes = await probe_wan_targets(targets, timeout_s=1.5)
                    self._live_probes = probes
                    lats = [p.latency_ms for p in probes if p.online and p.latency_ms is not None]
                    if lats:
                        self.store.record_metric("wan_latency_ms", round(sum(lats) / len(lats), 1))

                if self.settings.ring_summarizer_url.strip():
                    connected, items = await fetch_ring_summaries(
                        self.settings.ring_summarizer_url,
                        token=self.settings.ring_summarizer_token,
                    )
                    self._ring_connected = connected
                    if connected and items:
                        self._ring_summaries = items
            except Exception as exc:
                logger.debug("Background probe iteration error: %s", exc)

            try:
                await asyncio.wait_for(self._stop_event.wait(), timeout=30.0)
                break
            except TimeoutError:
                pass

    async def start(self) -> None:
        self._stop_event.clear()
        if self.settings.dashboard_mode == "ha" and self.ha_client is not None:
            self._tasks.append(asyncio.create_task(self.ha_client.run_forever()))
        else:
            self._tasks.append(asyncio.create_task(self._demo_ticker_loop()))
        self._tasks.append(asyncio.create_task(self._probes_loop()))

    async def stop(self) -> None:
        self._stop_event.set()
        if self.ha_client is not None:
            await self.ha_client.stop()
        for task in self._tasks:
            task.cancel()
        if self._tasks:
            await asyncio.gather(*self._tasks, return_exceptions=True)
        self._tasks.clear()
        self.store.close()


def create_app(settings: Settings | None = None) -> FastAPI:
    """Create and configure an isolated FastAPI application instance."""
    active_settings = settings or get_settings()
    runtime = DashboardRuntime(active_settings)

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        await runtime.start()
        try:
            yield
        finally:
            await runtime.stop()

    app = FastAPI(
        title="Cardoni Home Dashboard API",
        version="0.1.0",
        lifespan=lifespan,
    )
    app.state.runtime = runtime
    app.state.settings = active_settings

    app.add_middleware(
        CORSMiddleware,
        allow_origins=active_settings.allowed_origins_list(),
        allow_credentials=True,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["*"],
    )

    # ------------------------------------------------------------------
    # Health & Snapshot
    # ------------------------------------------------------------------

    @app.get("/api/health")
    async def get_health() -> dict[str, Any]:
        ha_connected = runtime.ha_client.connected if runtime.ha_client is not None else True
        host = collect_host_health(
            mode=active_settings.dashboard_mode,
            ha_connected=ha_connected,
            ha_latency_ms=runtime.ha_client.latency_ms if runtime.ha_client else 2.4,
        )
        return {
            "status": "ok",
            "mode": active_settings.dashboard_mode,
            "ha_connected": ha_connected,
            "host": host.model_dump(),
        }

    @app.get("/api/snapshot", response_model=DashboardSnapshot)
    async def get_snapshot() -> DashboardSnapshot:
        return runtime.build_snapshot()

    # ------------------------------------------------------------------
    # Security & Ring Alarm
    # ------------------------------------------------------------------

    @app.post("/api/security/alarm", response_model=CommandResult)
    async def control_alarm(cmd: AlarmCommand) -> CommandResult:
        if cmd.action == "disarm":
            allowed, reason = verify_sensitive_action(
                active_settings,
                action_name="disarm Ring Alarm",
                confirmed=cmd.confirmed,
                pin=cmd.pin,
                require_pin=True,
            )
            if not allowed:
                runtime.log_audit("security", "Alarm disarm denied", reason, severity="warning")
                raise HTTPException(status_code=403, detail=reason)

        if runtime.ha_client is not None:
            result = await runtime.ha_client.set_alarm(cmd.action)
        else:
            result = runtime.simulator.set_alarm(cmd.action)

        if not result.ok:
            raise HTTPException(status_code=400, detail=result.message)

        runtime.log_audit("security", f"Alarm {cmd.action}", result.message)
        await runtime.broadcast_snapshot()
        return result

    # ------------------------------------------------------------------
    # Climate & Thermostats
    # ------------------------------------------------------------------

    @app.post("/api/climate/thermostats/{thermostat_id}", response_model=CommandResult)
    async def control_thermostat(thermostat_id: str, cmd: ThermostatCommand) -> CommandResult:
        if runtime.ha_client is not None:
            result = await runtime.ha_client.control_thermostat(thermostat_id, cmd)
        else:
            result = runtime.simulator.control_thermostat(thermostat_id, cmd)

        if not result.ok:
            status_code = 404 if "not found" in result.message.lower() else 400
            raise HTTPException(status_code=status_code, detail=result.message)

        runtime.log_audit("climate", f"Thermostat {thermostat_id}", result.message)
        await runtime.broadcast_snapshot()
        return result

    # ------------------------------------------------------------------
    # Lights & Scenes (static routes registered before parameterized ones)
    # ------------------------------------------------------------------

    @app.post("/api/lights/all-off", response_model=CommandResult)
    async def lights_all_off() -> CommandResult:
        if runtime.ha_client is not None:
            result = await runtime.ha_client.all_lights_off()
        else:
            result = runtime.simulator.all_lights_off()

        runtime.log_audit("lights", "All lights off", result.message)
        await runtime.broadcast_snapshot()
        return result

    @app.post("/api/lights/{light_id}", response_model=CommandResult)
    async def control_light(light_id: str, cmd: LightCommand) -> CommandResult:
        if runtime.ha_client is not None:
            result = await runtime.ha_client.control_light(light_id, cmd)
        else:
            result = runtime.simulator.control_light(light_id, cmd)

        if not result.ok:
            status_code = 404 if "not found" in result.message.lower() else 400
            raise HTTPException(status_code=status_code, detail=result.message)

        runtime.log_audit("lights", f"Light {light_id}", result.message)
        await runtime.broadcast_snapshot()
        return result

    @app.post("/api/rooms/{room_id}/lights", response_model=CommandResult)
    async def control_room_lights(room_id: str, cmd: RoomLightsCommand) -> CommandResult:
        if runtime.ha_client is not None:
            result = await runtime.ha_client.control_room_lights(room_id, cmd)
        else:
            result = runtime.simulator.control_room_lights(room_id, cmd)

        if not result.ok:
            status_code = 404 if "no lights" in result.message.lower() else 400
            raise HTTPException(status_code=status_code, detail=result.message)

        runtime.log_audit("lights", f"Room {room_id} lights", result.message)
        await runtime.broadcast_snapshot()
        return result

    @app.post("/api/scenes/{scene_id}/activate", response_model=CommandResult)
    async def activate_scene(scene_id: str) -> CommandResult:
        if runtime.ha_client is not None:
            result = await runtime.ha_client.activate_scene(scene_id)
        else:
            result = runtime.simulator.activate_scene(scene_id)

        if not result.ok:
            status_code = 404 if "not found" in result.message.lower() else 400
            raise HTTPException(status_code=status_code, detail=result.message)

        runtime.log_audit("lights", f"Scene {scene_id}", result.message)
        await runtime.broadcast_snapshot()
        return result

    # ------------------------------------------------------------------
    # Music & Multi-Room Speaker Grouping
    # ------------------------------------------------------------------

    @app.post("/api/media/group", response_model=CommandResult)
    async def group_media_players(cmd: MediaGroupCommand) -> CommandResult:
        if runtime.ha_client is not None:
            result = await runtime.ha_client.set_group(cmd.leader_id, cmd.member_ids)
        else:
            result = runtime.simulator.set_group(cmd.leader_id, cmd.member_ids)

        if not result.ok:
            status_code = 404 if "not found" in result.message.lower() else 400
            raise HTTPException(status_code=status_code, detail=result.message)

        runtime.log_audit("media", "Speaker group updated", result.message)
        await runtime.broadcast_snapshot()
        return result

    @app.post("/api/media/{player_id}/control", response_model=CommandResult)
    async def control_media_player(player_id: str, cmd: MediaCommand) -> CommandResult:
        if runtime.ha_client is not None:
            result = await runtime.ha_client.control_media(player_id, cmd)
        else:
            result = runtime.simulator.control_media(player_id, cmd)

        if not result.ok:
            status_code = 404 if "not found" in result.message.lower() else 400
            raise HTTPException(status_code=status_code, detail=result.message)

        runtime.log_audit("media", f"Media {player_id}", result.message)
        await runtime.broadcast_snapshot()
        return result

    # ------------------------------------------------------------------
    # Smart Appliances (Washer & Dryer)
    # ------------------------------------------------------------------

    @app.post("/api/appliances/{appliance_id}/action", response_model=CommandResult)
    async def control_appliance(appliance_id: str, cmd: ApplianceActionCommand) -> CommandResult:
        if runtime.ha_client is not None:
            result = await runtime.ha_client.control_appliance(appliance_id, cmd.action)
        else:
            result = runtime.simulator.control_appliance(appliance_id, cmd.action)

        if not result.ok:
            status_code = 404 if "not found" in result.message.lower() else 400
            raise HTTPException(status_code=status_code, detail=result.message)

        runtime.log_audit("appliances", f"Appliance {appliance_id}", result.message)
        await runtime.broadcast_snapshot()
        return result

    # ------------------------------------------------------------------
    # IoT Devices (Locks, Covers, Plugs) with PIN Guard on Unlock / Open
    # ------------------------------------------------------------------

    @app.post("/api/devices/{device_id}/control", response_model=CommandResult)
    async def control_device(device_id: str, cmd: DeviceCommand) -> CommandResult:
        snap = runtime.build_snapshot()
        target_dev = next((d for d in snap.devices if d.id == device_id), None)
        if target_dev is None:
            raise HTTPException(status_code=404, detail=f"Device '{device_id}' not found")

        is_sensitive_action = cmd.action in ("unlock", "open") or (
            cmd.action == "toggle" and target_dev.state in ("locked", "closed", "unknown", "unavailable")
        )
        if target_dev.requires_confirm and is_sensitive_action:
            allowed, reason = verify_sensitive_action(
                active_settings,
                action_name=f"{cmd.action} {target_dev.name}",
                confirmed=cmd.confirmed,
                pin=cmd.pin,
                require_pin=True,
            )
            if not allowed:
                runtime.log_audit("devices", f"Denied {cmd.action} on {target_dev.name}", reason, severity="warning")
                raise HTTPException(status_code=403, detail=reason)

        if runtime.ha_client is not None:
            result = await runtime.ha_client.control_device(device_id, cmd.action)
        else:
            result = runtime.simulator.control_device(device_id, cmd.action)

        if not result.ok:
            raise HTTPException(status_code=400, detail=result.message)

        runtime.log_audit("devices", f"Device {target_dev.name}", result.message)
        await runtime.broadcast_snapshot()
        return result

    # ------------------------------------------------------------------
    # Network Speedtest
    # ------------------------------------------------------------------

    @app.post("/api/network/speedtest", response_model=CommandResult)
    async def run_speedtest() -> CommandResult:
        if runtime.ha_client is not None:
            result = await runtime.ha_client.run_speedtest()
        else:
            result = runtime.simulator.run_speedtest()
            runtime.store.record_metric("wan_latency_ms", runtime.simulator.network.latency_ms)

        if not result.ok:
            raise HTTPException(status_code=400, detail=result.message)

        runtime.log_audit("network", "WAN speedtest", result.message)
        await runtime.broadcast_snapshot()
        return result

    # ------------------------------------------------------------------
    # Live WebSocket Stream (`/ws`)
    # ------------------------------------------------------------------

    @app.websocket("/ws")
    async def websocket_endpoint(websocket: WebSocket) -> None:
        origin = websocket.headers.get("origin")
        allowed_origins = active_settings.allowed_origins_list()
        if os.environ.get("VERCEL"):
            host = (
                websocket.headers.get("x-forwarded-host")
                or websocket.headers.get("host")
                or ""
            ).strip()
            if host:
                allowed_origins = [*allowed_origins, f"https://{host}"]
        if not is_allowed_ws_origin(origin, allowed_origins):
            await websocket.close(code=1008, reason="Origin not allowed")
            return

        await runtime.ws_manager.connect(websocket)
        try:
            initial = runtime.build_snapshot()
            await websocket.send_text(initial.model_dump_json())
            while True:
                # Keep connection alive and handle optional client ping messages
                msg = await websocket.receive_text()
                if msg.strip().lower() == "ping":
                    await websocket.send_text(runtime.build_snapshot().model_dump_json())
        except WebSocketDisconnect:
            pass
        except Exception as exc:
            logger.debug("WebSocket client disconnected with error: %s", exc)
        finally:
            runtime.ws_manager.disconnect(websocket)

    # ------------------------------------------------------------------
    # Built Frontend Static SPA Serving (when `frontend/dist/index.html` exists)
    # ------------------------------------------------------------------

    index_html = _FRONTEND_DIST / "index.html"
    if index_html.is_file():
        assets_dir = _FRONTEND_DIST / "assets"
        if assets_dir.is_dir():
            app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

        @app.get("/{full_path:path}", include_in_schema=False)
        async def serve_spa(full_path: str) -> FileResponse:
            if full_path.startswith("api/") or full_path == "api" or full_path == "ws":
                raise HTTPException(status_code=404, detail="Not found")
            candidate = (_FRONTEND_DIST / full_path).resolve()
            if full_path and candidate.is_file() and _FRONTEND_DIST.resolve() in candidate.parents:
                return FileResponse(candidate)
            return FileResponse(index_html)

    return app


app = create_app()
