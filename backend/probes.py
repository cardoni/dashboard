"""Network latency probes, cross-platform host health collector, and optional Ring Summarizer client."""

from __future__ import annotations

import asyncio
import json
import logging
import platform
import socket
import time
from collections.abc import Sequence
from datetime import UTC, datetime
from typing import Any, Literal
from urllib.parse import urlparse

import httpx
import psutil

from backend.config import is_secure_endpoint
from backend.models import HostHealth, ProbeTarget, RingSummaryItem

logger = logging.getLogger(__name__)

_KNOWN_PROBE_NAMES: dict[str, str] = {
    "1.1.1.1": "Cloudflare DNS",
    "1.0.0.1": "Cloudflare DNS",
    "8.8.8.8": "Google DNS",
    "8.8.4.4": "Google DNS",
    "9.9.9.9": "Quad9 DNS",
}


def _normalize_target(target: tuple[str, int] | str) -> tuple[str, int]:
    if isinstance(target, tuple):
        return target[0].strip(), int(target[1])
    entry = target.strip()
    if ":" in entry:
        host, _, port_str = entry.rpartition(":")
        try:
            return host.strip().strip("[]"), int(port_str.strip())
        except ValueError:
            return host.strip().strip("[]"), 443
    return entry, 443


async def _probe_single_target(host: str, port: int, timeout_s: float = 1.5) -> ProbeTarget:
    name = _KNOWN_PROBE_NAMES.get(host, host)
    start = time.perf_counter()
    writer: asyncio.StreamWriter | None = None
    try:
        _, writer = await asyncio.wait_for(
            asyncio.open_connection(host, port),
            timeout=timeout_s,
        )
        elapsed_ms = round((time.perf_counter() - start) * 1000.0, 1)
        return ProbeTarget(
            name=name,
            host=host,
            latency_ms=elapsed_ms,
            packet_loss_pct=0.0,
            online=True,
        )
    except (TimeoutError, OSError, Exception):
        return ProbeTarget(
            name=name,
            host=host,
            latency_ms=None,
            packet_loss_pct=100.0,
            online=False,
        )
    finally:
        if writer is not None:
            writer.close()
            try:
                await asyncio.wait_for(writer.wait_closed(), timeout=0.25)
            except Exception:
                pass


async def probe_wan_targets(
    targets: Sequence[tuple[str, int] | str],
    timeout_s: float = 1.5,
) -> list[ProbeTarget]:
    """Run concurrent async TCP connect probes against WAN targets."""
    normalized = [_normalize_target(t) for t in targets if t]
    if not normalized:
        return []
    results = await asyncio.gather(
        *(_probe_single_target(host, port, timeout_s=timeout_s) for host, port in normalized)
    )
    return list(results)


def _detect_mesh_vpn_status() -> Literal["connected", "local_only", "degraded"]:
    # A macOS utun interface alone cannot identify a mesh VPN.
    for name, stats in psutil.net_if_stats().items():
        if name.lower().startswith(("tailscale", "wg", "zt")):
            return "connected" if stats.isup else "degraded"
    return "local_only"


def collect_host_health(
    mode: Literal["demo", "ha"] = "demo",
    ha_connected: bool = True,
    ha_latency_ms: float | None = None,
) -> HostHealth:
    """Collect local host metrics on the private host."""
    hostname = socket.gethostname() or "home-host"
    plat = f"{platform.system()} {platform.release()} ({platform.machine()})".strip()
    # A restricted Mac can deny the boot-time sysctl independently of the
    # other health metrics. Keep device snapshots available in that case.
    try:
        uptime = max(0, int(time.time() - psutil.boot_time()))
    except (OSError, psutil.Error):
        uptime = None
    try:
        vpn = _detect_mesh_vpn_status()
    except (OSError, psutil.Error):
        vpn = None
    return HostHealth(
        hostname=hostname,
        platform=plat,
        cpu_pct=psutil.cpu_percent(),
        memory_pct=psutil.virtual_memory().percent,
        disk_pct=psutil.disk_usage("/").percent,
        uptime_seconds=uptime,
        ha_connected=ha_connected,
        ha_mode=mode,
        ha_latency_ms=ha_latency_ms,
        mesh_vpn_status=vpn,
    )


def _coerce_ring_item(raw: Any, index: int) -> RingSummaryItem | None:
    if not isinstance(raw, dict):
        return None
    summary = str(
        raw.get("summary")
        or raw.get("description")
        or raw.get("detection_type")
        or raw.get("text")
        or raw.get("message")
        or ""
    ).strip()
    if not summary:
        return None

    camera = str(raw.get("camera") or raw.get("camera_name") or raw.get("device") or "Ring Camera")
    item_id = str(raw.get("id") or f"ring-summary-{index}")

    raw_ts = (
        raw.get("timestamp") or raw.get("start_local") or raw.get("created_at") or raw.get("ts")
    )
    timestamp: datetime
    if isinstance(raw_ts, str):
        try:
            timestamp = datetime.fromisoformat(raw_ts.replace("Z", "+00:00"))
        except ValueError:
            return None
    else:
        return None
    if timestamp.tzinfo is None:
        timestamp = timestamp.replace(tzinfo=UTC)

    raw_sev = str(raw.get("severity") or "info").lower()
    severity: Literal["info", "attention", "alert"]
    if raw_sev in ("alert", "critical", "high"):
        severity = "alert"
    elif raw_sev in ("attention", "warning", "medium"):
        severity = "attention"
    else:
        severity = "info"

    return RingSummaryItem(
        id=item_id,
        camera=camera,
        timestamp=timestamp,
        summary=summary,
        severity=severity,
    )


async def fetch_ring_summaries(
    url: str,
    token: str = "",
    timeout_s: float = 3.0,
) -> tuple[bool, list[RingSummaryItem]]:
    """Fetch read-only Ring camera event summaries from an optional `ring-summarizer` service.

    Returns `(connected, items)` and degrades cleanly when unconfigured or unreachable.
    """
    cleaned_url = url.strip()
    if not is_secure_endpoint(cleaned_url):
        return False, []

    parsed = urlparse(cleaned_url)

    endpoint = cleaned_url.rstrip("/")
    if not parsed.path or parsed.path == "/":
        endpoint = f"{endpoint}/api/reports/{datetime.now().date().isoformat()}"

    headers: dict[str, str] = {"Accept": "application/json"}
    if token.strip():
        headers["Authorization"] = f"Bearer {token.strip()}"

    content = bytearray()
    try:
        async with httpx.AsyncClient(timeout=timeout_s, trust_env=False) as client:
            async with client.stream("GET", endpoint, headers=headers) as response:
                response.raise_for_status()
                size = 0
                async for block in response.aiter_bytes():
                    size += len(block)
                    if size > 2_000_000:
                        return False, []
                    content.extend(block)
                payload = json.loads(content)
    except (httpx.HTTPError, ValueError, RecursionError):
        logger.debug("Ring report unavailable")
        return False, []

    if isinstance(payload, list):
        raw_items = payload
    elif isinstance(payload, dict) and isinstance(payload.get("cameras"), list):
        raw_items = [
            entry
            for camera in payload["cameras"]
            if isinstance(camera, dict)
            for entry in (camera.get("entries") or [])
        ]
    elif isinstance(payload, dict):
        raw_items = payload.get("items", payload.get("summaries", payload.get("events")))
    else:
        return False, []
    if not isinstance(raw_items, list):
        return False, []

    items: list[RingSummaryItem] = []
    for idx, raw in enumerate(raw_items):
        coerced = _coerce_ring_item(raw, idx)
        if coerced is not None:
            items.append(coerced)

    return True, sorted(items, key=lambda item: item.timestamp, reverse=True)[:25]
