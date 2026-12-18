import pytest
import yaml

from backend import connections, setup_home
from backend.tests.test_setup_home import inventory as inventory_fixture

inventory = inventory_fixture


def test_no_write_capabilities_or_secrets_in_browser_import(tmp_path, monkeypatch, inventory):
    original = b"home: {name: Review}\nlights: []\n"
    inventory["get_states"].append({"entity_id": "weather.test", "state": "sunny"})
    path = tmp_path / "config/home.yaml"
    path.parent.mkdir()
    path.write_bytes(original)
    monkeypatch.setattr(setup_home, "MAPPING", path)
    plan = connections.additions(original, inventory)
    assert len(plan.names) == 4
    mapping = yaml.safe_load(plan.proposed)
    assert mapping["lights"] == []
    assert mapping["climate"] == {"outdoor_condition_entity": "weather.test"}
    assert len(mapping["security"]["cameras"]) == 1
    assert len(mapping["appliances"]) == 2
    for secret in ("camera-credential", "button.", "media_player.", "lock.", "scene.", "switch."):
        assert secret not in plan.proposed
    with pytest.raises(connections.SetupError):
        plan.save("outdated")
    assert path.read_bytes() == original
    plan.save(plan.revision)
    assert path.read_text() == plan.proposed
    assert path.stat().st_mode & 0o777 == 0o600
    (backup,) = list((tmp_path / "data").glob("*.yaml"))
    assert backup.read_bytes() == original
    assert not connections.additions(path.read_bytes(), inventory).names
    with pytest.raises(connections.SetupError):
        plan.save(plan.revision)
