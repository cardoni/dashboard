"""Single-use browser setup on a random loopback port, separate from the dashboard."""

from __future__ import annotations

import asyncio
import os
import re
import secrets
import time
import webbrowser
from html import escape
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import parse_qs

import yaml

from backend.discovery import build_mapping
from backend.ha_authorize import SetupError, browser_login, provision_token
from backend.ha_client import mapped_ids
from backend.security import hash_secret
from backend.setup_home import ENV_FILE, MAPPING, _check_token, _save, discover

LOCAL = "http://127.0.0.1:8123"
PAGE = """<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Private home setup</title>
<style>
*{box-sizing:border-box}body{color:#f6f4ef;background:#18191b;font:16px/1.5 system-ui;margin:0;padding:5vh 16px}
main{margin:auto;max-width:520px;padding:28px;background:#252628;border-radius:26px}
h1{font-size:28px;letter-spacing:-.04em;margin:0}p,small{color:#d1cdca}
details{padding:14px 0;border-block:1px solid #ffffff21}pre{overflow:auto;max-height:30vh;font-size:13px}
summary,a{color:#ffcb75;cursor:pointer}
label{display:block;margin:18px 0 6px;font-weight:550}input,button{font:inherit;color:inherit;padding:13px;background:#ffffff12;border:1px solid #ffffff18;border-radius:12px;width:100%}
button{background:#ffca70;color:#332308;margin-top:16px;font-weight:600;cursor:pointer}
input[type=checkbox]{width:auto;accent-color:#ffca70}small{font-size:13px}
[role=alert]{color:#ffab95}
</style><main>"""


def _form(mapping: dict, nonce: str) -> str:
    summary = (
        f"{len(mapping['lights'])} lights · {len(mapping['scenes'])} scenes · "
        f"{len(mapping['security']['cameras'])} cameras · {len(mapping['appliances'])} appliances"
    )
    return f"""
    <h1>Connect your home</h1><p>{summary}</p>
    <details><summary>Review the proposed devices</summary>
    <pre>{escape(yaml.safe_dump(mapping, sort_keys=False, allow_unicode=True))}</pre></details>
    <p>Lights, scenes, thermostats and speakers can be controlled. Locks, covers, alarm and laundry controls stay disabled. For individual exclusions use the Terminal wizard instead.</p>
    <form method="post"><input type="hidden" name="nonce" value="{nonce}">
    <label for="password">Create your dashboard password</label>
    <input id="password" type="password" name="password" autocomplete="new-password" required minlength="15" maxlength="256">
    <small id="length">Use 15 or more characters. A long passphrase works well.</small>
    <label for="pin">Security PIN for scenes</label>
    <input id="pin" type="password" name="pin" inputmode="numeric" autocomplete="off" pattern="[0-9]{{6,12}}" maxlength="12" required title="6 to 12 digits">
    <small>Use 6 to 12 digits. Keep it separate from any alarm code.</small>
    <label><input type="checkbox" id="reveal"> Show entries while typing</label>
    <p><small>Saving creates a one-year Home Assistant access token with your signed-in account’s permissions. Only the local dashboard stores this token and the salted password and PIN hashes.</small></p>
    <button>Save and connect</button></form>
    <script nonce="{nonce}">
      const pw = document.getElementById("password");
      const pin = document.getElementById("pin");
      document.getElementById("reveal").onchange = e => {{
        pw.type = pin.type = e.target.checked ? "text" : "password";
      }};
      pw.oninput = () => {{
        const n = Array.from(pw.value).length;
        document.getElementById("length").textContent = n < 15 ? (15 - n) + " more characters needed" : "Length requirement met";
        pw.setCustomValidity(n < 15 || !pw.value.trim() ? "Choose at least 15 characters." : "");
      }};
      document.querySelector("form").onsubmit = () => {{
        document.querySelector("button").disabled = true;
      }};
    </script>"""


def _serve(mapping: dict, access: str, timeout: int = 600) -> bool:
    nonce = secrets.token_urlsafe(32)
    path = "/" + secrets.token_urlsafe(32)
    completed = False

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def setup(self):
            super().setup()
            self.connection.settimeout(5)

        def reply(self, html, status=200):
            self.send_response(status)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Referrer-Policy", "same-origin")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header(
                "Content-Security-Policy",
                f"default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; style-src 'unsafe-inline'; script-src 'nonce-{nonce}'",
            )
            self.end_headers()
            self.wfile.write((PAGE + html + "</main></html>").encode())

        def valid(self):
            return self.path == path and self.headers.get_all("Host") == [host]

        def do_GET(self):
            if not self.valid():
                return self.reply("Unavailable.", 404)
            self.reply(_form(mapping, nonce))

        def do_POST(self):
            nonlocal completed
            length = self.headers.get("Content-Length", "")
            if (
                not self.valid()
                or self.headers.get_content_type() != "application/x-www-form-urlencoded"
                or not length.isdecimal()
                or len(length) > 5
                or int(length) > 8192
            ):
                return self.reply("Request refused.", 403)
            form = parse_qs(self.rfile.read(int(length)).decode("ascii", "replace"))
            if self.headers.get_all("Origin") != [origin] or form.get("nonce") != [nonce]:
                return self.reply("Request refused.", 403)
            password = form.get("password", [""])[0]
            pin = form.get("pin", [""])[0]
            if not (
                15 <= len(password) <= 256 and password.strip() and re.fullmatch("[0-9]{6,12}", pin)
            ):
                return self.reply(
                    '<p role="alert">Choose a password of at least 15 characters and a 6–12 digit PIN.</p>'
                    + _form(mapping, nonce),
                    400,
                )
            name = "Home dashboard " + secrets.token_hex(3)
            try:
                password_hash, pin_hash = hash_secret(password), hash_secret(pin)
                credential = asyncio.run(provision_token(LOCAL, access, name))
                _check_token(credential)
                _save(
                    yaml.safe_dump(mapping, sort_keys=False, allow_unicode=True),
                    f"DASHBOARD_MODE=ha\nDASHBOARD_HOST=127.0.0.1\nHOME_CONFIG_PATH=config/home.yaml\n"
                    f"HA_URL={LOCAL}\nHA_TOKEN='{credential}'\nDASHBOARD_PASSWORD_HASH='{password_hash}'\n"
                    f"SECURITY_PIN_HASH='{pin_hash}'\n",
                )
            except Exception as exc:
                self.reply(
                    f"<h1>Setup stopped</h1><p>Check Home Assistant and revoke {name} if it appears under Profile → Security. Retry from the private Mac.</p>",
                    500,
                )
                raise SetupError(
                    f"Setup failed ({type(exc).__name__}). Revoke {name} if present."
                ) from None
            completed = True
            self.reply(
                "<h1>Home saved</h1><p>You can close this tab. Sign in with your new password once the <a href='http://127.0.0.1:8420/'>private dashboard</a> starts.</p>"
            )

    class Server(HTTPServer):
        def handle_error(self, request, client_address):
            # Suppress HTTP server tracebacks, never log request bodies.
            import sys

            if isinstance(sys.exception(), SetupError):
                raise

    with Server(("127.0.0.1", 0), Handler) as server:
        host = f"127.0.0.1:{server.server_port}"
        origin = f"http://{host}"
        if not webbrowser.open(origin + path, new=2):
            raise SetupError("Could not open the local setup form.")
        server.timeout = 1
        end = time.monotonic() + timeout
        while not completed and time.monotonic() < end:
            server.handle_request()
    return completed


def main():
    if (
        os.environ.get("VERCEL")
        or MAPPING.parent.is_symlink()
        or any(os.path.lexists(p) for p in (MAPPING, ENV_FILE))
    ):
        raise SetupError("Existing setup preserved. Use make refresh-home to add devices.")
    with browser_login(LOCAL) as access:
        mapping = build_mapping(asyncio.run(discover(LOCAL, access)), allow_controls=False)
        if not mapped_ids(mapping):
            raise SetupError("No supported devices found.")
        print("Review access in the private browser window within ten minutes.", flush=True)
        if not _serve(mapping, access):
            raise SetupError("Setup form expired.")
    print("Saved the private home mapping and credentials.")


if __name__ == "__main__":
    try:
        main()
    except SetupError as exc:
        raise SystemExit(str(exc)) from None
    except Exception as exc:
        raise SystemExit(f"Setup failed ({type(exc).__name__}).") from None
