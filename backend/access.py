"""Single-household access controls. Session state belongs to one local worker."""

from __future__ import annotations

import asyncio
import secrets
import time
from collections import deque
from urllib.parse import urlsplit

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from starlette.requests import HTTPConnection

from backend.config import Settings, is_secure_endpoint
from backend.security import is_allowed_ws_origin, matches_secret

SESSION_SECONDS = 8 * 3600
HEADERS = {
    "Content-Security-Policy": (
        "default-src 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; "
        "form-action 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
        "connect-src 'self'"
    ),
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Cache-Control": "private, no-store",
}


class Login(BaseModel):
    password: str = Field(min_length=1, max_length=256, repr=False)


class Attempts:
    """One bounded bucket per household, independent of spoofable forwarding headers."""

    def __init__(self, limit: int, seconds: int):
        self.times: deque[float] = deque()
        self.limit = limit
        self.seconds = seconds

    def charge(self) -> None:
        now = time.monotonic()
        while self.times and self.times[0] <= now - self.seconds:
            self.times.popleft()
        if len(self.times) >= self.limit:
            raise HTTPException(429, "Too many attempts. Try again in a few minutes.")
        self.times.append(now)


def secure(req: HTTPConnection) -> bool:
    return req.scope["scheme"] in {"https", "wss"}


def cookie_name(req: HTTPConnection) -> str:
    return "__Host-dashboard" if secure(req) else "dashboard_local"


class Access:
    def __init__(self, settings: Settings):
        self.settings = settings
        self.live = settings.dashboard_mode == "ha"
        self.origins = {
            url.lower()
            for url in settings.allowed_origins_list()
            if is_secure_endpoint(url) and not urlsplit(url).path
        }
        self.sessions: dict[str, float] = {}
        self.passwords = Attempts(6, 300)
        self.pins = Attempts(5, 300)
        self.commands = Attempts(90, 60)
        self.photos = Attempts(24, 60)
        self.probes = Attempts(6, 60)
        self.hash_lock = asyncio.Lock()

    def trusted(self, req: HTTPConnection) -> bool:
        origin = req.headers.get("origin", "").lower()
        socket = req.scope["type"] == "websocket"
        if socket and not is_allowed_ws_origin(origin, list(self.origins)):
            return False
        if not self.live:
            return not origin or origin in self.origins
        host = req.headers.get("host", "").lower()
        scheme = "https" if secure(req) else "http"
        expected = f"{scheme}://{host}"
        if expected not in self.origins:
            return False
        if req.scope.get("method") == "GET" and req.scope["path"] == "/":
            return True
        if origin and origin != expected:
            return False
        if req.headers.get("sec-fetch-site", "same-origin") not in {"same-origin", "none"}:
            return False
        if socket or req.scope.get("method") == "POST":
            return origin == expected
        return True

    def authorized(self, req: HTTPConnection) -> bool:
        token = req.cookies.get(cookie_name(req), "")
        return not self.live or self.sessions.get(token, 0) > time.monotonic()

    def install(self, app: FastAPI) -> None:
        @app.exception_handler(RequestValidationError)
        async def invalid(_request: Request, _exc: RequestValidationError) -> JSONResponse:
            # Pydantic validation errors can echo PINs or passwords.
            return JSONResponse({"detail": "Invalid request. Check the submitted values."}, 422)

        @app.middleware("http")
        async def authorize(request: Request, call_next):
            detail = ""
            status = 403
            if not self.trusted(request):
                detail = "Untrusted dashboard origin."
            elif request.method not in {"GET", "POST", "HEAD"}:
                status, detail = 405, "Method not allowed."
            elif request.method == "POST" and (
                "transfer-encoding" in request.headers
                or not request.headers.get("content-length", "").isascii()
                or not request.headers.get("content-length", "").isdecimal()
                or len(request.headers["content-length"]) > 5
                or int(request.headers["content-length"]) > 16384
            ):
                status, detail = 413, "Request size exceeds the limit."
            elif (
                self.live
                and request.method == "POST"
                and (
                    request.headers.get("x-dashboard") != "1"
                    or request.headers.get("content-type", "").split(";")[0].lower()
                    != "application/json"
                )
            ):
                detail = "Dashboard request required."
            elif (
                request.scope["path"].startswith("/api/")
                and request.scope["path"] != "/api/session"
                and not self.authorized(request)
            ):
                status, detail = 401, "Sign in to access this home."
            elif (
                self.live
                and request.method == "POST"
                and request.scope["path"] not in {"/api/session", "/api/logout"}
            ):
                try:
                    self.commands.charge()
                except HTTPException as exc:
                    status, detail = exc.status_code, exc.detail

            response = (
                JSONResponse({"detail": detail}, status) if detail else await call_next(request)
            )
            response.headers.update(HEADERS)
            return response

        @app.post("/api/session")
        async def login(data: Login, request: Request, response: Response):
            if not self.live or not self.settings.dashboard_password_hash:
                raise HTTPException(503, "Complete private dashboard setup on the host first.")
            async with self.hash_lock:
                self.passwords.charge()
                if not await asyncio.to_thread(
                    matches_secret, data.password, self.settings.dashboard_password_hash
                ):
                    raise HTTPException(401, "Check your dashboard password.")
                self.passwords.times.clear()
            name = cookie_name(request)
            self.sessions.pop(request.cookies.get(name, ""), None)
            token = secrets.token_urlsafe(32)
            if len(self.sessions) >= 12:
                del self.sessions[next(iter(self.sessions))]
            self.sessions[token] = time.monotonic() + SESSION_SECONDS
            response.set_cookie(
                name,
                token,
                secure=secure(request),
                httponly=True,
                samesite="strict",
                max_age=SESSION_SECONDS,
                path="/",
            )
            return {"ok": True}

        @app.post("/api/logout")
        async def logout(request: Request, response: Response):
            name = cookie_name(request)
            self.sessions.pop(request.cookies.get(name, ""), None)
            response.delete_cookie(name, secure=secure(request), httponly=True, samesite="strict")
            return {"ok": True}
