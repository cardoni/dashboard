"""Application configuration for the Cardoni Home Dashboard BFF.

Reads environment variables and optional `.env` file via `pydantic-settings`.
Defaults are intentionally safe: localhost-only binding and demo mode.
"""

from __future__ import annotations

import logging
import os
from functools import lru_cache
from pathlib import Path
from typing import Any, Literal

import yaml
from pydantic_settings import BaseSettings, SettingsConfigDict

logger = logging.getLogger(__name__)

_PROJECT_ROOT = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    """Runtime settings for the Home Dashboard backend."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    dashboard_mode: Literal["demo", "ha"] = "demo"
    dashboard_host: str = "127.0.0.1"
    dashboard_port: int = 8420
    dashboard_allowed_origins: str = (
        "http://127.0.0.1:8420,http://localhost:8420,"
        "http://127.0.0.1:5173,http://localhost:5173"
    )

    ha_url: str = "http://homeassistant.local:8123"
    ha_token: str = ""

    home_config_path: str = "config/home.example.yaml"
    dashboard_db_path: str = (
        "/tmp/dashboard.db" if os.environ.get("VERCEL") else "data/dashboard.db"
    )

    security_pin_sha256: str = ""
    demo_pin: str = "1234"

    ring_summarizer_url: str = ""
    ring_summarizer_token: str = ""

    wan_probe_hosts: str = "1.1.1.1:443,8.8.8.8:443"

    def allowed_origins_list(self) -> list[str]:
        """Return normalized list of allowed CORS/WebSocket origins."""
        origins: list[str] = []
        for raw in self.dashboard_allowed_origins.split(","):
            cleaned = raw.strip().rstrip("/")
            if cleaned:
                origins.append(cleaned)
        for env_name in ("VERCEL_URL", "VERCEL_BRANCH_URL", "VERCEL_PROJECT_PRODUCTION_URL"):
            host = os.environ.get(env_name, "").strip().rstrip("/")
            if host:
                origin = host if host.startswith(("http://", "https://")) else f"https://{host}"
                if origin not in origins:
                    origins.append(origin)
        return origins

    def probe_targets(self) -> list[tuple[str, int]]:
        """Parse `wan_probe_hosts` into `(host, port)` tuples."""
        targets: list[tuple[str, int]] = []
        for raw in self.wan_probe_hosts.split(","):
            entry = raw.strip()
            if not entry:
                continue
            if ":" in entry:
                host, _, port_str = entry.rpartition(":")
                host = host.strip().strip("[]")
                try:
                    port = int(port_str.strip())
                except ValueError:
                    port = 443
            else:
                host = entry
                port = 443
            if host and 1 <= port <= 65535:
                targets.append((host, port))
        return targets

    def load_home_config(self) -> dict[str, Any]:
        """Load Home Assistant entity mapping YAML if present; otherwise return `{}`."""
        raw_path = self.home_config_path.strip()
        if not raw_path:
            return {}

        candidate = Path(raw_path)
        if not candidate.is_file():
            fallback = _PROJECT_ROOT / raw_path
            if fallback.is_file():
                candidate = fallback
            else:
                logger.info("Home config file not found at %s; using defaults.", raw_path)
                return {}

        try:
            with candidate.open("r", encoding="utf-8") as fh:
                loaded = yaml.safe_load(fh)
            if isinstance(loaded, dict):
                return loaded
            logger.warning("Home config at %s did not contain a YAML mapping.", candidate)
            return {}
        except (OSError, yaml.YAMLError) as exc:
            logger.warning("Failed to load home config from %s: %s", candidate, exc)
            return {}


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()
