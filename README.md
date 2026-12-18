# Cardoni Home

A private, single-household dashboard for Home Assistant, with a separate static demo for Vercel. The live dashboard runs on the Mac. It uses a local account, receives state updates over WebSocket, and sends commands only to entities in a reviewed mapping.

## Run on this Mac

Install Python 3.11+, [uv](https://docs.astral.sh/uv/), Node.js 22.12+ and npm. Install Docker Desktop for a new local Home Assistant instance. From the repository root run

```sh
make setup
make build
docker compose up -d homeassistant
```

Open [Home Assistant](http://127.0.0.1:8123), set up an owner account, and pair your devices. Follow [the pairing guide](docs/live-setup.md) for Hue, LG ThinQ, Ring and account permissions. The pinned Docker image stores Home Assistant configuration in a named volume. Keep backups private. Avoid deleting the volume during upgrades.

```sh
make pair         # one-time local browser setup
make check-home   # read-only verification
make run
```

Open [the dashboard](http://127.0.0.1:8420). The browser wizard asks you to authorize Home Assistant, review the proposed mapping and set a dashboard password and PIN. It supplies a one-year Home Assistant token with the signed-in account's permissions. Use a dedicated non-admin account where possible. The rapid setup includes lights, Hue scenes, climate and media control, with read-only appliances and cameras. For granular selection, optional physical controls, a different HTTPS Home Assistant origin or an existing token, use `make connect` instead of `make pair`. To add new Ring cameras, LG laundry status or weather, choose **Overview → Connections → Check for new devices** and confirm with the dashboard PIN. For other entities, use `make refresh-home`, review the diff and restart the dashboard.

`.env.live` and `config/home.yaml` are private. To customize other settings, use `.env` with mode 0600. Process variables take precedence over `.env.live`, then `.env`. The dashboard defaults to simulated mode if no mode is configured. Check the mode indicator before relying on any reading. Use the [Mac setup runbook](docs/mac-mini-setup.md) for a dedicated machine or LaunchAgent.

## Features

| Area | Functions |
| --- | --- |
| Overview | Room and floor views, scene shortcuts, alerts, wall display, keyboard search, light and dark themes |
| Lights | Hue fixtures, room and zone switching, dimming, RGB color, color temperature within reported limits, power where metered and scene activation |
| Security | Alarm panel and sensors when available, on-demand private camera images, Ring Live View links on this Mac, motion events and optional Ring summaries |
| Laundry | Washer and dryer phase, time, progress, completion alerts and supported, explicitly mapped controls |
| Climate | Thermostat targets, modes and presets, room readings, outdoor conditions and 24-hour recorder history |
| Media | Sonos and Google Cast players, transport, volume, mute, source selection and grouping on compatible players |
| Network | TCP latency, jitter and failure trends, sample-based uptime, host metrics and confirmed bandwidth tests through Home Assistant or macOS |
| Devices | Locks, covers, switches, battery and availability warnings, activity and command history |

Hue rooms and zones can overlap. The dashboard counts each mapped fixture once. Zone controls target only mapped member lights that are currently reachable. Home Assistant determines capabilities. Some providers use cloud services. Ring previews show a frame from the latest available recording through Home Assistant. Open Home Assistant for live video. Native LG Start is opt-in and requires a ready machine, Remote Start and PIN confirmation. The Ring camera integration alone does not provide Ring Alarm. See the [entity template](config/home.example.yaml) for optional mappings.

## Privacy and public preview

- Run the private service on loopback with one worker. Use a private authenticated HTTPS tunnel for remote access with the exact origin allowlisted. Avoid port forwards. Use a separate browser profile for a shared wall display and sign out when unattended.
- Live API requests, images and WebSockets need a signed-in session. Secrets remain on the server. Sensitive operations require confirmation and a separate PIN. Sessions expire after eight hours or a service restart.
- The Vercel build publishes only `frontend/dist-public`. Its synthetic data lives in each tab. Never configure home credentials, a private backend proxy or a home service on Vercel. Run `make public-demo` to build this target.
- Local demo mode runs a Python simulator in memory. Use `DASHBOARD_MODE=demo make run` after building. Its default demo PIN is `1234`. The public demo always uses the synthetic PIN. No Ring service, host telemetry or WAN probes are needed for either demo.

Review [architecture and limitations](docs/architecture.md) before enabling access. Keep the Mac, Docker, Home Assistant, integrations and dependencies updated.

## Development

```sh
make dev-backend     # loopback on port 8420
make dev-frontend    # Vite on port 5173 with same-origin /api and /ws proxies
make test            # Python and Vitest
make lint            # Ruff and TypeScript
make browser-test    # builds and checks both variants in Chrome
```

Use demo mode during development. Browser tests start an isolated simulator on port 8459, refuse to reuse an existing server, and never issue physical commands. Use `PW_CHANNEL=chromium` with an installed Playwright Chromium binary if Chrome is unavailable.
