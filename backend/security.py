"""Security guards for sensitive smart-home actions, WebSocket origins, and IP masking."""

from __future__ import annotations

import hashlib
import hmac
from urllib.parse import urlparse

from backend.config import Settings


def hash_pin(pin: str) -> str:
    """Return the lowercase SHA-256 hex digest of a PIN string."""
    return hashlib.sha256(pin.encode("utf-8")).hexdigest()


def verify_pin(settings: Settings, pin: str | None) -> bool:
    """Verify a user-supplied PIN using constant-time comparison.

    Uses `SECURITY_PIN_SHA256` whenever configured (in either `ha` or `demo` mode).
    Falls back to `DEMO_PIN` ONLY when `dashboard_mode == "demo"` and
    `security_pin_sha256` is empty. Fails closed otherwise.
    """
    if pin is None:
        return False
    candidate = pin.strip()
    if not candidate:
        return False

    configured_hash = settings.security_pin_sha256.strip().lower()
    if configured_hash:
        return hmac.compare_digest(hash_pin(candidate), configured_hash)

    if settings.dashboard_mode == "demo":
        demo_pin = settings.demo_pin.strip()
        if demo_pin:
            return hmac.compare_digest(hash_pin(candidate), hash_pin(demo_pin))

    return False


def verify_sensitive_action(
    settings: Settings,
    action_name: str,
    confirmed: bool,
    pin: str | None,
    require_pin: bool = True,
) -> tuple[bool, str]:
    """Enforce explicit confirmation and PIN verification for sensitive actions.

    Used before Ring Alarm disarm, unlocking doors, or opening garage covers.
    """
    if not confirmed:
        return False, f"Explicit confirmation is required to {action_name}."

    if require_pin:
        if settings.dashboard_mode == "ha" and not settings.security_pin_sha256.strip():
            return (
                False,
                f"SECURITY_PIN_SHA256 must be configured in Home Assistant mode to {action_name}.",
            )
        if not pin or not pin.strip():
            return False, f"A security PIN is required to {action_name}."
        if not verify_pin(settings, pin):
            return False, f"Invalid security PIN for {action_name}."

    return True, f"Authorized to {action_name}."


def is_allowed_ws_origin(origin: str | None, allowed_origins: list[str]) -> bool:
    """Validate a WebSocket `Origin` header to prevent cross-site WebSocket hijacking.

    Allows empty/absent origins (non-browser or same-origin native clients),
    explicitly configured origins, and same-origin localhost when no explicit
    allowlist is provided.
    """
    if origin is None or not origin.strip():
        return True

    normalized_origin = origin.strip().rstrip("/").lower()
    normalized_allowed = {
        item.strip().rstrip("/").lower()
        for item in allowed_origins
        if item and item.strip()
    }
    if normalized_origin in normalized_allowed:
        return True

    if not normalized_allowed:
        parsed = urlparse(normalized_origin)
        if parsed.scheme in ("http", "https") and parsed.hostname in (
            "localhost",
            "127.0.0.1",
            "::1",
        ):
            return True

    return False


def mask_ip(ip: str) -> str:
    """Mask the leading segments of an IPv4 or IPv6 address for safe UI display."""
    cleaned = ip.strip()
    if not cleaned:
        return "•••.•••.•••.•••"

    ipv4_parts = cleaned.split(".")
    if len(ipv4_parts) == 4 and all(part.isdigit() for part in ipv4_parts):
        return f"•••.•••.{ipv4_parts[2]}.{ipv4_parts[3]}"

    if ":" in cleaned:
        ipv6_parts = [part for part in cleaned.split(":") if part]
        if len(ipv6_parts) >= 2:
            return f"••••:••••:{ipv6_parts[-2]}:{ipv6_parts[-1]}"
        return "••••:••••:••••"

    return "•••.•••.•••.•••"
