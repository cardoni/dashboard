"""Native ThinQ selection, using synthetic data only."""

import copy
from unittest.mock import AsyncMock

import pytest

from backend.config import Settings
from backend.ha_client import HomeAssistantClient, mapped_ids

MODE = "select.washer_mode"
REMOTE = "binary_sensor.washer_remote"
STATE = "sensor.washer_state"


@pytest.fixture
def washer():
    client = HomeAssistantClient(Settings(_env_file=None, home_config_path="", ha_token="test"))
    client._connected = True
    client._home_config = {
        "appliances": [
            {
                "id": "washer",
                "appliance_type": "washer",
                "state_entity": STATE,
                "remote_start_entity": REMOTE,
                "operation_entity": MODE,
            }
        ]
    }
    client._mapped = mapped_ids(client._home_config)
    client._states = {
        STATE: {"state": "initial"},
        REMOTE: {"state": "on"},
        MODE: {"state": "unknown", "attributes": {"options": ["start", "stop", "power_off"]}},
    }
    client._send_ws_command = AsyncMock()
    return client


def reply(states):
    return {"success": True, "result": [{"entity_id": k, **v} for k, v in states.items()]}


async def test_native_start_checks_fresh_states_and_debounces(washer):
    assert washer.snapshot().appliances[0].supported_actions == ["start"]
    washer._send_ws_command.side_effect = [reply(washer.states), {"success": True}]
    assert (await washer.control_appliance("washer", "start")).ok
    assert not (await washer.control_appliance("washer", "start")).ok
    check, send = washer._send_ws_command.await_args_list
    assert check.args[0] == {"type": "get_states"}
    assert send.args[0] == {
        "type": "call_service",
        "domain": "select",
        "service": "select_option",
        "target": {"entity_id": MODE},
        "service_data": {"option": "start"},
    }


@pytest.mark.parametrize(
    ("key", "value"),
    [
        (REMOTE, "off"),
        (REMOTE, "unavailable"),
        (STATE, "pause"),
        (STATE, "power_off"),
        (STATE, "running"),
        (STATE, "end"),
        (STATE, "reserved"),
        (MODE, "unavailable"),
    ],
)
async def test_lg_fails_closed_when_interlock_changes(washer, key, value):
    fresh = copy.deepcopy(washer.states)
    fresh[key]["state"] = value
    washer._send_ws_command.return_value = reply(fresh)
    assert not (await washer.control_appliance("washer", "start")).ok
    washer._send_ws_command.assert_awaited_once()
    assert washer._send_ws_command.await_args.args[0]["type"] == "get_states"
    washer._start_after.clear()
    washer._states = fresh
    assert not (await washer.control_appliance("washer", "start")).ok
    washer._send_ws_command.assert_awaited_once()


async def test_no_inferred_stop_pause_power_or_resume(washer):
    washer.states[MODE]["attributes"]["options"] = ["stop", "power_off"]
    for action in ("pause", "start", "stop", "resume", "reset"):
        assert not (await washer.control_appliance("washer", action)).ok
    washer._send_ws_command.assert_not_awaited()
