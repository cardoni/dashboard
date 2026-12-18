"""Read-only live setup, exercised against a local fake HA WebSocket server."""

from __future__ import annotations

import base64
import copy
import hashlib
import json
from contextlib import nullcontext
from pathlib import Path
from unittest.mock import AsyncMock
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
import websockets
import yaml

from backend import ha_authorize as auth
from backend import setup_home as setup
from backend.config import Settings
from backend.discovery import Record, build_mapping, with_additions
from backend.ha_client import HomeAssistantClient
from backend.security import verify_pin

TOKEN = "EXAMPLE.home-assistant.token"
PASSWORD = "examples-for-tests-only"
PRIVATE = "camera-credential"


@pytest.fixture
def inventory() -> Record:
    data: Record = {
        "get_config": {"unit_system": {"temperature": "°C"}, "latitude": 98},
        "get_states": [],
        "config/area_registry/list": [{"area_id": "office", "name": "Office", "floor_id": "upper"}],
        "config/floor_registry/list": [{"floor_id": "upper", "name": "Upper"}],
        "config/device_registry/list": [{"id": "light1", "area_id": "office"}],
        "config/entity_registry/list": [],
    }

    def add(entity: str, platform: str, device: str = "", **attrs) -> None:
        data["get_states"].append({"entity_id": entity, "state": "off", "attributes": attrs})
        data["config/entity_registry/list"].append(
            {"entity_id": entity, "platform": platform, "device_id": device}
        )

    add("light.desk", "hue", "light1", friendly_name="Desk")
    add("light.desk_segment_1", "hue", "light1")
    data["config/entity_registry/list"][-1]["hidden_by"] = "integration"
    add("scene.energize", "hue")
    add("scene.unlock", "homeassistant")
    add("camera.porch_live_view", "ring", "ring1", access_token=PRIVATE, entity_picture="/hidden")
    add("camera.porch_last_recording", "ring", "ring1")
    add("event.porch_motion", "ring", "ring1", device_class="motion")
    add("sensor.porch_activity", "ring", "ring1", device_class="timestamp")
    data["config/entity_registry/list"][-1]["translation_key"] = "last_activity"
    add("sensor.porch_battery", "ring", "ring1", device_class="battery")
    add("sensor.garage_battery", "ring", "ring2", device_class="battery")
    add("switch.porch_motion_detection", "ring", "ring1")
    add("sensor.washer_current_status", "lg_thinq", "tower")
    add("sensor.washer_remaining_time", "lg_thinq", "tower")
    add("sensor.washer_total_time", "lg_thinq", "tower")
    add("binary_sensor.washer_door_lock", "lg_thinq", "tower", device_class="lock")
    add("binary_sensor.washer_remote_start", "lg_thinq", "tower")
    add("button.washer_start", "lg_thinq", "tower")
    add("button.washer_pause", "lg_thinq", "tower")
    add("sensor.dryer_current_status", "lg_thinq", "tower")
    add("sensor.dryer_remaining_time", "lg_thinq", "tower")
    add("button.dryer_start", "lg_thinq", "tower")
    add("lock.front_door", "mqtt")
    add("alarm_control_panel.main", "mqtt")
    add("cover.garage", "mqtt")
    add("sensor.office_air", "hue", "light1", device_class="temperature")
    add("media_player.speaker", "sonos", supported_features=524288)
    add("sensor.speedtest_download", "speedtestdotnet")
    return data


def test_room_and_device_links(inventory):
    config = build_mapping(inventory)
    assert config["lights"] == [{"name": "Desk", "entity_id": "light.desk", "room_id": "office"}]
    assert config["rooms"][0]["floor"] == "Upper"
    assert config["climate"]["temperature_unit"] == "C"
    assert config["climate"]["room_sensors"][0]["temperature_entity"] == "sensor.office_air"
    assert config["network"]["download_mbps_entity"] == "sensor.speedtest_download"
    assert config["media_players"][0]["supports_grouping"] is True
    assert [s["entity_id"] for s in config["scenes"]] == ["scene.energize"]
    (camera,) = config["security"]["cameras"]
    assert camera["provider"] == "ring"
    assert camera["motion_entity"] == "event.porch_motion"
    assert camera["activity_entity"] == "sensor.porch_activity"
    assert camera["battery_entity"] == "sensor.porch_battery"
    assert config["devices"] == []
    assert "alarm_entity_id" not in config["security"]
    for key in ("button.", "latitude", PRIVATE, "/hidden", "motion_detection", "door_lock"):
        assert key not in repr(config)


def test_offline_media_player_discovery_keeps_grouping_dynamic(inventory):
    inventory["get_states"] = [{"entity_id": "media_player.speaker", "state": "unavailable"}]
    inventory["config/entity_registry/list"] = [
        {"entity_id": "media_player.speaker", "platform": "custom_audio", "unique_id": PRIVATE}
    ]
    (player,) = build_mapping(inventory)["media_players"]
    assert "supports_grouping" not in player
    assert player["grouping_platform"] == "custom_audio"
    assert PRIVATE not in repr(player)


def test_hue_rooms_and_zones_do_not_duplicate_fixtures(inventory):
    inventory["get_states"] = [
        {"entity_id": "light.desk"},
        {"entity_id": "scene.energize"},
        {"entity_id": "light.room", "attributes": {"entity_id": ["light.desk"]}},
        {"entity_id": "light.unavailable_room", "state": "unavailable"},
        {"entity_id": "light.generic", "attributes": {"entity_id": []}},
        {"entity_id": "light.group"},
        {
            "entity_id": "light.zone",
            "attributes": {"entity_id": ["light.desk"], "friendly_name": "East"},
        },
        {"entity_id": "light.south"},
    ]
    for slug, model in (
        ("room", "Room"),
        ("unavailable_room", "Room"),
        ("zone", "Zone"),
        ("south", "zone"),
    ):
        inventory["config/device_registry/list"].append({"id": slug, "model": model})
        inventory["config/entity_registry/list"].append(
            {"entity_id": f"light.{slug}", "device_id": slug, "platform": "hue"}
        )
    inventory["config/entity_registry/list"].append(
        {"entity_id": "light.group", "platform": "group"}
    )
    mapping = build_mapping(inventory)
    assert [row["entity_id"] for row in mapping["lights"]] == ["light.desk"]
    assert [room["id"] for room in mapping["rooms"]] == ["office"]
    assert mapping["scenes"] == [{"entity_id": "scene.energize", "name": "Energize"}]
    assert mapping["light_zones"] == [
        {"entity_id": "light.south", "name": "South"},
        {"entity_id": "light.zone", "name": "East"},
    ]


def test_scene_only_does_not_create_unassigned_room(inventory):
    inventory["get_states"] = [{"entity_id": "scene.energize"}]
    assert build_mapping(inventory)["rooms"] == []
    inventory["get_states"].append({"entity_id": "light.floor_lamp"})
    mapping = build_mapping(inventory)
    assert mapping["lights"][0]["room_id"] == "unassigned"
    assert mapping["scenes"][0].get("room_id") is None
    assert [room["id"] for room in mapping["rooms"]] == ["unassigned"]


def test_ring_requires_registry_provenance_and_separate_light_opt_in(inventory):
    inventory["get_states"].extend(
        [{"entity_id": "light.porch"}, {"entity_id": "camera.ring_guest"}]
    )
    inventory["config/entity_registry/list"].extend(
        [
            {"entity_id": "light.porch", "platform": "ring", "device_id": "ring1"},
            {"entity_id": "camera.ring_guest", "platform": "generic"},
        ]
    )
    config = build_mapping(inventory)
    assert [row["entity_id"] for row in config["lights"]] == ["light.desk"]
    assert "provider" not in config["security"]["cameras"][1]
    config = build_mapping(inventory, allow_controls=True)
    assert [row["entity_id"] for row in config["lights"]] == ["light.desk", "light.porch"]


def test_control_opt_in_and_washtower(inventory):
    config = build_mapping(inventory, allow_controls=True)
    washer = next(item for item in config["appliances"] if item["appliance_type"] == "washer")
    dryer = next(item for item in config["appliances"] if item["appliance_type"] == "dryer")
    assert washer["remaining_time_entity"] == "sensor.washer_remaining_time"
    assert dryer["remaining_time_entity"] == "sensor.dryer_remaining_time"
    assert washer["start_entity"] == "button.washer_start"
    assert washer["pause_entity"] == "button.washer_pause"
    assert "start_entity" not in dryer  # no matching remote-start sensor
    assert "door_entity" not in washer
    assert config["security"]["alarm_entity_id"] == "alarm_control_panel.main"
    assert [item["category"] for item in config["devices"]] == ["cover", "lock"]
    assert all(item["requires_confirm"] for item in config["devices"])


def test_refresh_preserves_custom_appliance_id(inventory):
    existing = build_mapping(inventory)
    machine = next(a for a in existing["appliances"] if a["id"] == "washer")
    machine["id"] = "laundry_upstairs"
    merged = with_additions(existing, build_mapping(inventory, allow_controls=True))
    assert len(merged["appliances"]) == 2
    washer = next(a for a in merged["appliances"] if a["id"] == "laundry_upstairs")
    assert washer["pause_entity"] == "button.washer_pause"
    assert "pause_entity" not in machine


def test_weather_and_renamed_lg_sensors(inventory):
    inventory["get_states"].append({"entity_id": "weather.forecast_home"})
    inventory["config/device_registry/list"].append({"id": "side", "model": "FOO (DEVICE_DRYER)"})
    for eid, role in (
        ("sensor.spinning", "current_state"),
        ("sensor.end", "remain"),
        ("sensor.length", "total"),
        ("binary_sensor.enabled", "remote_control_enabled"),
    ):
        inventory["get_states"].append({"entity_id": eid})
        inventory["config/entity_registry/list"].append(
            {
                "entity_id": eid,
                "translation_key": role,
                "platform": "lg_thinq",
                "device_id": "side",
            }
        )
    inventory["get_states"].append(
        {
            "entity_id": "select.side_mode",
            "attributes": {"options": ["start", "stop", "power_off"]},
        }
    )
    inventory["config/entity_registry/list"].append(
        {
            "entity_id": "select.side_mode",
            "platform": "lg_thinq",
            "device_id": "side",
            "translation_key": "operation_mode",
        }
    )
    config = build_mapping(inventory, allow_controls=True)
    assert config["climate"]["outdoor_condition_entity"] == "weather.forecast_home"
    dryer = next(a for a in config["appliances"] if a["state_entity"] == "sensor.spinning")
    assert dryer["appliance_type"] == "dryer"
    assert dryer["remaining_time_entity"] == "sensor.end"
    assert dryer["total_time_entity"] == "sensor.length"
    assert dryer["remote_start_entity"] == "binary_sensor.enabled"
    assert dryer["operation_entity"] == "select.side_mode"
    assert "pause_entity" not in dryer
    inventory["get_states"].append({"entity_id": "weather.other"})
    config = build_mapping(inventory)
    assert "outdoor_condition_entity" not in config["climate"]
    assert "select.side_mode" not in repr(config)


def test_lg_operation_requires_matching_subunit_and_explicit_start(inventory):
    inventory["get_states"] = []
    inventory["config/entity_registry/list"] = []
    rows = inventory["config/entity_registry/list"]
    for eid, key, suffix in (
        ("sensor.washer_current_status", "current_state", "current_state"),
        ("binary_sensor.washer_remote_start", "remote_control_enabled", "remote_control_enabled"),
        ("select.washer_operation", "operation_mode", "washer_operation_mode"),
    ):
        rows.append(
            {
                "entity_id": eid,
                "platform": "lg_thinq",
                "device_id": "tower",
                "translation_key": key,
                "unique_id": "private_main_" + suffix,
            }
        )
        inventory["get_states"].append({"entity_id": eid})

    def proposed():
        return build_mapping(inventory, allow_controls=True)["appliances"][0]

    mode = inventory["get_states"][-1]
    mode["attributes"] = {"options": ["stop", "power_off"]}
    assert "operation_entity" not in proposed()
    mode["attributes"]["options"].append("start")
    assert proposed()["operation_entity"] == "select.washer_operation"
    assert "private_main" not in repr(proposed())
    rows[-1]["unique_id"] = "private_mini_washer_operation_mode"
    assert "operation_entity" not in proposed()
    rows[-1]["unique_id"] = "private_main_washer_operation_mode"
    rows[-1]["platform"] = "other"
    assert "operation_entity" not in proposed()
    rows[-1]["platform"] = "lg_thinq"
    rows[-1]["device_id"] = "elsewhere"
    assert "operation_entity" not in proposed()
    rows[-1]["device_id"] = "tower"
    rows.append({**rows[-1], "entity_id": "select.another"})
    inventory["get_states"].append({**mode, "entity_id": "select.another"})
    assert "operation_entity" not in proposed()


@pytest.mark.asyncio
async def test_discover_only_reads(inventory):
    requests = []

    async def handler(ws):
        assert ws.request.path == "/api/websocket"
        await ws.send(json.dumps({"type": "auth_required"}))
        assert json.loads(await ws.recv()) == {"type": "auth", "access_token": TOKEN}
        await ws.send(json.dumps({"type": "auth_ok"}))
        async for request in ws:
            obj = json.loads(request)
            requests.append(obj["type"])
            await ws.send(
                json.dumps(
                    {
                        "type": "result",
                        "id": obj["id"],
                        "success": True,
                        "result": inventory[obj["type"]],
                    }
                )
            )

    async with websockets.serve(handler, "127.0.0.1", 0) as server:
        port = server.sockets[0].getsockname()[1]
        actual = await setup.discover(f"http://127.0.0.1:{port}", TOKEN)
    assert actual == inventory
    assert set(requests) == inventory.keys()


@pytest.mark.asyncio
@pytest.mark.parametrize("url", ["http://home.local", "https://a@evil.test", "https://a\n#b"])
async def test_forbid_unsafe_urls(url):
    with pytest.raises(setup.SetupError):
        await setup.discover(url, TOKEN)


@pytest.fixture
def files(tmp_path: Path, monkeypatch, inventory):
    monkeypatch.delenv("VERCEL", raising=False)
    monkeypatch.setattr(setup, "ENV_FILE", tmp_path / ".env.live")
    (tmp_path / "config").mkdir()
    monkeypatch.setattr(setup, "MAPPING", tmp_path / "config/home.yaml")
    monkeypatch.setattr(setup, "discover", AsyncMock(return_value=copy.deepcopy(inventory)))
    return setup.ENV_FILE, setup.MAPPING


def test_approved_files_reload_and_verify(files, monkeypatch, capsys):
    env_file, mapping = files
    answers = iter(["", "y", "lock.front_door, cover.garage", "SAVE"])
    secrets = iter([TOKEN, PASSWORD, PASSWORD, "863714", "863714"])
    monkeypatch.setattr("builtins.input", lambda _: next(answers))
    monkeypatch.setattr(setup, "getpass", lambda _: next(secrets))
    assert setup.run(check=False, preview=False, token=True) == 0
    assert env_file.stat().st_mode & 0o777 == mapping.stat().st_mode & 0o777 == 0o600
    assert PASSWORD not in env_file.read_text()
    assert "863714" not in env_file.read_text()
    settings = Settings(_env_file=env_file, home_config_path=str(mapping))
    assert settings.dashboard_mode == "ha" and settings.ha_token == TOKEN
    assert verify_pin(settings, "863714")
    client = HomeAssistantClient(settings)
    assert client.snapshot().lights[0].id == "light.desk"
    assert yaml.safe_load(mapping.read_text())["devices"] == []
    assert setup.run(check=True, preview=False) == 0
    output = capsys.readouterr().out
    assert all(secret not in output for secret in [TOKEN, PASSWORD, PRIVATE, "863714"])


@pytest.mark.parametrize("preview", [True, False])
def test_decline_or_preview_writes_nothing(files, monkeypatch, preview):
    monkeypatch.setattr("builtins.input", lambda _: "")
    monkeypatch.setattr(setup, "getpass", lambda _: TOKEN)
    assert setup.run(check=False, preview=preview, token=True) == 0
    assert not any(path.exists() for path in files)


def test_no_clobber(files):
    env_file, mapping = files
    env_file.write_text("preserve")
    with pytest.raises(FileExistsError):
        setup._save("mapping", "replacement")
    assert env_file.read_text() == "preserve"
    assert not mapping.exists()
    with pytest.raises(setup.SetupError):
        setup.run(check=False, preview=False)


def test_browser_pkce_state_and_revocation(monkeypatch, capsys):
    challenge = ""
    calls = []
    client = httpx.Client

    def open_browser(url, **kwargs):
        nonlocal challenge
        params = parse_qs(urlsplit(url).query)
        assert params["code_challenge_method"] == ["S256"]
        challenge = params["code_challenge"][0]
        callback = params["redirect_uri"][0]
        assert callback.startswith("http://127.0.0.1:")
        with client(trust_env=False) as browser:
            req = {"state": "wrong", "code": "private_auth_code"}
            assert browser.get(callback, params=req).status_code == 400
            req["state"] = params["state"][0]
            assert (
                browser.get(callback, params=req, headers={"Host": "example.test"}).status_code
                == 400
            )
            reply = browser.get(callback, params=req)
            assert reply.status_code == 200 and reply.headers["cache-control"] == "no-store"
        return True

    def exchange(request):
        params = parse_qs(request.read().decode())
        calls.append(request.url.path)
        if request.url.path == "/auth/token":
            verifier = params["code_verifier"][0]
            assert (
                base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest())
                .decode()
                .rstrip("=")
                == challenge
            )
            return httpx.Response(200, json={"access_token": TOKEN, "refresh_token": "temporary"})
        assert params == {"token": ["temporary"]}
        return httpx.Response(200)

    monkeypatch.setattr(auth.webbrowser, "open", open_browser)
    monkeypatch.setattr(
        auth.httpx,
        "Client",
        lambda **kwargs: client(transport=httpx.MockTransport(exchange), **kwargs),
    )
    with pytest.raises(KeyboardInterrupt), auth.browser_login("http://127.0.0.1:8123") as token:
        assert token == TOKEN
        raise KeyboardInterrupt
    assert calls == ["/auth/token", "/auth/revoke"]
    assert "private_auth_code" not in str(capsys.readouterr())


def test_browser_setup_issues_long_lived_token_only_after_save(files, monkeypatch):
    env, _ = files
    provision = AsyncMock(return_value=TOKEN)
    monkeypatch.setattr(setup, "provision_token", provision)
    monkeypatch.setattr(setup, "browser_login", lambda _: nullcontext("short.lived.token"))
    answers = iter(["", "", "", "", "", "SAVE"])
    monkeypatch.setattr("builtins.input", lambda _: next(answers))
    monkeypatch.setattr(setup, "_new_secret", lambda **kwargs: "verified")
    setup.run(check=False, preview=False)
    provision.assert_not_called()
    setup.run(check=False, preview=False)
    provision.assert_awaited_once()
    assert TOKEN in env.read_text()
    assert "short.lived.token" not in env.read_text()


def test_mapping_refresh_keeps_manual_choices_and_backup(files, monkeypatch):
    env, mapping = files
    original = "# Private\nlights:\n- entity_id: light.desk\n  name: Edited\n  room_id: study\n"
    mapping.write_text(original)
    setup._install(env, f"HA_TOKEN={TOKEN}\nHA_URL=http://127.0.0.1:8123\n")
    answers = iter(["", "SAVE"])
    monkeypatch.setattr("builtins.input", lambda _: next(answers))
    assert setup.run(check=False, preview=False, refresh=True) == 0
    saved = yaml.safe_load(mapping.read_text())
    assert saved["lights"] == yaml.safe_load(original)["lights"]
    assert saved["security"]["cameras"]
    (backup,) = (mapping.parent.parent / "data").glob("home-*.yaml")
    assert backup.read_text() == original
    assert backup.stat().st_mode & 0o777 == 0o600
