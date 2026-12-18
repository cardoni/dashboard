"""Build a reviewable local mapping from Home Assistant state and registry data.

Only selected metadata is copied. A state may contain camera access tokens,
coordinates or private recordings, so never serialize raw attributes or values.
"""

from __future__ import annotations

import re
from collections import defaultdict
from collections.abc import Iterable
from copy import deepcopy
from typing import Any

from backend.ha_client import MEDIA_GROUPING

Record = dict[str, Any]

_ENTITY = re.compile(r"[a-z][a-z0-9_]*\.[a-z0-9_]+")
_STATUS = re.compile(r"_(?:current_status|current_state|run_state|operation_state)$")
_APPLIANCE = re.compile(r"(?:^|_)(dishwasher|washer|dryer|washcombo)(?:_|$)")
_SENSORS = {
    "door": "contact",
    "garage_door": "contact",
    "window": "contact",
    "opening": "contact",
    "motion": "motion",
    "smoke": "smoke",
    "moisture": "flood",
    "tamper": "tamper",
}
_SPEAKERS = {
    "sonos": "sonos",
    "apple_tv": "airplay",
    "cast": "chromecast",
    "music_assistant": "music_assistant",
}


def _label(value: Any, fallback: str) -> str:
    """Reject terminal control sequences and keep labels to one line."""
    if isinstance(value, str) and value.isprintable() and value.strip():
        return value.strip()[:100]
    return fallback


def _only(items: Iterable[str]) -> str | None:
    options = list(items)
    return options[0] if len(options) == 1 else None


def _lg_operation(
    appliance: Record, peers: list[str], registry: Record, states: Record
) -> str | None:
    """Resolve one matching LG unit. Never infer cycle control from a switch."""
    kind = appliance["appliance_type"]
    state = appliance["state_entity"]
    remote = appliance.get("remote_start_entity")
    if kind not in ("washer", "dryer") or not remote:
        return None

    def role(eid: str) -> str:
        row = registry[eid]
        if row.get("platform") != "lg_thinq":
            return ""
        return (row.get("translation_key") or "").removesuffix("_for_location")

    def single(domain: str, key: str) -> str | None:
        return _only(eid for eid in peers if eid.startswith(domain + ".") and role(eid) == key)

    if (
        single("sensor", "current_state") != state
        or single("binary_sensor", "remote_control_enabled") != remote
    ):
        return None
    selector = single("select", "operation_mode")
    if not selector:
        return None
    # LG assigns the same coordinator + sub-unit prefix to all three IDs.
    # Compare the prefix in memory only. Never persist the device's serial.
    uid = registry[state].get("unique_id") or ""
    if uid.endswith("_current_state"):
        unit = uid.removesuffix("_current_state")
        if (
            not unit
            or registry[remote].get("unique_id") != f"{unit}_remote_control_enabled"
            or registry[selector].get("unique_id") != f"{unit}_{kind}_operation_mode"
        ):
            return None
    options = (states[selector].get("attributes") or {}).get("options")
    return selector if isinstance(options, list) and "start" in options else None


def _appliance(
    state: str, siblings: list[str], allow_controls: bool, registry: Record, device: Record
) -> Record | None:
    """Match exact stems to keep washer and dryer separate on a shared tower."""
    platform = registry.get(state, {}).get("platform")

    def role(eid: str) -> str:
        return (registry.get(eid, {}).get("translation_key") or "").removesuffix("_for_location")

    native = platform == "lg_thinq"
    stem = _STATUS.sub("", state.split(".")[1])
    if not (_STATUS.search(state) or (native and role(state) == "current_state")):
        return None
    # LG includes its device type in the model, even for renamed appliances.
    model = str(device.get("model") or "").lower().rstrip(")").replace("dish_washer", "dishwasher")
    match = (native and _APPLIANCE.search(model)) or _APPLIANCE.search(stem)
    if not match:
        return None
    kind = match[1].replace("washcombo", "washer")
    result: Record = {"id": stem, "appliance_type": kind, "state_entity": state}
    fields = {
        "remaining_time_entity": ["sensor.remaining_time", "sensor.finish_time"],
        "total_time_entity": ["sensor.total_time"],
        "cycle_entity": ["sensor.current_course", "sensor.current_cycle"],
        "progress_entity": ["sensor.progress"],
        "power_entity": ["sensor.power"],
        "door_entity": ["binary_sensor.door", "binary_sensor.door_open"],
        "remote_start_entity": ["binary_sensor.remote_start"],
    }
    if allow_controls and native:
        fields.update(
            start_entity=["button.start"],
            pause_entity=["button.pause"],
            resume_entity=["button.resume"],
        )
    for key, patterns in fields.items():
        for pattern in patterns:
            domain, suffix = pattern.split(".")
            candidate = f"{domain}.{stem}_{suffix}"
            if candidate in siblings and registry[candidate].get("platform") == platform:
                result[key] = candidate
                break
    if native and _only(p for p in siblings if role(p) == "current_state") == state:
        for key, domain, target in (
            ("remaining_time_entity", "sensor.", "remain"),
            ("total_time_entity", "sensor.", "total"),
            ("remote_start_entity", "binary_sensor.", "remote_control_enabled"),
        ):
            candidate = _only(
                p
                for p in siblings
                if p.startswith(domain)
                and role(p) == target
                and registry[p].get("platform") == platform
            )
            if candidate:
                result[key] = candidate
    if not result.get("remote_start_entity"):
        result.pop("start_entity", None)
        result.pop("resume_entity", None)
        result.pop("pause_entity", None)
    return result


def build_mapping(inventory: Record, *, allow_controls: bool = False) -> Record:
    """Propose enabled entities. The terminal setup must review before saving."""
    config = inventory["get_config"]
    areas = {row["area_id"]: row for row in inventory["config/area_registry/list"]}
    floors = {row["floor_id"]: row for row in inventory["config/floor_registry/list"]}
    devices = {row["id"]: row for row in inventory["config/device_registry/list"]}
    registry = {row["entity_id"]: row for row in inventory["config/entity_registry/list"]}
    states = {}
    by_device: dict[str, list[str]] = defaultdict(list)
    for entry in inventory["get_states"]:
        eid = entry["entity_id"]
        row = registry.get(eid, {})
        if not _ENTITY.fullmatch(eid) or row.get("disabled_by") or row.get("hidden_by"):
            continue
        states[eid] = entry
        if row.get("device_id"):
            by_device[row["device_id"]].append(eid)

    def attributes(eid: str) -> Record:
        return states[eid].get("attributes") or {}

    def device_class(eid: str) -> str:
        return (
            attributes(eid).get("device_class")
            or registry.get(eid, {}).get("original_device_class")
            or ""
        )

    rooms: dict[str, Record] = {}
    sensors: dict[str, dict[str, list[str]]] = defaultdict(lambda: defaultdict(list))
    security: Record = {"sensors": [], "cameras": []}
    climate: Record = {"thermostats": [], "room_sensors": []}
    if weather := _only(eid for eid in states if eid.startswith("weather.")):
        climate["outdoor_condition_entity"] = weather
    unit = (config.get("unit_system") or {}).get("temperature")
    if unit in ("°C", "°F"):
        climate["temperature_unit"] = unit[-1]
    network: Record = {}
    result: Record = {
        "home": {"name": _label(config.get("location_name"), "Home")},
        "security": security,
        "climate": climate,
        "lights": [],
        "scenes": [],
        "media_players": [],
        "appliances": [],
        "devices": [],
        "network": network,
    }
    alarms = []
    speed_tests: dict[str, list[str]] = defaultdict(list)
    for eid in sorted(states):
        domain, slug = eid.split(".")
        row = registry.get(eid, {})
        platform = row.get("platform", "")
        device = devices.get(row.get("device_id"), {})
        area = areas.get(row.get("area_id") or device.get("area_id"), {})
        rid = area.get("area_id", "")
        if not re.fullmatch(r"[a-z0-9_]+", rid):
            rid = "unassigned"
        floor = floors.get(area.get("floor_id"), {})
        name = _label(attributes(eid).get("friendly_name"), slug.replace("_", " ").title())
        item = {"entity_id": eid, "name": name, "room_id": rid}
        peers = by_device.get(row.get("device_id"), [])
        battery = _only(
            p for p in peers if p.startswith("sensor.") and device_class(p) == "battery"
        )
        power = _only(
            p
            for p in peers
            if p.startswith("sensor.")
            and device_class(p) == "power"
            and attributes(p).get("unit_of_measurement") == "W"
        )
        dc = device_class(eid)
        if domain == "light":
            # A Hue room and a zone may both include the same individual bulb.
            # Keep aggregate entities out of fixture counts and room commands.
            model = str(device.get("model") or "").strip().casefold()
            if platform == "hue" and model == "zone":
                result.setdefault("light_zones", []).append({"entity_id": eid, "name": name})
                continue
            if (
                platform == "group"
                or (platform == "ring" and not allow_controls)
                or "entity_id" in attributes(eid)
                or (platform == "hue" and model == "room")
            ):
                continue
            if power:
                item["power_entity"] = power
            result["lights"].append(item)
        elif domain == "scene" and platform == "hue":
            if rid == "unassigned":
                result["scenes"].append({"entity_id": eid, "name": name})
                continue
            result["scenes"].append(item)
        elif (
            domain == "camera"
            and not slug.endswith("_last_recording")
            and row.get("translation_key") != "last_recording"
        ):
            if platform == "ring":
                item["provider"] = "ring"
                if row.get("translation_key") == "live_view":
                    item["live_view"] = True
                activity = _only(
                    p
                    for p in peers
                    if p.startswith("sensor.")
                    and registry[p].get("platform") == "ring"
                    and registry[p].get("translation_key") == "last_activity"
                    and device_class(p) == "timestamp"
                )
                if activity:
                    item["activity_entity"] = activity
            for prefix in ("event.", "binary_sensor."):
                motion = _only(
                    p for p in peers if p.startswith(prefix) and device_class(p) == "motion"
                )
                if motion:
                    item["motion_entity"] = motion
                    break
            if battery:
                item["battery_entity"] = battery
            security["cameras"].append(item)
        elif domain == "binary_sensor" and dc in _SENSORS:
            if battery:
                item["battery_entity"] = battery
            security["sensors"].append({**item, "sensor_type": _SENSORS[dc]})
        elif domain == "alarm_control_panel" and allow_controls:
            alarms.append(eid)
            continue
        elif domain == "climate":
            climate["thermostats"].append(item)
        elif domain == "media_player":
            features = attributes(eid).get("supported_features", 0)
            item["ecosystem"] = _SPEAKERS.get(platform, "generic")
            # Capabilities may vanish in standby. Never persist a temporary
            # absence as an explicit instruction to disable grouping.
            if isinstance(features, int) and features & MEDIA_GROUPING:
                item["supports_grouping"] = True
            if item["ecosystem"] == "generic" and re.fullmatch(
                r"[a-z][a-z0-9_]{0,63}", platform or ""
            ):
                item["grouping_platform"] = platform
            result["media_players"].append(item)
        elif domain == "sensor" and (
            appliance := _appliance(eid, peers, allow_controls, registry, device)
        ):
            if allow_controls and platform == "lg_thinq":
                if operation := _lg_operation(appliance, peers, registry, states):
                    appliance["operation_entity"] = operation
            if any(current["id"] == appliance["id"] for current in result["appliances"]):
                appliance["id"] = slug
            result["appliances"].append(
                {
                    **appliance,
                    "name": _label(
                        device.get("name_by_user") or device.get("name"),
                        appliance["id"].replace("_", " ").title(),
                    ),
                    "room_id": rid,
                }
            )
        elif domain == "sensor" and platform == "speedtestdotnet":
            for suffix, key in (
                ("download", "download_mbps"),
                ("upload", "upload_mbps"),
                ("ping", "ping_ms"),
            ):
                if slug.endswith("_" + suffix) or row.get("translation_key") == suffix:
                    speed_tests[key + "_entity"].append(eid)
            continue
        elif (
            domain == "sensor"
            and dc in {"temperature", "humidity"}
            and area
            and not row.get("entity_category")
        ):
            sensors[rid][dc].append(eid)
        elif domain == "binary_sensor" and dc == "occupancy" and area:
            sensors[rid][dc].append(eid)
        elif allow_controls and (
            domain in {"lock", "cover"}
            or (domain == "switch" and dc == "outlet" and not row.get("entity_category"))
        ):
            if battery:
                item["battery_entity"] = battery
            if power:
                item["power_entity"] = power
            result["devices"].append(
                {
                    **item,
                    "category": "plug" if domain == "switch" else domain,
                    "requires_confirm": domain in {"lock", "cover"},
                }
            )
        else:
            continue
        rooms[rid] = {
            "id": rid,
            "name": _label(area.get("name"), "Unassigned"),
            "floor": _label(floor.get("name"), "Home"),
        }
    if alarm := _only(alarms):
        security["alarm_entity_id"] = alarm
    for key, choices in speed_tests.items():
        if chosen := _only(choices):
            network[key] = chosen
    for rid, group in sensors.items():
        if occ := _only(group["occupancy"]):
            rooms[rid]["occupancy_entity"] = occ
        if temperature := _only(group["temperature"]):
            sensor = {
                "id": f"sensor_{rid}",
                "room_id": rid,
                "room_name": rooms[rid]["name"],
                "temperature_entity": temperature,
            }
            if humidity := _only(group["humidity"]):
                sensor["humidity_entity"] = humidity
            climate["room_sensors"].append(sensor)
    result["rooms"] = sorted(rooms.values(), key=lambda room: room["name"])
    return result


def with_additions(existing: Record, proposal: Record) -> Record:
    """Merge new entities without dropping offline equipment or rewriting manual choices."""
    merged = deepcopy(existing)

    def add(old: Record, new: Record) -> None:
        for key, value in new.items():
            if key not in old:
                old[key] = value
            elif isinstance(value, dict) and isinstance(old[key], dict):
                add(old[key], value)
            elif isinstance(value, list) and isinstance(old[key], list):
                for entry in value:
                    identity = "entity_id" if "entity_id" in entry else "id"
                    current = next(
                        (x for x in old[key] if x.get(identity) == entry[identity]), None
                    )
                    # A customized appliance ID still represents the same HA sensor.
                    if current is None and entry.get("state_entity"):
                        current = next(
                            (x for x in old[key] if x.get("state_entity") == entry["state_entity"]),
                            None,
                        )
                    if current is None:
                        old[key].append(entry)
                    elif current.get("state_entity") == entry.get("state_entity"):
                        add(current, entry)

    add(merged, proposal)
    return merged
