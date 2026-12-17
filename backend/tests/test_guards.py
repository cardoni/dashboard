"""Security unit tests: PIN verification, guardrails, WS origin checks, IP masking, and secret hygiene."""

from __future__ import annotations

import hashlib
from pathlib import Path
from typing import Any

import yaml

from backend.config import Settings
from backend.security import (
    hash_pin,
    is_allowed_ws_origin,
    mask_ip,
    verify_pin,
    verify_sensitive_action,
)

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent


def _make_settings(**overrides: object) -> Settings:
    return Settings(_env_file=None, **overrides)  # type: ignore[arg-type]


def _walk_yaml_items(node: Any) -> list[tuple[str, Any]]:
    items: list[tuple[str, Any]] = []
    if isinstance(node, dict):
        for k, v in node.items():
            items.append((str(k).lower(), v))
            items.extend(_walk_yaml_items(v))
    elif isinstance(node, list):
        for elem in node:
            items.extend(_walk_yaml_items(elem))
    return items


class TestPinVerification:
    def test_hash_pin_returns_lowercase_sha256(self) -> None:
        digest = hash_pin("1234")
        expected = hashlib.sha256(b"1234").hexdigest()
        assert len(digest) == 64
        assert digest == digest.lower()
        assert digest == expected

    def test_verify_pin_with_configured_sha256_in_ha_mode(self) -> None:
        settings = _make_settings(
            dashboard_mode="ha",
            security_pin_sha256=hash_pin("8420"),
            demo_pin="1234",
        )
        assert verify_pin(settings, "8420") is True
        assert verify_pin(settings, " 8420 ") is True
        assert verify_pin(settings, "1234") is False
        assert verify_pin(settings, "0000") is False
        assert verify_pin(settings, "") is False
        assert verify_pin(settings, None) is False

    def test_verify_pin_sha256_case_insensitive_config(self) -> None:
        settings = _make_settings(
            dashboard_mode="ha",
            security_pin_sha256=hash_pin("9876").upper(),
        )
        assert verify_pin(settings, "9876") is True

    def test_demo_pin_fallback_only_in_demo_mode(self) -> None:
        demo_settings = _make_settings(
            dashboard_mode="demo",
            security_pin_sha256="",
            demo_pin="1234",
        )
        assert verify_pin(demo_settings, "1234") is True
        assert verify_pin(demo_settings, "9999") is False

        ha_settings = _make_settings(
            dashboard_mode="ha",
            security_pin_sha256="",
            demo_pin="1234",
        )
        # Must fail closed in HA mode even if candidate matches demo_pin
        assert verify_pin(ha_settings, "1234") is False

    def test_configured_sha256_overrides_demo_pin_even_in_demo_mode(self) -> None:
        settings = _make_settings(
            dashboard_mode="demo",
            security_pin_sha256=hash_pin("5555"),
            demo_pin="1234",
        )
        assert verify_pin(settings, "5555") is True
        assert verify_pin(settings, "1234") is False


class TestSensitiveActionGuardrails:
    def test_rejects_unconfirmed_action(self) -> None:
        settings = _make_settings(dashboard_mode="demo", demo_pin="1234")
        ok, reason = verify_sensitive_action(
            settings,
            action_name="disarm Ring Alarm",
            confirmed=False,
            pin="1234",
        )
        assert ok is False
        assert "confirmation" in reason.lower()

    def test_rejects_missing_or_wrong_pin(self) -> None:
        settings = _make_settings(dashboard_mode="demo", demo_pin="1234")
        for bad_pin in (None, "", "   ", "0000"):
            ok, reason = verify_sensitive_action(
                settings,
                action_name="unlock Front Door Smart Lock",
                confirmed=True,
                pin=bad_pin,
            )
            assert ok is False
            assert "pin" in reason.lower()

    def test_rejects_ha_mode_without_configured_hash(self) -> None:
        settings = _make_settings(
            dashboard_mode="ha",
            security_pin_sha256="",
            demo_pin="1234",
        )
        ok, reason = verify_sensitive_action(
            settings,
            action_name="open Garage Door",
            confirmed=True,
            pin="1234",
        )
        assert ok is False
        assert "SECURITY_PIN_SHA256" in reason

    def test_accepts_confirmed_with_valid_pin(self) -> None:
        settings = _make_settings(
            dashboard_mode="ha",
            security_pin_sha256=hash_pin("4321"),
        )
        ok, reason = verify_sensitive_action(
            settings,
            action_name="disarm Ring Alarm",
            confirmed=True,
            pin="4321",
        )
        assert ok is True
        assert "Authorized" in reason


class TestWebSocketOriginValidation:
    def test_allows_configured_localhost_origins(self) -> None:
        allowed = _make_settings().allowed_origins_list()
        assert is_allowed_ws_origin("http://127.0.0.1:8420", allowed) is True
        assert is_allowed_ws_origin("http://localhost:8420", allowed) is True
        assert is_allowed_ws_origin("http://localhost:5173/", allowed) is True
        assert is_allowed_ws_origin("HTTP://LOCALHOST:8420", allowed) is True

    def test_allows_absent_origin_for_non_browser_clients(self) -> None:
        allowed = _make_settings().allowed_origins_list()
        assert is_allowed_ws_origin(None, allowed) is True
        assert is_allowed_ws_origin("", allowed) is True

    def test_blocks_evil_cross_origin(self) -> None:
        allowed = _make_settings().allowed_origins_list()
        assert is_allowed_ws_origin("https://evil.example.com", allowed) is False
        assert is_allowed_ws_origin("http://localhost.evil.example.com:8420", allowed) is False
        assert is_allowed_ws_origin("http://10.0.0.50:8420", allowed) is False

    def test_empty_allowlist_permits_only_localhost(self) -> None:
        assert is_allowed_ws_origin("http://localhost:9999", []) is True
        assert is_allowed_ws_origin("http://127.0.0.1:9999", []) is True
        assert is_allowed_ws_origin("https://evil.example.com", []) is False


class TestIpMasking:
    def test_masks_ipv4_leading_octets(self) -> None:
        assert mask_ip("203.0.113.42") == "•••.•••.113.42"
        assert mask_ip(" 198.51.100.18 ") == "•••.•••.100.18"

    def test_masks_ipv6_leading_segments(self) -> None:
        assert mask_ip("2001:0db8:85a3::8a2e:0370:7334") == "••••:••••:0370:7334"

    def test_masks_empty_or_invalid_input(self) -> None:
        assert mask_ip("") == "•••.•••.•••.•••"
        assert mask_ip("not-an-ip") == "•••.•••.•••.•••"


class TestConfigDefaultsAndSecretHygiene:
    def test_default_host_is_localhost_only(self) -> None:
        settings = _make_settings()
        assert settings.dashboard_host == "127.0.0.1"
        assert settings.dashboard_mode == "demo"
        assert settings.ha_token == ""
        assert settings.security_pin_sha256 == ""
        assert settings.ring_summarizer_token == ""

    def test_env_example_contains_zero_secrets(self) -> None:
        env_example = (PROJECT_ROOT / ".env.example").read_text(encoding="utf-8")
        kv: dict[str, str] = {}
        for line in env_example.splitlines():
            stripped = line.strip()
            if not stripped or stripped.startswith("#") or "=" not in stripped:
                continue
            key, val = stripped.split("=", 1)
            kv[key.strip()] = val.strip()

        assert kv.get("DASHBOARD_HOST") == "127.0.0.1"
        assert kv.get("HA_TOKEN") == ""
        assert kv.get("SECURITY_PIN_SHA256") == ""
        assert kv.get("RING_SUMMARIZER_TOKEN") == ""
        assert "eyJ" not in env_example

    def test_home_example_yaml_contains_zero_secrets(self) -> None:
        yaml_text = (PROJECT_ROOT / "config" / "home.example.yaml").read_text(encoding="utf-8")
        parsed = yaml.safe_load(yaml_text)
        assert isinstance(parsed, dict)
        assert "eyJ" not in yaml_text
        sensitive_keys = {"token", "ha_token", "api_key", "secret", "password", "pin"}
        for key, val in _walk_yaml_items(parsed):
            assert key not in sensitive_keys or not val
