import re
from concurrent.futures import ThreadPoolExecutor
from queue import Queue
from unittest.mock import AsyncMock, Mock
from urllib.parse import urlsplit

import httpx

from backend import pair
from backend.security import matches_secret


def test_pair_limited_to_loopback_single_use(monkeypatch):
    ready = Queue()

    def opened(url, **kwargs):
        ready.put(url)
        return True

    save = Mock()
    provision = AsyncMock(return_value="test-token")
    monkeypatch.setattr(pair.webbrowser, "open", opened)
    monkeypatch.setattr(pair, "provision_token", provision)
    monkeypatch.setattr(pair, "_save", save)
    mapping = {"lights": ["<script>"], "scenes": [], "security": {"cameras": []}, "appliances": []}
    with ThreadPoolExecutor() as pool, httpx.Client(trust_env=False) as client:
        result = pool.submit(pair._serve, mapping, "test-browser", 4)
        url = ready.get(timeout=4)
        origin = "http://" + urlsplit(url).netloc
        assert urlsplit(url).hostname == "127.0.0.1"
        assert client.get(origin).status_code == 404
        response = client.get(url)
        assert "&lt;script&gt;" in response.text
        assert "no-store" in response.headers["cache-control"]
        nonce = re.search('name="nonce" value="([^"]+)"', response.text)[1]
        data = {"password": "example-only-test", "pin": "981206", "nonce": nonce}
        assert (
            client.post(url, data=data, headers={"Origin": "https://untrusted.invalid"}).status_code
            == 403
        )
        headers = {"Origin": origin}
        assert client.post(url, data={**data, "nonce": "bad"}, headers=headers).status_code == 403
        assert (
            client.post(url, data={**data, "password": "short"}, headers=headers).status_code == 400
        )
        provision.assert_not_awaited()
        assert client.post(url, data=data, headers=headers).status_code == 200
        assert result.result(timeout=3)
        provision.assert_awaited_once()
        env = save.call_args.args[1]
        assert "example-only-test" not in env and "981206" not in env
        assert matches_secret(
            data["password"], re.search("DASHBOARD_PASSWORD_HASH='([^']+)'", env)[1]
        )
