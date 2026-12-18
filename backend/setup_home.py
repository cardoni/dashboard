"""Interactive, local-only setup for the Home Assistant adapter."""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import re
import secrets
import sys
import warnings
from contextlib import nullcontext
from difflib import unified_diff
from getpass import GetPassWarning, getpass
from pathlib import Path
from tempfile import NamedTemporaryFile

import yaml
from dotenv import dotenv_values

from backend.discovery import Record, build_mapping, with_additions
from backend.ha_authorize import SetupError, browser_login, check_origin, provision_token
from backend.ha_client import ha_websocket, mapped_ids
from backend.security import hash_secret

ROOT = Path(__file__).resolve().parents[1]
ENV_FILE = ROOT / ".env.live"
MAPPING = ROOT / "config/home.yaml"
_READS = (
    "get_config",
    "get_states",
    "config/entity_registry/list",
    "config/device_registry/list",
    "config/area_registry/list",
    "config/floor_registry/list",
)


def _check_token(token: str) -> None:
    if not re.fullmatch(r"[A-Za-z0-9._~-]{1,4096}", token):
        raise SetupError("Enter a Home Assistant long-lived access token.")


async def discover(url: str, token: str) -> Record:
    check_origin(url)
    _check_token(token)
    inventory = {}
    async with asyncio.timeout(40), ha_websocket(url, token) as ws:
        for i, command in enumerate(_READS, 1):
            await ws.send(json.dumps({"type": command, "id": i}))
            msg = json.loads(await ws.recv())
            if msg.get("type") != "result" or msg.get("id") != i:
                raise SetupError("Unexpected response from Home Assistant.")
            if not msg.get("success"):
                if command in {"get_config", "get_states"}:
                    raise SetupError(
                        f"Home Assistant denied {command}. Check the account permissions."
                    )
                print(f"Could not read {command}. Check missing room and device links manually.")
                inventory[command] = []
            else:
                inventory[command] = msg["result"]
    return inventory


def _secret(prompt: str) -> str:
    with warnings.catch_warnings():
        warnings.simplefilter("error", GetPassWarning)
        try:
            return getpass(prompt)
        except GetPassWarning:
            raise SetupError("Run this command in a private interactive terminal.") from None


def _new_secret(*, pin: bool) -> str:
    while True:
        if pin:
            value = _secret("New dashboard PIN (6–12 digits, blank disables protected actions): ")
            if not value:
                return ""
            if not re.fullmatch(r"[0-9]{6,12}", value):
                print("Use 6–12 digits.")
                continue
        else:
            value = _secret("New dashboard password (15–256 characters): ")
            if not (15 <= len(value) <= 256 and value.strip()):
                print("Use a unique password of 15–256 characters.")
                continue
        if _secret("Repeat to confirm: ") == value:
            return hash_secret(value)
        print("Entries differ. Try again.")


def _report(mapping: Record, inventory: Record) -> bool:
    ids = mapped_ids(mapping)
    if not ids:
        raise SetupError("No supported entities found. Check the Home Assistant integrations.")
    states = {item["entity_id"]: item["state"] for item in inventory["get_states"]}
    missing = ids - states.keys()
    unavailable = {eid for eid in ids if states.get(eid) == "unavailable"}
    print(f"{len(ids)} mapped · {len(missing)} missing · {len(unavailable)} unavailable")
    for group, label in ((missing, "Missing"), (unavailable, "Unavailable")):
        for eid in sorted(group):
            print(f"  {label}  {ascii(eid)}")
    return not (missing or unavailable)


def _install(path: Path, content: str) -> None:
    """Publish only a complete 0600 file, without replacing any existing path."""
    with NamedTemporaryFile(mode="w", dir=path.parent, suffix=".tmp", encoding="utf-8") as handle:
        handle.write(content)
        handle.flush()
        os.fsync(handle.fileno())
        os.link(handle.name, path)


def _save(mapping_text: str, env_text: str) -> None:
    _install(MAPPING, mapping_text)
    try:
        _install(ENV_FILE, env_text)
    except BaseException:
        MAPPING.unlink()
        raise


def _review(inventory: Record, preview: bool, existing: Record | None = None) -> str | None:
    controls = (
        input("Review Ring lights, locks, covers, outlets, alarm and LG controls? [y/N] ").strip().lower()
    )
    while True:
        mapping = build_mapping(inventory, allow_controls=controls in {"y", "yes"})
        if existing is not None:
            mapping = with_additions(existing, mapping)
            if mapping == existing:
                print("No additions. Existing mapping preserved.")
                return None
        proposal = yaml.safe_dump(mapping, sort_keys=False, allow_unicode=True)
        if existing is None:
            print("\nProposed dashboard access\n")
            print(proposal)
        else:
            old = yaml.safe_dump(existing, sort_keys=False, allow_unicode=True)
            print(
                "".join(
                    unified_diff(
                        old.splitlines(True), proposal.splitlines(True), "Current", "Proposed"
                    )
                )
            )
            print(
                "SAVE backs up and replaces config/home.yaml. YAML comments remain in the backup."
            )
        _report(mapping, inventory)
        if preview:
            print("Preview only. No files written.")
            return None
        print("Review every ID, especially lights, scenes and physical controls.")
        choice = input(
            "Type SAVE to accept, IDs separated by commas to exclude, or Enter to cancel: "
        ).strip()
        if not choice:
            print("Canceled. No files written.")
            return None
        if choice == "SAVE":
            return proposal
        exclude = {entry.strip() for entry in choice.split(",")}
        if not exclude <= mapped_ids(mapping) - mapped_ids(existing):
            print("Only enter newly proposed IDs.")
            continue
        inventory["get_states"] = [
            entry for entry in inventory["get_states"] if entry["entity_id"] not in exclude
        ]


def _refresh(inventory: Record, original: bytes, mapping: Record) -> None:
    src = _review(inventory, preview=False, existing=mapping)
    if not src:
        return
    backup = save_refresh(original, src)
    print(f"Saved config/home.yaml. Backup at data/{backup.name}. Restart the dashboard.")


def save_refresh(original: bytes, src: str) -> Path:
    """Publish a reviewed addition only if the original has not changed."""
    backup_dir = MAPPING.parent.parent / "data"
    backup_dir.mkdir(mode=0o700, exist_ok=True)
    if backup_dir.is_symlink():
        raise SetupError("Choose a private local data directory for backups.")
    backup = backup_dir / f"home-{secrets.token_hex(6)}.yaml"
    _install(backup, original.decode())
    with NamedTemporaryFile(
        mode="w", dir=MAPPING.parent, suffix=".tmp", delete=False, encoding="utf-8"
    ) as out:
        tmp = Path(out.name)
        try:
            out.write(src)
            out.flush()
            os.fsync(out.fileno())
            if MAPPING.read_bytes() != original:
                raise SetupError(
                    "The mapping changed during setup. Review it and run --refresh again."
                )
            os.replace(tmp, MAPPING)
        finally:
            tmp.unlink(missing_ok=True)
    return backup


def run(*, check: bool, preview: bool, refresh: bool = False, token: bool = False) -> int:
    if os.environ.get("VERCEL"):
        raise SetupError("Run setup on the private dashboard host.")
    if check or refresh:
        if ENV_FILE.is_symlink() or ENV_FILE.stat().st_mode & 0o077:
            raise SetupError(
                "Use a regular .env.live file with owner-only permissions (chmod 600)."
            )
        if MAPPING.parent.is_symlink() or MAPPING.is_symlink():
            raise SetupError("Use a local file for config/home.yaml.")
        env = dotenv_values(ENV_FILE, interpolate=False)
        inventory = asyncio.run(discover(env.get("HA_URL") or "", env.get("HA_TOKEN") or ""))
        original = MAPPING.read_bytes()
        mapping = yaml.safe_load(original)
        if refresh:
            _refresh(inventory, original, mapping)
            return 0
        return 0 if _report(mapping, inventory) else 1

    if not preview:
        if MAPPING.parent.is_symlink() or any(os.path.lexists(p) for p in (MAPPING, ENV_FILE)):
            raise SetupError(
                "Existing configuration preserved. Use --refresh to add devices or --check to verify."
            )
    print(
        "Connect Home Assistant · read-only discovery\nUse a private terminal. Device names will appear here."
    )
    url = input("Trusted Home Assistant URL [http://127.0.0.1:8123]: ").strip().rstrip("/")
    url = url or "http://127.0.0.1:8123"
    check_origin(url)
    if not token and not preview:
        print(
            "After SAVE, setup will create a one-year Home Assistant access token for this dashboard."
        )
    login = (
        nullcontext(_secret("Home Assistant long-lived access token: ").strip())
        if token
        else browser_login(url)
    )
    with login as access:
        inventory = asyncio.run(discover(url, access))
        proposal = _review(inventory, preview)
        if proposal is None:
            return 0
        password_hash = _new_secret(pin=False)
        pin_hash = _new_secret(pin=True)
        name = f"Home dashboard {secrets.token_hex(3)}"
        try:
            credential = access if token else asyncio.run(provision_token(url, access, name))
            _check_token(credential)
            _save(
                proposal,
                "DASHBOARD_MODE=ha\n"
                "DASHBOARD_HOST=127.0.0.1\n"
                "HOME_CONFIG_PATH=config/home.yaml\n"
                f"HA_URL='{url}'\n"
                f"HA_TOKEN='{credential}'\n"
                f"DASHBOARD_PASSWORD_HASH='{password_hash}'\n"
                f"SECURITY_PIN_HASH='{pin_hash}'\n",
            )
        except BaseException:
            if not token:
                print(f"If present, revoke “{name}” in Home Assistant → Profile → Security.")
            raise
        if not token:
            print(f"Created “{name}” in Home Assistant → Profile → Security. Rotate within a year.")
    print(
        "Saved .env.live and config/home.yaml. Run make build and make run, or restart the service."
    )
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument(
        "--preview", action="store_true", help="Review mapping without writing any files"
    )
    mode.add_argument(
        "--check", action="store_true", help="Verify saved setup against Home Assistant"
    )
    mode.add_argument(
        "--refresh", action="store_true", help="Review additions and back up the saved mapping"
    )
    parser.add_argument(
        "--token", action="store_true", help="Enter an existing token instead of browser sign-in"
    )
    args = parser.parse_args()
    try:
        return run(check=args.check, preview=args.preview, refresh=args.refresh, token=args.token)
    except (EOFError, KeyboardInterrupt):
        print("\nCanceled.", file=sys.stderr)
        return 130
    except SetupError as exc:
        print(exc, file=sys.stderr)
    except FileNotFoundError:
        print("Missing setup file. Check .env.live and config/home.yaml.", file=sys.stderr)
    except FileExistsError:
        print("File already exists. Existing setup preserved.", file=sys.stderr)
    except Exception as exc:
        # The underlying error may contain HA response data or sensitive URLs.
        print(
            f"Setup failed ({type(exc).__name__}). Check the URL, TLS certificate, token and files.",
            file=sys.stderr,
        )
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
