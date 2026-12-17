# Home dashboard

A local control panel for the house. It shows rooms, lights, climate, speakers, laundry, the alarm, and the internet, and it sends commands through [Home Assistant](https://www.home-assistant.io/).

The Mac mini runs this app on `127.0.0.1`. You open it through a private mesh VPN. It is not a public website. Home Assistant, in a virtual machine on that Mac, is the only thing that talks to Ring, the thermostat, the speakers, and the machines.

## Prerequisites

- **Node.js 20+** (CI runs on Node 22) and **npm**
- No Python or external database is required on this branch; both the Node/TypeScript server (`src/server/`) and React/Vite client (`src/client/`) live at the repository root.

## Install

```sh
npm install
# or, for a clean lockfile install:
# npm ci
```

## Local development (demo mode)

No Home Assistant instance is required to develop or try the interface.

```sh
DEMO=1 npm run dev
```

This starts two processes together via `concurrently`:
- API and WebSocket server (`tsx watch src/server/index.ts`) on `http://127.0.0.1:8787`
- Vite dev server on **`http://localhost:5173`** (proxies `/api` HTTP and WebSocket traffic to `127.0.0.1:8787`)

Open **`http://localhost:5173`**. The house you see comes from `fixtures/demo-home.json`: the washer cycle finishes on a short clock, lights and the thermostat respond, and speakers can be grouped.

- No dashboard password is needed on loopback (`127.0.0.1`) in demo mode.
- Disarming the demo alarm accepts any 4–12 digit numeric code.
- **Environment variables are not auto-loaded from `.env`**: pass them inline (`DEMO=1 ...`), export them in your shell, or pass `--env-file` to Node.
- `DEMO=1` refuses to start if `HA_URL` or `HA_TOKEN` is set in the environment.

### Built demo run

To test the production bundle locally instead of the Vite dev server:

```sh
npm run build
DEMO=1 npm start
```

Open **`http://127.0.0.1:8787`**.

## Live house

1. Run Home Assistant OS in a VM on the Mac mini. Create a non-admin user for the dashboard and a long-lived access token.
2. Copy `.env.example` to a file outside this repo (for example `~/.config/dashboard.env`, `chmod 600`), leave `DEMO` empty, and fill in `HA_URL`, `HA_TOKEN`, and `DASHBOARD_PASSWORD`. `HA_URL` must be localhost, `.local`, `.home.arpa`, or a private LAN IP unless `ALLOW_NONPRIVATE_HA=1`.
3. Copy `dashboard.example.yaml` to `dashboard.yaml` (gitignored, or point `DASHBOARD_CONFIG` at another path) and point the internet, laundry, and speaker IDs at your entities.
4. Load the env file explicitly and run the built server or dev server:

```sh
# Built production server (Node 20.6+)
npm run build
node --env-file=~/.config/dashboard.env dist/server.js

# Or hot-reload local dev against live Home Assistant
set -a
source ~/.config/dashboard.env
set +a
npm run dev
```

Binding `LISTEN_HOST` beyond loopback requires `ALLOW_NON_LOOPBACK=1` and `DASHBOARD_PASSWORD`.

`docs/operations.md` is the runbook for Ring Alarm, Music Assistant, laundry sensors, and the network. `docs/architecture.md` describes the command allowlist and where the token lives.

## Scripts & verification

```sh
npm run dev        # tsx watch API (127.0.0.1:8787) + Vite dev server (localhost:5173)
npm run build      # build Vite client (dist/client) and esbuild server (dist/server.js)
npm start          # run dist/server.js on LISTEN_HOST:PORT (default 127.0.0.1:8787)
npm test           # run Vitest suite (test/*.test.ts)
npm run typecheck  # run TypeScript type check (tsc --noEmit)
```

## License

No license is set yet.
