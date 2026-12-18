"""Camera links use reviewed HA entities and never expose an upstream origin."""

from unittest.mock import patch

import pytest

from backend.config import Settings
from backend.discovery import build_mapping
from backend.ha_client import HomeAssistantClient, _project_state
from backend.models import HostHealth


def _home(origin="http://127.0.0.1:8123", *, platform="ring", role="live_view", eid="camera.porch"):
    # Simulate a renamed camera with no recording subscription.
    state = {
        "entity_id": eid,
        "state": "idle",
        "attributes": {
            "access_token": "private-test-token",
            "last_video_id": None,
            "video_url": None,
        },
    }
    mapping = build_mapping(
        {
            "get_config": {},
            "get_states": [state],
            "config/entity_registry/list": [
                {"entity_id": eid, "platform": platform, "translation_key": role}
            ],
            "config/device_registry/list": [],
            "config/area_registry/list": [],
            "config/floor_registry/list": [],
        }
    )
    settings = Settings(
        _env_file=None, dashboard_mode="ha", ha_url=origin, ha_token="private-test-token"
    )
    with patch.object(Settings, "load_home_config", return_value=mapping):
        home = HomeAssistantClient(settings)
    home.states[eid] = _project_state(eid, state)
    home._connected = True
    return home


@pytest.mark.parametrize(
    "origin, local",
    [
        ("http://127.0.0.1:8123", True),
        ("http://localhost:8123/", True),
        ("https://localhost:8123", False),
        ("http://127.0.0.1:8124", False),
        ("https://private.example.org", False),
    ],
)
def test_ha_link_uses_only_local_capability(origin, local):
    home = _home(origin)
    snapshot = home.snapshot(host_health=HostHealth(ha_mode="ha"))
    assert snapshot.host.ha_local is local
    (camera,) = snapshot.security.cameras
    assert camera.live_view_available is local
    assert camera.snapshot_url is None and camera.snapshot_source == "ring_recording"
    serialized = snapshot.model_dump_json()
    assert "private-test-token" not in serialized and origin not in serialized
    home._connected = False
    assert not home.snapshot().security.cameras[0].live_view_available


def test_ring_link_requires_reviewed_live_entity_and_current_availability():
    for home in (
        _home(platform="other"),
        _home(role=None),
        _home(eid="camera.porch_live_view", role="other"),
    ):
        assert not home.snapshot().security.cameras[0].live_view_available
    assert not _home(role="last_recording").snapshot().security.cameras
    home = _home()
    home.states["camera.porch"]["state"] = "unavailable"
    assert not home.snapshot().security.cameras[0].live_view_available
