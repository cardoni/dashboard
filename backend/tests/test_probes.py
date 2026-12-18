from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock, Mock

import httpx
import pytest

from backend import network_quality
from backend.models import HistoryPoint, NetworkStatus
from backend.probes import collect_host_health, fetch_ring_summaries
from backend.storage import TelemetryStore


async def test_daily_report_without_query_credentials(monkeypatch):
    requests = []

    def handler(request):
        requests.append(request)
        return httpx.Response(
            200,
            json={
                "cameras": [
                    {
                        "camera_name": "Porch",
                        "entries": [
                            {
                                "camera_name": "Porch",
                                "start_local": "2026-05-04T05:00:00-07:00",
                                "description": "A package arrived.",
                            },
                            {
                                "camera_name": "Porch",
                                "start_local": "2026-05-04T09:01:00-07:00",
                                "detection_type": "motion",
                            },
                        ],
                    }
                ]
            },
        )

    client = httpx.AsyncClient
    monkeypatch.setattr(
        httpx, "AsyncClient", lambda **opts: client(transport=httpx.MockTransport(handler), **opts)
    )
    ok, items = await fetch_ring_summaries("https://reports.example", "test-secret")
    assert ok and [i.summary for i in items] == ["motion", "A package arrived."]
    assert len(requests) == 1
    assert requests[0].headers["Authorization"] == "Bearer test-secret"
    assert requests[0].url.path == f"/api/reports/{datetime.now().date().isoformat()}"
    assert not requests[0].url.query
    assert await fetch_ring_summaries("http://reports.example", "test-secret") == (False, [])
    assert await fetch_ring_summaries("https://reports.example/?token=bad") == (False, [])
    assert len(requests) == 1


def test_wan_history_and_private_database(tmp_path):
    db = tmp_path / "telemetry.db"
    store = TelemetryStore(db)
    assert db.stat().st_mode & 0o777 == 0o600
    assert store.wan_uptime() is None
    store.record_metric("wan_online", 0, datetime.now(UTC) - timedelta(days=4))
    store.record_metric("wan_online", 1)
    store.record_metric("wan_online", 0)
    assert store.wan_uptime() == 50
    store.prune()
    assert len(store.get_series("wan_online")) == 2
    store.close()


def test_network_quality_parsing():
    assert network_quality.parse_result(
        b'{"dl_throughput":321456789, "ul_throughput":70000000, "other":"private"}'
    ) == {"mac_download_mbps": 321.46, "mac_upload_mbps": 70}
    for raw in [
        b"invalid",
        b"[]",
        b"{}",
        b'{"dl_throughput":2345}',
        b'{"dl_throughput":123, "ul_throughput":true}',
        b'{"dl_throughput":-123, "ul_throughput":123}',
        b'{"dl_throughput":NaN, "ul_throughput":123}',
        b'{"error":"failed","dl_throughput":123, "ul_throughput":123}',
    ]:
        with pytest.raises(ValueError):
            network_quality.parse_result(raw)


def test_restricted_mac_health_keeps_device_snapshots_available(monkeypatch):
    for name in ("boot_time", "net_if_stats"):
        monkeypatch.setattr("backend.probes.psutil." + name, Mock(side_effect=PermissionError))
    host = collect_host_health("ha")
    assert host.uptime_seconds is None and host.mesh_vpn_status is None
    assert host.ha_connected and host.ha_mode == "ha"


async def test_mac_timeout_stops_the_child_process(monkeypatch):
    proc = Mock(returncode=None, communicate=AsyncMock(side_effect=TimeoutError), wait=AsyncMock())
    spawn = AsyncMock(return_value=proc)
    monkeypatch.setattr(network_quality.asyncio, "create_subprocess_exec", spawn)
    with pytest.raises(TimeoutError):
        await network_quality.measure()
    assert spawn.call_args.args == ("/usr/bin/networkQuality", "-M", "15", "-c")
    assert set(spawn.call_args.kwargs["env"]) == {"PATH", "LC_ALL"}
    proc.kill.assert_called_once()
    proc.wait.assert_awaited_once()


def test_network_history_skips_sleep_and_torn_samples():
    store = TelemetryStore(":memory:")
    now = datetime.now(UTC)
    for delta, value in [(124, 5), (110, 8), (100, 10), (20, 50)]:
        store.record_sample(
            {"wan_latency_ms": value, "wan_probe_failures_pct": 0}, now - timedelta(seconds=delta)
        )
    store.record_sample({"wan_probe_failures_pct": 50, "mac_upload_mbps": 2}, now)
    store.record_metric("mac_download_mbps", 1, now - timedelta(seconds=1))
    network = NetworkStatus(
        supports_speedtest=False, latency_history=store.get_series("wan_latency_ms")
    )
    network_quality.add_history(network, store, True)
    assert network.jitter_ms == 2.5
    assert [point.value for point in network.jitter_history] == [3, 2]
    assert network.packet_loss_history[-1] == HistoryPoint(timestamp=now, value=50)
    assert network.last_speedtest is None
    store.close()
