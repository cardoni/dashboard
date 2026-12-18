"""Disposable local browser fixture. No upstream or home credentials."""

from unittest.mock import AsyncMock

from backend.config import Settings
from backend.main import create_app
from backend.security import hash_secret

settings = Settings(
    _env_file=None,
    dashboard_mode="ha",
    dashboard_db_path=":memory:",
    ha_token="fake",
    wan_probe_hosts="",
    ring_summarizer_url="",
    home_config_path="",
    dashboard_password_hash=hash_secret("local browser test password"),
    dashboard_allowed_origins="http://127.0.0.1:8459",
)
app = create_app(settings)
app.state.runtime.ha_client.run_forever = AsyncMock()
