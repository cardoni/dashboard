"""Loopback OAuth for interactive HA setup. No routes on the dashboard server."""

from __future__ import annotations

import asyncio
import base64
import hashlib
import json
import secrets
import threading
import webbrowser
from collections.abc import Iterator
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlencode, urlsplit

import httpx

from backend.config import is_secure_endpoint
from backend.ha_client import ha_websocket


class SetupError(Exception):
    """Safe to display. Never wrap an upstream error body or credentials."""


def check_origin(url: str) -> None:
    if not is_secure_endpoint(url) or urlsplit(url).path or any(c in url for c in "'$\\#?"):
        raise SetupError("Use a trusted HTTPS origin, or HTTP on loopback only.")


def _request_code(url: str, verifier: str) -> tuple[str, str]:
    """Wait for one matching callback on an OS-assigned IPv4 loopback port."""
    state = secrets.token_urlsafe(32)
    challenge = (
        base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    )
    done = threading.Event()
    result: list[str] = []

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            # An HTTP access log would contain the temporary code and state.
            pass

        def do_GET(self):
            path, _, params = self.path.partition("?")
            qs = parse_qs(params)
            accepted = (
                self.headers.get_all("Host") == [host]
                and path == "/callback"
                and qs.get("state") == [state]
                and len(qs.get("code", [])) == 1
                and not result
            )
            if accepted:
                result.append(qs["code"][0])
            self.send_response(200 if accepted else 400)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header(
                "Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'"
            )
            self.send_header("Referrer-Policy", "no-referrer")
            self.end_headers()
            if accepted:
                self.wfile.write(
                    b"Return to Terminal to review dashboard access. You can close this tab."
                )
                done.set()

    with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        host = f"127.0.0.1:{server.server_port}"
        client_id = f"http://{host}/"
        params = urlencode(
            {
                "client_id": client_id,
                "redirect_uri": client_id + "callback",
                "state": state,
                "code_challenge": challenge,
                "code_challenge_method": "S256",
            }
        )
        worker = threading.Thread(target=server.serve_forever, args=(0.1,), daemon=True)
        worker.start()
        try:
            print(
                "Sign in to Home Assistant in the browser on this Mac. Waiting up to five minutes."
            )
            if not webbrowser.open(f"{url}/auth/authorize?{params}", new=2):
                raise SetupError("Could not open a browser. Use --token for manual entry.")
            if not done.wait(300):
                raise SetupError("Login timed out. Try again or use --token.")
        finally:
            server.shutdown()
            worker.join()
    return client_id, result[0]


@contextmanager
def browser_login(url: str) -> Iterator[str]:
    """Authenticate temporarily with S256 PKCE. Revoke even on declined setup."""
    check_origin(url)
    verifier = secrets.token_urlsafe(48)
    client_id, code = _request_code(url, verifier)
    with httpx.Client(trust_env=False, follow_redirects=False, timeout=12) as client:
        response = client.post(
            f"{url}/auth/token",
            data={
                "grant_type": "authorization_code",
                "client_id": client_id,
                "code": code,
                "code_verifier": verifier,
            },
        )
        if response.status_code != 200:
            raise SetupError("Login failed. Use --token if your Home Assistant lacks PKCE support.")
        auth = response.json()
        try:
            yield auth["access_token"]
        finally:
            try:
                client.post(
                    f"{url}/auth/revoke", data={"token": auth["refresh_token"]}
                ).raise_for_status()
            except (httpx.HTTPError, KeyError):
                print(
                    "Could not revoke the temporary login. Remove it in Home Assistant → Profile → Security."
                )


async def provision_token(url: str, access_token: str, name: str) -> str:
    """Create the named dashboard credential only after interactive approval."""
    check_origin(url)
    async with asyncio.timeout(20), ha_websocket(url, access_token) as ws:
        await ws.send(
            json.dumps(
                {
                    "id": 1,
                    "type": "auth/long_lived_access_token",
                    "client_name": name,
                    "lifespan": 365,
                }
            )
        )
        response = json.loads(await ws.recv())
        if (
            response.get("id") != 1
            or response.get("type") != "result"
            or not response.get("success")
        ):
            raise SetupError(
                "Token creation failed. Check Home Assistant permissions or use --token."
            )
        return response["result"]
