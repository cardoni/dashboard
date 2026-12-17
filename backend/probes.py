"""Network latency probes, stdlib host health collector, and optional Ring Summarizer client."""

from __future__ import annotations

import asyncio
import logging
import os
import platform
import shutil
import socket
import time
from collections.abc import Sequence
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal
from urllib.parse import urlparse

import httpx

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


def _read_cpu_pct() -> float:
    try:
        load_1m = os.getloadavg()[0]
        cpus = os.cpu_count() or 1
        return round(min(100.0, max(0.0, (load_1m / cpus) * 100.0)), 1)
    except (AttributeError, OSError):
        return 0.0


def _read_memory_pct() -> float:
    meminfo_path = Path("/proc/meminfo")
    if not meminfo_path.is_file():
        return 0.0
    try:
        values: dict[str, int] = {}
        for line in meminfo_path.read_text(encoding="utf-8").splitlines():
            if ":" not in line:
                continue
            key, rest = line.split(":", 1)
            parts = rest.strip().split()
            if parts and parts[0].isdigit():
                values[key.strip()] = int(parts[0])
        total = values.get("MemTotal", 0)
        if total <= 0:
            return 0.0
        available = values.get("MemAvailable")
        if available is None:
            available = (
                values.get("MemFree", 0)
                + values.get("Buffers", 0)
                + values.get("Cached", 0)
            )
        used = max(0, total - available)
        return round(min(100.0, (used / total) * 100.0), 1)
    except OSError:
        return 0.0


def _read_disk_pct() -> float:
    try:
        usage = shutil.disk_usage("/")
        if usage.total <= 0:
            return 0.0
        return round(min(100.0, (usage.used / usage.total) * 100.0), 1)
    except OSError:
        return 0.0


def _read_uptime_seconds() -> int:
    uptime_path = Path("/proc/uptime")
    if uptime_path.is_file():
        try:
            first_token = uptime_path.read_text(encoding="utf-8").split()[0]
            return max(0, int(float(first_token)))
        except (OSError, ValueError, IndexError):
            pass
    return max(0, int(time.monotonic()))


def _detect_mesh_vpn_status() -> Literal["connected", "local_only", "degraded"]:
    net_dir = Path("/sys/class/net")
    if net_dir.is_dir():
        try:
            ifaces = [p.name.lower() for p in net_dir.iterdir()]
            if any(
                name.startswith(("tailscale", "wg", "zt", "utun"))
                for name in ifaces
            ):
                return "connected"
        except OSError:
            pass
    return "local_only"


def collect_host_health(
    mode: Literal["demo", "ha"] = "demo",
    ha_connected: bool = True,
    ha_latency_ms: float | None = None,
) -> HostHealth:
    """Collect local host metrics using Python stdlib only."""
    hostname = socket.gethostname() or "home-host"
    plat = f"{platform.system()} {platform.release()} ({platform.machine()})".strip()
    return HostHealth(
        hostname=hostname,
        platform=plat,
        cpu_pct=_read_cpu_pct(),
        memory_pct=_read_memory_pct(),
        disk_pct=_read_disk_pct(),
        uptime_seconds=_read_uptime_seconds(),
        ha_connected=ha_connected,
        ha_mode=mode,
        ha_latency_ms=ha_latency_ms,
        mesh_vpn_status=_detect_mesh_vpn_status(),
    )


def _coerce_ring_item(raw: Any, index: int) -> RingSummaryItem | None:
    if not isinstance(raw, dict):
        return None
    summary = str(raw.get("summary") or raw.get("text") or raw.get("message") or "").strip()
    if not summary:
        return None

    camera = str(raw.get("camera") or raw.get("camera_name") or raw.get("device") or "Ring Camera")
    item_id = str(raw.get("id") or f"ring-summary-{index}")

    raw_ts = raw.get("timestamp") or raw.get("created_at") or raw.get("ts")
    timestamp: datetime
    if isinstance(raw_ts, str):
        try:
            timestamp = datetime.fromisoformat(raw_ts.replace("Z", "+00:00"))
        except ValueError:
            timestamp = datetime.now(UTC)
    else:
        timestamp = datetime.now(UTC)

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
    if not cleaned_url:
        return False, []

    parsed = urlparse(cleaned_url)
    if parsed.scheme not in ("http", "https"):
        return False, []

    endpoint = cleaned_url.rstrip("/")
    if not parsed.path or parsed.path == "/":
        endpoint = f"{endpoint}/api/summaries"

    headers: dict[str, str] = {"Accept": "application/json"}
    if token.strip():
        headers["Authorization"] = f"Bearer {token.strip()}"

    try:
        async with httpx.AsyncClient(timeout=timeout_s) as client:
            resp = await client.get(endpoint, headers=headers)
            resp.raise_for_status()
            payload = resp.json()
    except (httpx.HTTPError, ValueError, Exception) as exc:
        logger.debug("Ring summarizer unavailable at %s: %s", endpoint, exc)
        return False, []

    if isinstance(payload, list):
        raw_items = payload
    elif isinstance(payload, dict):
        raw_items = payload.get("items") or payload.get("summaries") or payload.get("events") or []
    else:
        raw_items = []

    items: list[RingSummaryItem] = []
    for idx, raw in enumerate(raw_items):
        coerced = _coerce_ring_item(raw, idx)
        if coerced is not None:
            items.append(coerced)

    return True, items
