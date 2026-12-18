"""Offer only new read-only LG, Ring and weather mappings for PIN-confirmed import."""

from __future__ import annotations

import hashlib
from dataclasses import dataclass
from pathlib import Path

import yaml

from backend.config import Settings
from backend.discovery import Record, build_mapping, with_additions
from backend.setup_home import MAPPING, SetupError, discover, save_refresh


@dataclass
class Review:
    names: list[str]
    original: bytes
    proposed: str

    @property
    def revision(self) -> str:
        return hashlib.sha256(self.original + b"\0" + self.proposed.encode()).hexdigest()

    def save(self, revision: str) -> None:
        if not self.names or self.revision != revision:
            raise SetupError("The devices changed. Check again before saving.")
        save_refresh(self.original, self.proposed)


def additions(original: bytes, inventory: Record) -> Review:
    current = yaml.safe_load(original)
    if not isinstance(current, dict) or not current.get("home"):
        raise SetupError("Check the home mapping on the Mac.")
    proposal = build_mapping(inventory, allow_controls=False)
    platform = {
        row["entity_id"]: row.get("platform") for row in inventory["config/entity_registry/list"]
    }
    known_cameras = {c["entity_id"] for c in (current.get("security") or {}).get("cameras", [])}
    known_machines = current.get("appliances") or []
    cameras = [
        c
        for c in proposal["security"]["cameras"]
        if platform.get(c["entity_id"]) == "ring" and c["entity_id"] not in known_cameras
    ]
    appliances = [
        a
        for a in proposal["appliances"]
        if platform.get(a["state_entity"]) == "lg_thinq"
        and not any(
            a["id"] == old["id"] or a["state_entity"] == old.get("state_entity")
            for old in known_machines
        )
    ]
    names = ["Ring · " + c["name"] for c in cameras] + ["LG · " + a["name"] for a in appliances]
    rooms = {item["room_id"] for item in cameras + appliances}
    # Never modify an existing area, role, sensor or command from the browser.
    known_rooms = {r["id"] for r in current.get("rooms") or []}
    new_rooms = [
        {key: r[key] for key in ("id", "name", "floor") if key in r}
        for r in proposal["rooms"]
        if r["id"] in rooms - known_rooms
    ]
    extra: Record = {"rooms": new_rooms, "security": {"cameras": cameras}, "appliances": appliances}
    weather = proposal["climate"].get("outdoor_condition_entity")
    if weather and not (current.get("climate") or {}).get("outdoor_condition_entity"):
        names.append("Outdoor weather")
        extra["climate"] = {"outdoor_condition_entity": weather}
    merged = with_additions(current, extra)
    return Review(names, original, yaml.safe_dump(merged, sort_keys=False, allow_unicode=True))


async def review(settings: Settings) -> Review:
    if (
        Path(settings.home_config_path).absolute() != MAPPING
        or MAPPING.is_symlink()
        or MAPPING.parent.is_symlink()
        or MAPPING.stat().st_mode & 0o077
    ):
        raise SetupError("Use make refresh-home on the Mac for a custom configuration.")
    original = MAPPING.read_bytes()
    inventory = await discover(settings.ha_url.rstrip("/"), settings.ha_token)
    return additions(original, inventory)
