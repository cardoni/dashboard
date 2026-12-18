"""On-demand macOS bandwidth measurements. No command arguments come from HTTP."""

from __future__ import annotations

import asyncio
import json
import math
import os
import sys
from contextlib import suppress

from backend.models import HistoryPoint, NetworkStatus
from backend.storage import TelemetryStore

TOOL = "/usr/bin/networkQuality"


def available() -> bool:
    return sys.platform == "darwin" and os.access(TOOL, os.X_OK)


def parse_result(raw: bytes) -> dict[str, float]:
    data = json.loads(raw)
    if not isinstance(data, dict) or data.get("error"):
        raise ValueError("Incomplete bandwidth test")
    result = {}
    for field, metric in (
        ("dl_throughput", "mac_download_mbps"),
        ("ul_throughput", "mac_upload_mbps"),
    ):
        value = data.get(field)
        if type(value) not in (int, float) or not 0 < value <= 10**15 or not math.isfinite(value):
            raise ValueError("Missing throughput")
        result[metric] = round(value / 1_000_000, 2)
    return result


async def measure() -> dict[str, float]:
    process = await asyncio.create_subprocess_exec(
        TOOL,
        "-M",
        "15",
        "-c",
        stdin=asyncio.subprocess.DEVNULL,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL,
        env={"PATH": "/usr/bin:/bin", "LC_ALL": "C"},
    )
    try:
        async with asyncio.timeout(30):
            raw, _ = await process.communicate()
        if process.returncode != 0 or len(raw) > 1_000_000:
            raise ValueError("Bandwidth test unavailable")
        return parse_result(raw)
    finally:
        if process.returncode is None:
            with suppress(ProcessLookupError):
                process.kill()
            await process.wait()


def add_history(network: NetworkStatus, store: TelemetryStore, macos: bool) -> None:
    history = network.latency_history
    # Never treat a sleep, reboot or lengthy outage as network jitter.
    network.jitter_history = [
        HistoryPoint(timestamp=q.timestamp, value=round(abs(q.value - p.value), 1))
        for p, q in zip(history, history[1:], strict=False)
        if 0 < (q.timestamp - p.timestamp).total_seconds() < 60
    ]
    changes = network.jitter_history
    network.jitter_ms = round(sum(p.value for p in changes) / len(changes), 1) if changes else None
    network.packet_loss_history = store.get_series("wan_probe_failures_pct")
    network.uptime_pct_24h = store.wan_uptime()
    if network.supports_speedtest:
        network.speedtest_provider = "home_assistant"
    elif macos:
        network.speedtest_provider = "macos"
        network.supports_speedtest = True
        down = store.get_series("mac_download_mbps", 1)
        up = store.get_series("mac_upload_mbps", 1)
        if down and up and down[0].timestamp == up[0].timestamp:
            network.download_mbps = down[0].value
            network.upload_mbps = up[0].value
            network.last_speedtest = down[0].timestamp
