# Cardoni Home Dashboard

A bespoke, local-first home dashboard and IoT command center built for a dedicated **Mac mini** with **Home Assistant** as the device layer. Designed for glanceable wall-tablet kiosks, fast mobile control, and strict local security—with a zero-dependency **Demo Mode** so you can explore the full experience in 60 seconds.

---

## Features Across 8 Household Domains

1. **Overview & Kiosk Mode**: At-a-glance home summary with room cards (temperature, humidity, active lights, occupancy, media), priority alerts, quick scenes, and a clean wall-tablet kiosk view.
2. **Ring Alarm & Security**: Live alarm panel (`disarmed`, `armed_home`, `armed_away`, `arming`, `pending`, `triggered`) with server-side PIN-guarded disarming, contact/motion/smoke/flood sensors, camera status, and optional read-only **`ring-summarizer`** event feed.
3. **Climate**: Multi-zone thermostat controls (target temperature, HVAC mode, eco/sleep/away presets, fan mode), per-room temperature/humidity sensors, and 24-hour trend history.
4. **Lights & Scenes**: Room-level and fixture-level toggles, smooth dimming, tunable white color temperature (Kelvin), live wattage where available, and one-tap scenes.
5. **Multi-Room Music Grouping**: Unified playback, volume/mute, source selection, and speaker group management (leader + members) across Sonos, AirPlay, Music Assistant, and Chromecast.
6. **Washer & Dryer**: Smart appliance cycle tracking with current phase, progress bar, remaining minutes, door status, live power draw, and completion alerts.
7. **Internet & Host Monitoring**: WAN online status, multi-target TCP latency probes (`1.1.1.1:443`, `8.8.8.8:443`), latency/jitter/packet loss history, ISP throughput, and Mac mini host health (CPU, memory, disk, uptime, HA latency, mesh VPN status).
8. **IoT Watchdog**: Unified inventory of locks, garage covers, smart plugs, switches, sensors, and presence entities with confirmation guards, battery warnings, offline detection, and a live activity audit log.

---

## Local Install & Quick Start (Demo Mode)

Run the full dashboard locally with the built-in live Home Simulator (`DASHBOARD_MODE=demo`)—no Home Assistant instance required.

### Prerequisites

- **[`uv`](https://docs.astral.sh/uv/)** (recommended—installs locked dependencies from `uv.lock` and manages Python 3.11+ automatically) **or** **Python 3.11+** (`python3.13`, `python3.12`, or `python3.11`)
- **Node.js 18+** and `npm`
- **`make`** (optional; manual equivalents are listed under [Local Development, Testing & Linting](#local-development-testing--linting))

### Install & Run

```bash
make setup   # creates .venv (via uv or Python 3.11+), installs frontend deps, copies .env.example -> .env
make build   # type-checks and builds frontend/dist
make run     # starts FastAPI + built SPA on http://127.0.0.1:8420
```

Open **[http://127.0.0.1:8420](http://127.0.0.1:8420)** in your browser.

- **Demo Security PIN**: `1234` (configured via `DEMO_PIN` in `.env` for demo mode only).
- **Automatic config & local DB**: The backend automatically loads `.env` via `pydantic-settings` and initializes a local SQLite database at `data/dashboard.db` on startup.
- All controls (lights, scenes, thermostat, Ring Alarm, speaker grouping, locks, and garage covers) are live and stream real-time updates over WebSocket.

---

## Connecting Live Home Assistant (`DASHBOARD_MODE=ha`)

1. Copy `.env.example` to `.env` (already done by `make setup`) and update:
   ```dotenv
   DASHBOARD_MODE=ha
   DASHBOARD_HOST=127.0.0.1
   DASHBOARD_PORT=8420
   HA_URL=http://homeassistant.local:8123
   HA_TOKEN=<your-ha-long-lived-access-token>
   HOME_CONFIG_PATH=config/home.yaml
   SECURITY_PIN_SHA256=<sha256-hex-digest-of-your-pin>
   ```
2. Copy `config/home.example.yaml` to `config/home.yaml` and map your Home Assistant `entity_id`s to rooms and domains.
3. Start the server with `make run` (or deploy as a `launchd` LaunchAgent on your Mac mini—see [`docs/mac-mini-setup.md`](docs/mac-mini-setup.md)).

---

## Security Principles

- **Zero public port forwards**: The FastAPI BFF binds strictly to `127.0.0.1:8420`; remote access uses a private mesh VPN (Tailscale Serve or WireGuard).
- **Server-side token custody**: `HA_TOKEN` and `RING_SUMMARIZER_TOKEN` never leave the backend or appear in browser storage or bundles.
- **PIN & confirmation guards**: Sensitive physical actions (disarming Ring Alarm, unlocking doors, opening garage covers) are enforced server-side against `SECURITY_PIN_SHA256`.
- **Origin validation & user isolation**: WebSocket and CORS origins are restricted via `DASHBOARD_ALLOWED_ORIGINS`, and production runs under a dedicated non-admin macOS automation user.
- **No committed secrets**: `.env`, `config/home.yaml`, and `data/*.db` are gitignored.

For full details, see:
- [`docs/architecture.md`](docs/architecture.md) — System topology, threat model, dual-mode architecture, and UX synthesis.
- [`docs/mac-mini-setup.md`](docs/mac-mini-setup.md) — Step-by-step Mac mini, HA OS VM, VLAN, `launchd`, and Tailscale Serve runbook.

---

## API & WebSocket Summary

The FastAPI backend serves both the built React SPA (`frontend/dist`) and the JSON/WebSocket API on `http://127.0.0.1:8420`:

| Endpoint | Method / Protocol | Purpose |
| :--- | :--- | :--- |
| `/api/health` | `GET` | Service liveness, active mode (`demo` / `ha`), and HA connection status |
| `/api/snapshot` | `GET` | Full typed `DashboardSnapshot` across all 8 domains |
| `/ws` | `WebSocket` | Real-time state push stream (origin-validated against `DASHBOARD_ALLOWED_ORIGINS`) |
| `/api/security/alarm` | `POST` | Arm home/away or PIN-guarded disarm (`AlarmCommand`) |
| `/api/climate/thermostats/{id}` | `POST` | Update target temp, HVAC mode, preset, or fan mode (`ThermostatCommand`) |
| `/api/lights/{id}` | `POST` | Toggle, dim, or adjust Kelvin color temperature (`LightCommand`) |
| `/api/rooms/{room_id}/lights` | `POST` | Bulk room lighting control (`RoomLightsCommand`) |
| `/api/scenes/{id}/activate` | `POST` | Activate a home or room scene |
| `/api/media/{id}` | `POST` | Playback, volume, mute, and source commands (`MediaCommand`) |
| `/api/media/group` | `POST` | Update multi-room speaker grouping (`MediaGroupCommand`) |
| `/api/devices/{id}` | `POST` | Control locks, covers, plugs, and switches with PIN/confirm guards (`DeviceCommand`) |
| `/api/network/probe` | `POST` | Trigger an on-demand WAN latency probe refresh |

---

## Local Development, Testing & Linting

### Hot-Reload Dev Servers

Run the backend and frontend dev servers in two terminals for live hot reload. Vite serves the UI on `127.0.0.1:5173` and proxies `/api` and `/ws` to FastAPI on `127.0.0.1:8420`:

```bash
# Terminal 1 — FastAPI with --reload on 127.0.0.1:8420
make dev-backend

# Terminal 2 — Vite dev server on 127.0.0.1:5173
make dev-frontend
```

Open **[http://127.0.0.1:5173](http://127.0.0.1:5173)** in your browser while developing (use `http://127.0.0.1:8420` only when serving the production bundle built by `make build`).

### Manual Setup (Without `make`)

If you prefer running commands directly instead of using the `Makefile`:

```bash
# Backend environment (with uv, recommended)
uv sync --extra dev
# Or with standard Python 3.11+ venv:
# python3.12 -m venv .venv && .venv/bin/pip install --upgrade pip && .venv/bin/pip install -e ".[dev]"

# Frontend dependencies & local env file
cd frontend && npm install && cd ..
cp .env.example .env

# Start dev servers (two terminals)
.venv/bin/uvicorn backend.main:app --reload --host 127.0.0.1 --port 8420
cd frontend && npm run dev
```

### Tests, Linters & Cleanup

```bash
make test   # .venv/bin/pytest (backend/tests) + cd frontend && npm run test (vitest)
make lint   # .venv/bin/ruff check backend + cd frontend && npm run lint (tsc --noEmit)
make clean  # remove build artifacts and caches (preserves .venv, .env, data/)
```
