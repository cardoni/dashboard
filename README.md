# Home dashboard

A local control panel for the house. It shows rooms, lights, climate, speakers, laundry, the alarm, and the internet, and it sends commands through [Home Assistant](https://www.home-assistant.io/).

The Mac mini runs this app on `127.0.0.1`. You open it through a private mesh VPN. It is not a public website. Home Assistant, in a virtual machine on that Mac, is the only thing that talks to Ring, the thermostat, the speakers, and the machines.

## Demo

No Home Assistant instance is required to try the interface.

```sh
npm install
npm run build
DEMO=1 npm start
```

Open `http://127.0.0.1:8787`. The house you see is fictional. The washer cycle finishes on a short clock, lights and the thermostat respond, and speakers can be grouped.

For UI development, `npm run dev` runs the API on port 8787 and the Vite dev server with a proxy. Set `DEMO=1` in the environment first.

## Live house

1. Run Home Assistant OS in a VM on the Mac mini. Create a non-admin user for the dashboard and a long-lived access token.
2. Copy `.env.example` to a file outside this repo, set `DEMO` empty, and fill in `HA_URL`, `HA_TOKEN`, and `DASHBOARD_PASSWORD`.
3. Copy `dashboard.example.yaml` to `dashboard.yaml` and point the internet, laundry, and speaker ids at your entities.
4. `npm run build && npm start` from the repo, with that env file loaded.

`docs/operations.md` is the runbook for Ring Alarm, Music Assistant, laundry sensors, and the network. `docs/architecture.md` describes the command allowlist and where the token lives.

```sh
npm test
npm run typecheck
```

## License

No license is set yet.
