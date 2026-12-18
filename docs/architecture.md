# Dashboard architecture and trust boundaries

## Three runtimes

| Target | Data and controls | Persistence |
| --- | --- | --- |
| Public Vercel build | Vite showcase bundle with a synthetic fixture and browser-side simulator. No Python service. CSP denies outbound connections. | Per-tab memory |
| Local demo | The same React interface uses the FastAPI simulator, without real host telemetry, probes, camera images or Ring calls. | Process memory |
| Private live mode | FastAPI serves the built client, authenticates the browser and connects to Home Assistant from the private host. | Owner-only environment and mapping files, local telemetry and Home Assistant volume |

The live client receives a normalized snapshot from `GET /api/snapshot` and updates from `/ws`. Home Assistant state changes are filtered against the mapping and coalesced before broadcasting. A fallback request refreshes a disconnected display. Commands wait for an acknowledgement and are never automatically repeated on a timeout. Confirm ambiguous outcomes at the device.

The backend cannot start on Vercel. The static deployment output is separate from the private SPA. Build the public variant with `make public-demo`. Inspect the actual deployment after each release, including older deployment URLs. Changes in this repository have no effect on previously deployed versions until released.

## Authentication and transport

1. Use a dedicated Home Assistant account. The setup wizard uses a random IPv4 loopback callback with state and PKCE. Home Assistant issues the token after review. Revoking the temporary OAuth session does not revoke the dashboard token. Revoke it separately under Profile → Security.
2. The live dashboard uses a local password. The server verifies a salted scrypt hash, creates a random opaque HttpOnly, SameSite=Strict cookie and keeps at most 12 sessions in memory for eight hours each. Sign out explicitly with the lock button. A single worker owns sessions, failed attempt counters and live state. Restarting it invalidates sessions and resets the counters.
3. HTTP is limited to loopback origins. HTTPS cookies use Secure and the __Host- prefix. Restrict reverse proxy access to trusted private clients and preserve Host, Origin and scheme. Do not add wildcard origins. Cookies share a host across ports, so use a dedicated host name and keep untrusted local services off the dashboard host.
4. The server requires an exact trusted origin, JSON and the dashboard request header on live changes. WebSockets need a trusted origin and a current session, rechecked before broadcasts. HTTP responses use no-store and anti-framing headers. No code can secure a compromised endpoint, local account, browser extension, upstream provider or unattended signed-in tablet.
5. Protected actions include disarm, unlock, opening covers, live scenes, appliance starts and resumes and explicitly guarded switches. The dashboard PIN is separate from HA_ALARM_CODE. The PIN shares the same browser session and is not independent multifactor authentication. Disable unused controls by removing their mappings.

## Data flow and retention

Only the reviewed mapping is presented. Hue room lights are treated as groups. A zone under `light_zones` supplies membership only. The room control route accepts a `zone:light.<id>` selection and intersects that zone with currently mapped, reachable individual lights. It never targets a group entity. Access to a Home Assistant token can extend beyond it. Use HTTPS for Home Assistant or Ring Summarizer unless on loopback. Ring and ThinQ may depend on vendor accounts and internet access. Network monitoring sends TCP connection checks to configured WAN_PROBE_HOSTS. Set it empty to opt out. Uptime is the proportion of successful checks in the past day. Loss reflects failed TCP connections. It does not measure individual dropped IP packets or time when the dashboard was stopped.

Jitter is the mean absolute change between successive latency readings less than a minute apart. Bandwidth tests require authenticated confirmation of the selected provider. The live service permits one attempt per five minutes. It prefers a mapped Home Assistant sensor. Only when no sensor is configured can it offer the optional macOS tool, with fixed arguments, a 30-second timeout and no inherited credentials. It stores the paired throughput readings and timestamp and discards the raw tool output.

Private SQLite metrics are pruned after two days and command history after 30 days on each background health check. The DB and its sidecars, mapping backups, logs, Docker volumes and OS backups may contain sensitive metadata. Keep disk encryption enabled and limit file access. Images are requested on demand through the authenticated camera endpoint, bounded and returned without an upstream token or URL. The dashboard does not archive camera images.

Optional Ring Summarizer accepts an HTTPS or loopback base URL. The server requests the local date under `/api/reports/YYYY-MM-DD` with bearer authorization. A full endpoint can also supply a JSON event list. Local dates follow the host timezone. Set RING_SUMMARIZER_TOKEN only on the private host.
