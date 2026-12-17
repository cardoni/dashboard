# Architecture Overview

Cardoni Home Dashboard is a local-first, single-household smart-home command center designed to run 24/7 on a dedicated **Mac mini** with **Home Assistant OS** as the device abstraction layer. It combines a thin **FastAPI Backend-for-Frontend (BFF)** with a responsive **React + TypeScript** UI tailored for phones, laptops, and wall-mounted kiosks.

---

## 1. System Topology

All device communication stays on the home network, and the dashboard itself never listens on a public interface. Remote access is mediated exclusively by a private mesh VPN terminating on the Mac mini.

```mermaid
flowchart LR
  subgraph Devices["Isolated IoT VLAN"]
    RING["Ring Alarm & Cameras"]
    HVAC["Thermostat & Room Sensors"]
    LIGHTS["Lights, Switches & Plugs"]
    AUDIO["Sonos / AirPlay Speakers"]
    APPL["Washer & Dryer"]
  end

  subgraph MacMini["Dedicated Mac mini (Trusted LAN)"]
    subgraph VM["Home Assistant OS VM (UTM / VMware Fusion)"]
      HA["Home Assistant Core + Supervisor<br/>(homeassistant.local:8123)"]
    end

    subgraph AutoUser["Dedicated macOS Automation User (launchd)"]
      BFF["FastAPI BFF + Static SPA<br/>(127.0.0.1:8420)"]
      DB[("SQLite Telemetry<br/>(data/dashboard.db)")]
      SIM["Demo Home Simulator<br/>(DASHBOARD_MODE=demo)"]
    end

    VPN["Private Mesh VPN<br/>(Tailscale Serve / WireGuard)"]
  end

  subgraph OptionalCloud["Optional Read-Only Enrichment"]
    RS["ring-summarizer<br/>(HTTPS Read-Only Feed)"]
  end

  subgraph Clients["Authorized Household Devices"]
    PHONE["Phone"]
    LAPTOP["Laptop"]
    TABLET["Wall Tablet (Kiosk)"]
  end

  Devices <-->|"Local LAN / VLAN Allowlist"| HA
  HA <-->|"Local WebSocket + REST<br/>(Server-side HA_TOKEN)"| BFF
  SIM -.->|"When DASHBOARD_MODE=demo"| BFF
  BFF <--> DB
  RS -.->|"Optional HTTPS Poll"| BFF
  BFF <-->|"Loopback 127.0.0.1:8420"| VPN
  VPN <-->|"Encrypted Mesh Tunnel<br/>(Zero Public Port Forwards)"| PHONE
  VPN <-->|"Encrypted Mesh Tunnel"| LAPTOP
  VPN <-->|"Encrypted Mesh Tunnel / Local LAN"| TABLET
```

### Why a FastAPI BFF Between Browser and Home Assistant?

1. **Credential isolation**: Home Assistant Long-Lived Access Tokens (`HA_TOKEN`) grant broad control over physical security and home state. Keeping the token strictly inside the Mac mini BFF ensures it is never shipped to the browser, stored in `localStorage`, or exposed in DevTools.
2. **Domain normalization**: Raw Home Assistant entities vary widely across vendors (e.g., Ring-MQTT vs. native Ring, Sonos vs. Music Assistant, smart plugs vs. native washer integrations). The BFF normalizes them into one strongly typed schema (`DashboardSnapshot`).
3. **Server-side policy enforcement**: PIN verification, two-step confirmation checks, origin allowlisting, and audit logging happen on the server before any HA service call is dispatched.
4. **Zero-dependency Demo Mode**: The exact same UI and API contract run against an in-process live simulator (`DASHBOARD_MODE=demo`), enabling rapid UI development, automated tests, and safe public demos without exposing real home data.

---

## 2. Security Threat Model & Controls

Aligned with Issue #1 (Mac mini host hardening) and Issue #2 (application-layer guards), the system is built on defense-in-depth assuming that any IoT device may be untrusted and that a wall tablet may be touched by guests or children.

| Threat / Attack Vector | Control Implemented |
| :--- | :--- |
| **Internet scanning & credential stuffing against home server** | **Zero inbound router port forwards.** The FastAPI server binds strictly to `127.0.0.1:8420`. Remote access requires membership in the household private mesh VPN (Tailscale Serve or WireGuard). |
| **HA token exfiltration from browser or frontend bundle** | **Server-side token custody.** `HA_TOKEN` and `RING_SUMMARIZER_TOKEN` are read exclusively by the Python backend from `.env` (gitignored) and never serialized into API responses or frontend assets. |
| **Accidental or unauthorized physical security actions** | **PIN & confirmation guards.** Sensitive actions (Ring Alarm disarm, smart lock unlock, garage cover open) require explicit confirmation and/or a PIN verified server-side against `SECURITY_PIN_SHA256` (constant-time digest comparison). |
| **Privilege escalation on the Mac mini host** | **macOS user separation.** The dashboard `launchd` LaunchAgent runs under a dedicated, non-admin automation user (`dashboard`), isolated from the admin user used for macOS maintenance and Apple ID/Keychain administration. |
| **Cross-Site WebSocket Hijacking (CSWSH) / CSRF** | **WebSocket & CORS origin validation.** Incoming HTTP and `/ws` connections are validated against `DASHBOARD_ALLOWED_ORIGINS` (defaulting to loopback origins plus any configured tailnet HTTPS origin). |
| **Lateral movement from compromised IoT devices** | **Network segmentation.** IoT devices live on an isolated IoT VLAN; firewall rules allow the Mac mini / HA OS VM to initiate connections into the IoT VLAN while blocking IoT-initiated traffic into the trusted LAN. |
| **Accidental secret leakage to GitHub** | **Zero committed secrets.** `.gitignore` blocks `.env`, `.env.local`, `config/home.yaml`, and `data/*.db`. Only `.env.example` and `config/home.example.yaml` are tracked in Git. |

---

## 3. Entity Normalization & Dual-Mode Architecture

Both modes expose the identical REST + WebSocket contract defined in `backend/models.py` (mirrored in `frontend/src/types/dashboard.ts`).

### Typed Domain Model (`DashboardSnapshot`)

Every state push over `/ws` and every `GET /api/snapshot` response delivers a complete, validated `DashboardSnapshot` covering all 8 household domains:

1. **Overview / Rooms (`RoomSummary`, `DashboardAlert`, `ActivityEvent`)**: Per-room rollups (temperature, humidity, lights on/total, occupancy, media playing), active alerts, and recent audit events.
2. **Security (`SecuritySystem`)**: Ring Alarm state (`disarmed`, `armed_home`, `armed_away`, `arming`, `pending`, `triggered`), contact/motion/smoke/flood sensors, camera status, and optional `ring-summarizer` event summaries.
3. **Climate (`ClimateState`)**: Thermostats (current/target temps, HVAC mode/action, presets, fan mode, 24h history) and room climate sensors.
4. **Lights & Scenes (`LightEntity`, `SceneEntity`)**: Dimmable and tunable-white fixtures grouped by room, plus whole-home/room scenes.
5. **Multi-Room Media (`MediaPlayer`)**: Playback state, artwork, volume/mute, source selection, and speaker grouping (`group_leader_id`, `group_members`) across Sonos, AirPlay, Music Assistant, and Chromecast.
6. **Appliances (`Appliance`)**: Washer, dryer, and dishwasher cycle phase, progress percentage, remaining minutes, door state, and live wattage.
7. **Network & Host (`NetworkStatus`, `HostHealth`)**: WAN probes (`WAN_PROBE_HOSTS`), latency/jitter/packet loss history, ISP throughput, and Mac mini CPU/memory/disk/HA latency/mesh VPN status.
8. **IoT Watchdog (`IoTDevice`)**: Locks, covers, plugs, switches, sensors, and presence entities with battery percentage, online status, `requires_confirm` flags, and `last_seen` timestamps.

### Dual-Mode Backend Switching

| Aspect | `DASHBOARD_MODE=demo` (Default) | `DASHBOARD_MODE=ha` (Production) |
| :--- | :--- | :--- |
| **State Source** | In-process `HomeSimulator` with realistic rooms, live ticks, appliance progress, and 24h trends | Live Home Assistant WebSocket (`ws://.../api/websocket`) + REST service calls |
| **Entity Mapping** | Built-in demo household fixtures | Local `config/home.yaml` mapping HA `entity_id`s to rooms, roles, and guard flags |
| **Command Execution** | Mutates simulator state immediately and broadcasts updated snapshot over `/ws` | Validates PIN/confirmation, calls HA `/api/services/...`, and streams resulting HA state_changed events |
| **Network Probes** | Simulated WAN metrics + real optional loopback/probe telemetry | Real TCP latency probes against `WAN_PROBE_HOSTS` + Mac mini host metrics |
| **Persistence** | Local SQLite (`data/dashboard.db`) for history & activity log | Local SQLite (`data/dashboard.db`) for 24h telemetry rollups & command audit log |

---

## 4. Competitor UX Synthesis

During Issue #2 discovery, we evaluated six leading home dashboard ecosystems and synthesized their strongest patterns while avoiding their common pitfalls on wall tablets and phones.

| Platform | Strengths | Limitations for This Use Case | What Cardoni Home Dashboard Adopts |
| :--- | :--- | :--- | :--- |
| **HA Sections (Native)** | First-party grid layout, drag-and-drop editing, instant access to every HA entity. | Still exposes raw HA chrome, requires HA auth in browser, and needs heavy custom YAML for cohesive multi-domain kiosks. | Responsive grid rhythm, clean section hierarchy, and room-first grouping. |
| **Mushroom Cards** | Crisp, minimalist pill chips, clear active/inactive color coding, thumb-friendly touch targets. | Card-by-card YAML maintenance grows brittle; inconsistent controls across custom integrations. | High-contrast status chips, soft semantic accents, and compact one-tap room/device tiles. |
| **Bubble Card** | Fluid pop-up drawers and compact horizontal sliders that keep the main overview uncluttered. | Heavy client-side CSS/JS overhead on older wall tablets; complex pop-up wiring. | Progressive disclosure—clean overview cards that expand into focused room/control sheets. |
| **Dwains Dashboard Next** | Auto-generated area views and zero-config entity discovery out of the box. | Opinionated layout is hard to tailor for custom domains like Ring summaries, WAN probes, and Mac mini health. | Area-centric navigation paired with dedicated domain tabs for deep control. |
| **MagicMirror²** | Purpose-built for ambient glanceability from across the room (clock, weather, status). | Primarily read-only; awkward for rich interactive controls like speaker grouping or PIN-guarded disarming. | Dedicated **Kiosk / Overview** mode with large typography, glanceable alerts, and ambient status strips. |
| **Homepage (gethomepage)** | Dense, fast service/host monitoring widgets (CPU, disk, latency, uptime) with clean YAML config. | Focused on homelab infrastructure rather than physical home automation or tactile controls. | Dedicated **Internet & Host Monitoring** view with WAN latency sparklines, probe targets, and Mac mini health metrics. |
