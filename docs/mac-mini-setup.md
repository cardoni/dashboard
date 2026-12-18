# Mac Mini Production Setup Runbook

For a local Docker Desktop installation on this Mac follow [Live setup](live-setup.md). This alternative runbook covers deploying **Cardoni Home Dashboard** on a dedicated **Mac mini** running Home Assistant OS in a local VM, isolated behind an IoT VLAN and accessed remotely only over a private mesh VPN.

---

## 1. Dedicated macOS User Separation

Never run always-on automation services under your primary macOS administrator account or an account signed into personal iCloud/Keychain secrets.

1. **Create two accounts** in **System Settings → Users & Groups**:
   - **Admin account** (e.g., `admin`): Used only for macOS updates, Homebrew upgrades, and system maintenance.
   - **Automation account** (e.g., `dashboard`, **Standard** non-admin user): Owns the dashboard repo, Python virtualenv, `.env` secrets, SQLite database, and `launchd` LaunchAgent.
2. **Harden the host for 24/7 headless operation** (from the admin account):
   ```bash
   # Prevent system sleep, enable auto-restart after power failure, keep network awake
   sudo pmset -a sleep 0 displaysleep 10 disksleep 0 autorestart 1 womp 1
   ```
3. **Enable macOS Firewall** in **System Settings → Network → Firewall** and enable **FileVault** for full-disk encryption.
4. **Install base developer tooling** (from admin, available system-wide via Homebrew):
   ```bash
   xcode-select --install
   brew install python@3.12 node git
   ```

---

## 2. Running Home Assistant OS in a VM on macOS

Per the official Home Assistant macOS installation guide, running **Home Assistant OS (HA OS)** inside a VM is strongly recommended over Docker Desktop or Python Core on macOS because it provides the full **Supervisor**, one-click **Add-ons** (e.g., Ring-MQTT, Music Assistant, Matter Server), automated backups, and direct USB passthrough for Zigbee/Thread coordinators.

### Option A: UTM (Recommended for Apple Silicon)

1. Install **UTM** (`brew install --cask utm`) and download the official **HA OS ARM64 (`haos_generic-aarch64-*.qcow2.xz`)** image from [home-assistant.io/installation/macos](https://www.home-assistant.io/installation/macos).
2. Decompress the image (`unxz haos_generic-aarch64-*.qcow2.xz`).
3. Create a new **Virtualize → Linux** VM in UTM:
   - **CPU / RAM**: 2+ cores, 4 GB RAM minimum.
   - **Boot**: Enable **UEFI Boot**, import the `.qcow2` disk as VirtIO.
   - **Network**: Set to **Bridged (Advanced)** on the Mac mini's Ethernet interface so HA OS receives its own LAN IP and mDNS (`homeassistant.local:8123`).
   - **USB**: Pass through any Zigbee/Z-Wave/Thread USB stick if used.
4. Boot the VM and verify the VM via a trusted HTTPS endpoint is reachable from the Mac mini.

### Option B: VMware Fusion (Free for Personal Use)

1. Download the official HA OS `.vmdk` image (ARM64 for Apple Silicon, x86-64 for Intel).
2. Create a custom Linux 64-bit VM with UEFI firmware, 2+ vCPUs, 4 GB RAM, and **Bridged Networking (Autodetect / Ethernet)**.
3. Attach the `.vmdk` as the primary disk, boot, and assign a static DHCP lease on your router.

### Configure trusted HTTPS

For a separate VM, expose a private HTTPS origin with a certificate trusted by the Mac before using the setup wizard. Plain HTTP is accepted only on the same host over loopback.

---

## 3. Isolated Home Network & VLAN Allowlist Checklist

Keep untrusted IoT hardware off your trusted LAN while still letting Home Assistant and the Mac mini discover and control local devices.

- [ ] **Create a dedicated IoT VLAN** (e.g., VLAN 30, `10.0.30.0/24`) for smart plugs, lights, appliances, Ring base station, and thermostats.
- [ ] **Assign static DHCP leases** for the Mac mini (`Trusted LAN`), the HA OS VM (`Trusted LAN` or dual-homed management interface), and key local hubs (Sonos, Lutron, Apple TV).
- [ ] **Firewall: Allow Trusted/HA → IoT VLAN** (new & established sessions).
- [ ] **Firewall: Allow IoT → Trusted/HA ONLY for Established/Related** return traffic.
- [ ] **Firewall: Block IoT → Trusted LAN** new connections and block IoT access to router management interfaces (SSH/HTTPS).
- [ ] **Enable mDNS / Avahi reflection** between Trusted LAN and IoT VLAN if AirPlay, Sonos, or HomeKit devices reside on the IoT VLAN.
- [ ] **Verify zero inbound WAN port forwards** on your router (no port 80, 443, 8123, or 8420 forwarded from the internet).

---

## 4. Installing the Dashboard via `launchd` (`127.0.0.1:8420`)

Switch to the dedicated non-admin `dashboard` user for all steps below.

### 4.1 Clone, Build, and Configure

```bash
mkdir -p ~/code ~/Library/Logs/cardoni-dashboard
cd ~/code
git clone <your-repo-url> dashboard
cd dashboard

# Install Python .venv, frontend dependencies
make setup

# Build the production React bundle (served by FastAPI)
make build
```

Authorize the dashboard using [Live setup](live-setup.md). Run `make connect` in a private terminal and `make check-home` to check the saved mapping.

### 4.2 Install and Start the `launchd` LaunchAgent

1. Copy the template plist to the automation user's `LaunchAgents` directory:
   ```bash
   mkdir -p ~/Library/LaunchAgents
   cp ops/com.cardoni.dashboard.plist ~/Library/LaunchAgents/com.cardoni.dashboard.plist
   ```
2. If your automation username is not `dashboard`, update every `/Users/dashboard` path inside `~/Library/LaunchAgents/com.cardoni.dashboard.plist` (`launchd` does not expand `~`).
3. Bootstrap and start the service:
   ```bash
   launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.cardoni.dashboard.plist
   launchctl kickstart -k gui/$(id -u)/com.cardoni.dashboard
   ```
4. Verify it is bound **only** to loopback and healthy:
   ```bash
   lsof -nP -iTCP:8420 -sTCP:LISTEN
   # Expect HTTP 401 until you sign in.
   curl -i http://127.0.0.1:8420/api/health
   tail -n 20 ~/Library/Logs/cardoni-dashboard/stdout.log
   ```

To restart after pulling updates (`git pull && make build`):

```bash
launchctl kickstart -k gui/$(id -u)/com.cardoni.dashboard
```

---

## 5. Private Mesh VPN Access (Zero Public Port Forwards)

Because the dashboard listens strictly on `127.0.0.1:8420`, expose it to your phone, laptop, and wall tablet over an encrypted mesh VPN.

### Option A: Tailscale Serve (Recommended)

Tailscale Serve proxies HTTPS traffic with automatic Let's Encrypt TLS certificates directly to `127.0.0.1:8420` and restricts access exclusively to devices on your tailnet (never the public internet—do **not** use `tailscale funnel`).

```bash
# Publish to your private tailnet over HTTPS
tailscale serve --bg http://127.0.0.1:8420

# Verify the tailnet URL (e.g., https://home-mac-mini.tail1234.ts.net)
tailscale serve status
```

Add your tailnet origin to `DASHBOARD_ALLOWED_ORIGINS` in `.env` so same-origin validation accepts your remote devices:

```dotenv
DASHBOARD_ALLOWED_ORIGINS=http://127.0.0.1:8420,http://localhost:8420,https://home-mac-mini.tail1234.ts.net
```

Then restart the LaunchAgent (`launchctl kickstart -k gui/$(id -u)/com.cardoni.dashboard`).

### Option B: Self-Hosted WireGuard

If you terminate WireGuard on your router (e.g., UniFi, OPNsense, pfSense) or on the Mac mini:

1. Bind a local reverse proxy (Caddy or Nginx) on the WireGuard interface IP only (never `0.0.0.0`), forwarding to `http://127.0.0.1:8420` with WebSocket upgrade headers (`Upgrade`, `Connection`).
2. Add the internal HTTPS origin to `DASHBOARD_ALLOWED_ORIGINS` in `.env`.

---

## 6. Security PIN Hash & Optional `ring-summarizer` Integration

### 6.1 Protect sensitive commands

Run `make pair` or `make connect` during initial setup. These commands create salted scrypt verifiers for the password and PIN in the owner-only `.env.live` file. Live mode ignores `DEMO_PIN` and old SHA-256 PINs. Without a scrypt PIN, sensitive commands remain disabled.

### 6.2 Connect Optional `ring-summarizer` (Read-Only)

If you run the companion `ring-summarizer` service to generate concise AI summaries of Ring camera motion events, add its base URL and read-only bearer token to `.env`:

```dotenv
RING_SUMMARIZER_URL=https://summaries.example.invalid
RING_SUMMARIZER_TOKEN=<read-only-api-token>
```

The backend polls `ring-summarizer` server-side and surfaces recent camera event summaries inside the **Security** domain without exposing the token to the browser. If these variables are left blank, the dashboard runs cleanly without external Ring summary enrichment.
