from datetime import UTC, datetime, timedelta

import httpx

from backend.probes import fetch_ring_summaries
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
