"""Security guards for sensitive smart-home actions, WebSocket origins, and IP masking."""

from __future__ import annotations

import hashlib
import hmac
import secrets

from backend.config import Settings


def _derive(value: str, salt: bytes) -> bytes:
    return hashlib.scrypt(
        value.encode(), salt=salt, n=2**15, r=8, p=3, dklen=32, maxmem=64 * 1024 * 1024
    )


def hash_secret(value: str) -> str:
    salt = secrets.token_bytes(16)
    return f"scrypt:{salt.hex()}:{_derive(value, salt).hex()}"


def matches_secret(value: str, encoded: str) -> bool:
    try:
        algorithm, salt, expected = encoded.split(":")
        if algorithm != "scrypt" or len(salt) != 32 or len(expected) != 64:
            return False
        return hmac.compare_digest(_derive(value, bytes.fromhex(salt)), bytes.fromhex(expected))
    except ValueError:
        return False


def hash_pin(pin: str) -> str:
    """Return the lowercase SHA-256 hex digest of a PIN string."""
    return hashlib.sha256(pin.encode("utf-8")).hexdigest()


def verify_pin(settings: Settings, pin: str | None) -> bool:
    """Require a salted scrypt verifier in live mode. Legacy PINs are demo-only."""
    if pin is None:
        return False
    candidate = pin.strip()
    if not candidate:
        return False

    if settings.security_pin_hash:
        return matches_secret(candidate, settings.security_pin_hash)
    if settings.dashboard_mode != "demo":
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
        if settings.dashboard_mode == "ha" and not settings.security_pin_hash:
            return (
                False,
                f"Set SECURITY_PIN_HASH on the private host to {action_name}.",
            )
        if not pin or not pin.strip():
            return False, f"A security PIN is required to {action_name}."
        if not verify_pin(settings, pin):
            return False, f"Invalid security PIN for {action_name}."

    return True, f"Authorized to {action_name}."


def is_allowed_ws_origin(origin: str | None, allowed_origins: list[str]) -> bool:
    """Validate a WebSocket `Origin` header to prevent cross-site WebSocket hijacking.

    Rejects absent origins. Live sockets also require a session and exact host match.
    """
    if origin is None or not origin.strip():
        return False

    normalized_origin = origin.strip().rstrip("/").lower()
    normalized_allowed = {
        item.strip().rstrip("/").lower() for item in allowed_origins if item and item.strip()
    }
    return normalized_origin in normalized_allowed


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
