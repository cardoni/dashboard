"""Private Home Assistant dashboard and isolated in-memory simulator."""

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
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from backend import network_quality
from backend.access import Access, Attempts
from backend.config import Settings, get_settings, is_secure_endpoint
from backend.connections import SetupError, review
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
from backend.security import verify_sensitive_action
from backend.simulator import HomeSimulator
from backend.storage import TelemetryStore

logger = logging.getLogger(__name__)

_PROJECT_ROOT = Path(__file__).resolve().parent.parent
_FRONTEND_DIST = _PROJECT_ROOT / "frontend" / "dist"


class Confirmation(BaseModel):
    pin: str | None = None
    confirmed: bool = False


class ImportCommand(Confirmation):
    revision: str


class SpeedtestCommand(BaseModel):
    provider: Literal["macos", "home_assistant"]
    confirmed: Literal[True]


class ApplianceActionCommand(Confirmation):
    action: Literal["start", "pause", "resume", "reset", "acknowledge"]


class ConnectionManager:
    """Manages active `/ws` dashboard clients and broadcasts snapshots."""

    def __init__(self, access: Access) -> None:
        self.access = access
        self._connections: dict[WebSocket, asyncio.Lock] = {}

    async def connect(self, ws: WebSocket) -> None:
        if len(self._connections) >= 20:
            await ws.close(code=1008)
            raise WebSocketDisconnect(1008)
        self._connections[ws] = asyncio.Lock()
        await ws.accept()

    def disconnect(self, ws: WebSocket) -> None:
        self._connections.pop(ws, None)

    async def send(self, ws: WebSocket, payload: str) -> None:
        lock = self._connections.get(ws)
        if lock is None:
            return
        try:
            async with asyncio.timeout(2), lock:
                if ws not in self._connections:
                    return
                if self.access.authorized(ws):
                    await ws.send_text(payload)
                    return
                code = 1008
        except Exception:
            code = 1013
        self.disconnect(ws)
        try:
            await asyncio.wait_for(ws.close(code=code), timeout=0.5)
        except Exception:
            pass

    async def broadcast_json(self, payload: str) -> None:
        # A stalled wall display must not delay delivery to other browsers.
        await asyncio.gather(*(self.send(ws, payload) for ws in list(self._connections)))


class DashboardRuntime:
    """Holds live state, storage, simulator/HA adapter, and cached probes for an app instance."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.access = Access(settings)
        self.store = TelemetryStore(settings.dashboard_db_path if self.access.live else ":memory:")
        self.ws_manager = ConnectionManager(self.access)
        self._pending_snapshot = asyncio.Event()
        self._probe_lock = asyncio.Lock()
        self.speedtests = Attempts(1, 300)
        self.macos_test = (
            self.access.live and settings.macos_speedtest and network_quality.available()
        )
        self.mapping_lock = asyncio.Lock()
        self._ha_task: asyncio.Task[None] | None = None
        self._health = None
        self.simulator = HomeSimulator(seed=42)
        self.ha_client: HomeAssistantClient | None = None
        if settings.dashboard_mode == "ha":
            self.ha_client = HomeAssistantClient(
                settings=settings, on_state_change=self.queue_snapshot
            )

        self._live_probes: list[ProbeTarget] = []
        self._ring_connected: bool | None = None
        self._ring_summaries: list[RingSummaryItem] = []
        self._tasks: list[asyncio.Task[Any]] = []
        self._stop_event = asyncio.Event()

    def build_snapshot(self) -> DashboardSnapshot:
        if self.settings.dashboard_mode == "ha" and self.ha_client is not None:
            if self._health is None:
                self._health = collect_host_health(mode="ha")
            host = self._health.model_copy(
                update={
                    "ha_connected": self.ha_client.connected,
                    "ha_latency_ms": self.ha_client.latency_ms,
                }
            )
            snapshot = self.ha_client.snapshot(
                host_health=host,
                live_probes=self._live_probes or None,
                ring_summaries=self._ring_summaries,
                ring_connected=bool(self._ring_connected),
                latency_history=self.store.get_series("wan_latency_ms", limit=48),
            )

            network_quality.add_history(
                snapshot.network,
                self.store,
                self.macos_test and not self.ha_client.speedtest_configured,
            )
            snapshot.recent_events = sorted(
                [*snapshot.recent_events, *self.store.list_events(25)],
                key=lambda event: event.timestamp,
                reverse=True,
            )[:25]
            return snapshot

        return self.simulator.snapshot()

    async def queue_snapshot(self) -> None:
        self._pending_snapshot.set()

    async def _stream_loop(self) -> None:
        # A Hue room may update dozens of entities in one burst. Keep the HA
        # receiver free to process acknowledgements even on slow tablet Wi-Fi.
        while True:
            await self._pending_snapshot.wait()
            await asyncio.sleep(0.12)
            self._pending_snapshot.clear()
            try:
                await self.broadcast_snapshot()
            except Exception:
                logger.warning("Snapshot update failed")

    async def probe(self) -> None:
        async with self._probe_lock:
            targets = self.settings.probe_targets()
            if not targets or not self.ha_client:
                return
            self._live_probes = await probe_wan_targets(targets, timeout_s=1.5)
            lats = [
                p.latency_ms for p in self._live_probes if p.online and p.latency_ms is not None
            ]
            readings = {"wan_online": float(bool(lats))}
            if self._live_probes:
                failed = sum(not probe.online for probe in self._live_probes)
                readings["wan_probe_failures_pct"] = round(100 * failed / len(self._live_probes), 1)
            if lats:
                readings["wan_latency_ms"] = round(sum(lats) / len(lats), 1)
            self.store.record_sample(readings)
            await self.queue_snapshot()

    async def broadcast_snapshot(self) -> None:
        snap = self.build_snapshot()
        await self.ws_manager.broadcast_json(snap.model_dump_json())

    def log_audit(
        self, domain: str, title: str, detail: str, severity: str = "info", actor: str = "dashboard"
    ) -> None:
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
            await self.broadcast_snapshot()

    async def _probes_loop(self) -> None:
        while not self._stop_event.is_set():
            try:
                self.store.prune()
                self._health = await asyncio.to_thread(collect_host_health, "ha")
                await self.queue_snapshot()
                await self.probe()
                if self.settings.ring_summarizer_url.strip():
                    connected, items = await fetch_ring_summaries(
                        self.settings.ring_summarizer_url,
                        token=self.settings.ring_summarizer_token,
                    )
                    self._ring_connected = connected
                    self._ring_summaries = items if connected else []
                    await self.queue_snapshot()
            except Exception as exc:
                logger.warning("Background probe failed (%s)", type(exc).__name__)

            try:
                await asyncio.wait_for(self._stop_event.wait(), timeout=30.0)
                break
            except TimeoutError:
                pass

    async def start(self) -> None:
        self._stop_event.clear()
        if self.settings.dashboard_mode == "ha" and self.ha_client is not None:
            self._ha_task = asyncio.create_task(self.ha_client.run_forever())
            self._tasks.append(asyncio.create_task(self._stream_loop()))
            self._tasks.append(asyncio.create_task(self._probes_loop()))
        else:
            self._tasks.append(asyncio.create_task(self._demo_ticker_loop()))

    async def reload_home(self) -> None:
        replacement = HomeAssistantClient(
            settings=self.settings, on_state_change=self.queue_snapshot
        )
        previous, task = self.ha_client, self._ha_task
        self.ha_client = replacement
        self._ha_task = asyncio.create_task(replacement.run_forever())
        if previous and task:
            await previous.stop()
            task.cancel()
            await asyncio.gather(task, return_exceptions=True)
        await self.queue_snapshot()

    async def stop(self) -> None:
        self._stop_event.set()
        if self._ha_task:
            self._tasks.append(self._ha_task)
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
    if os.environ.get("VERCEL"):
        raise RuntimeError("The home API must run privately. Publish only the static demo.")
    if active_settings.dashboard_mode == "ha":
        if not active_settings.dashboard_password_hash or not active_settings.ha_token:
            raise RuntimeError("Run backend.setup_home before starting live mode.")
        if not is_secure_endpoint(active_settings.ha_url):
            raise RuntimeError("Use HTTPS or a loopback Home Assistant URL.")
        if Path(active_settings.home_config_path).name == "home.example.yaml":
            raise RuntimeError("Review and save a private home mapping first.")
    runtime = DashboardRuntime(active_settings)
    access = runtime.access

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        await runtime.start()
        try:
            yield
        finally:
            await runtime.stop()

    app = FastAPI(
        title="Cardoni Home Dashboard API",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        lifespan=lifespan,
    )
    app.state.runtime = runtime
    app.state.settings = active_settings

    access.install(app)

    async def guard(action: str, cmd: AlarmCommand | DeviceCommand | Confirmation, domain: str):
        async with access.hash_lock:
            if access.live:
                access.pins.charge()
            allowed, reason = await asyncio.to_thread(
                verify_sensitive_action, active_settings, action, cmd.confirmed, cmd.pin
            )
            if not allowed:
                runtime.log_audit(domain, "Action denied", reason, severity="warning")
                raise HTTPException(403, reason)
            access.pins.times.clear()

    # ------------------------------------------------------------------
    # Health & Snapshot
    # ------------------------------------------------------------------

    async def check_additions():
        if not runtime.ha_client or not runtime.ha_client.connected:
            raise HTTPException(503, "Wait for Home Assistant to reconnect.")
        access.probes.charge()
        try:
            return await review(active_settings)
        except SetupError as exc:
            raise HTTPException(409, str(exc)) from None
        except Exception:
            raise HTTPException(502, "Could not check Home Assistant. Try again shortly.") from None

    @app.post("/api/connections/check")
    async def discover_additions():
        plan = await check_additions()
        return {"names": plan.names, "revision": plan.revision}

    @app.post("/api/connections/import", response_model=CommandResult)
    async def import_additions(cmd: ImportCommand) -> CommandResult:
        if not runtime.ha_client:
            raise HTTPException(404)
        await guard("add these devices", cmd, "system")
        async with runtime.mapping_lock:
            plan = await check_additions()
            try:
                plan.save(cmd.revision)
            except SetupError as exc:
                raise HTTPException(409, str(exc)) from None
            except OSError:
                raise HTTPException(409, "Check private file permissions on the Mac.") from None
            await runtime.reload_home()
            runtime.log_audit("system", "Home updated", f"Added {len(plan.names)} readings.")
            return CommandResult(ok=True, message="Mapping saved. Refreshing Home Assistant.")

    @app.get("/api/health")
    async def get_health() -> dict[str, Any]:
        host = runtime.build_snapshot().host
        ha_connected = host.ha_connected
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
            await guard("disarm the alarm", cmd, "security")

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

        if not result.ok:
            raise HTTPException(400, result.message)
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
    async def activate_scene(scene_id: str, cmd: Confirmation | None = None) -> CommandResult:
        if runtime.ha_client is not None:
            await guard("activate this scene", cmd or Confirmation(), "lights")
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
            if cmd.action in {"start", "resume", "reset"}:
                await guard(f"{cmd.action} this appliance", cmd, "appliances")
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

        if target_dev.category in {"lock", "cover"} and cmd.action == "toggle":
            raise HTTPException(403, "Choose an explicit lock or door action.")
        if cmd.action in {"unlock", "open"} or (
            target_dev.requires_confirm and target_dev.category in {"switch", "plug"}
        ):
            await guard(f"{cmd.action} {target_dev.name}", cmd, "devices")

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
    # Camera previews and network checks
    # ------------------------------------------------------------------

    @app.get("/api/cameras/{camera_id}/snapshot")
    async def camera_image(camera_id: str) -> Response:
        if runtime.ha_client is None:
            raise HTTPException(404, "Camera unavailable.")
        access.photos.charge()
        image = await runtime.ha_client.camera_snapshot(camera_id)
        if not image:
            raise HTTPException(502, "Camera image unavailable.")
        content, mime = image
        return Response(content, media_type=mime)

    @app.post("/api/network/probe")
    async def refresh_probe() -> CommandResult:
        if not runtime.ha_client or not active_settings.probe_targets():
            raise HTTPException(400, "No network checks configured.")
        access.probes.charge()
        await runtime.probe()
        return CommandResult(ok=True, message="Network checks updated.")

    @app.post("/api/network/speedtest", response_model=CommandResult)
    async def run_speedtest(cmd: SpeedtestCommand | None = None) -> CommandResult:
        if runtime.ha_client is not None:
            if runtime.ha_client.speedtest_configured:
                if not cmd:
                    raise HTTPException(403, "Confirm the Home Assistant bandwidth test first.")
                if cmd.provider != "home_assistant":
                    raise HTTPException(409, "Speed test provider changed. Refresh the dashboard.")
                runtime.speedtests.charge()
                result = await runtime.ha_client.run_speedtest()
            elif runtime.macos_test:
                if not cmd or cmd.provider != "macos":
                    raise HTTPException(403, "Confirm the Mac bandwidth test first.")
                runtime.speedtests.charge()
                try:
                    values = await network_quality.measure()
                except (OSError, TimeoutError, ValueError):
                    raise HTTPException(502, "The Mac could not complete a speed test.") from None
                runtime.store.record_sample(values)
                result = CommandResult(ok=True, message="Mac speed test complete.")
            else:
                raise HTTPException(400, "No speed test provider configured.")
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
        if not access.trusted(websocket) or not access.authorized(websocket):
            await websocket.close(code=1008)
            return
        try:
            await runtime.ws_manager.connect(websocket)
            initial = runtime.build_snapshot()
            await runtime.ws_manager.send(websocket, initial.model_dump_json())
            while True:
                # Keep connection alive and handle optional client ping messages
                msg = await asyncio.wait_for(websocket.receive_text(), timeout=60)
                if not access.authorized(websocket) or len(msg) > 16:
                    await websocket.close(code=1008)
                    return
                if msg == "ping":
                    await asyncio.sleep(0.1)
                    if not access.authorized(websocket):
                        await websocket.close(code=1008)
                        return
                    await runtime.ws_manager.send(
                        websocket, runtime.build_snapshot().model_dump_json()
                    )
        except TimeoutError:
            await websocket.close(code=1001)
        except WebSocketDisconnect:
            pass
        except Exception:
            logger.debug("WebSocket disconnected")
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
