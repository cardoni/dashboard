# Connect the dashboard to your home

Run this on the Mac that hosts the private dashboard. The public demo needs no accounts, camera access, or home credentials.

## 1. Pair devices in Home Assistant

If you already have Home Assistant, use its trusted HTTPS origin. For a new local installation with Docker Desktop running, use the project's container from the repository root.

```sh
docker compose up -d homeassistant
```

Open [Home Assistant on this Mac](http://127.0.0.1:8123) and complete account setup. The container publishes its port only on this Mac. Other hosts require HTTPS with a certificate trusted by the dashboard host. Keep ports 8123 and 8420 off the public internet.

In **Settings → Devices & services → Add integration**, pair the devices you want to manage.

| Integration | What to verify before continuing |
| --- | --- |
| [Philips Hue](https://www.home-assistant.io/integrations/hue/) | Pair the bridge. If discovery misses it, enter the bridge's local address and follow the link button prompt. Confirm individual lights and Hue scenes appear. Leave duplicate room lights and gradient segments disabled or hidden unless you want them listed. |
| [LG ThinQ](https://www.home-assistant.io/integrations/lg_thinq/) | Create the LG personal access token using the scopes listed in the integration guide. Enter it only in Home Assistant. Verify each washer and dryer has a current status sensor. Check for remaining time, total time, Remote Start and the operation mode selector on each model. The integration uses LG's cloud. |
| [Ring](https://www.home-assistant.io/integrations/ring/) | Sign in and complete Ring verification inside Home Assistant. Verify each camera’s Live View entity and motion event. The dashboard can show a frame from a recent recording. Live View opens the camera in Home Assistant on this Mac and may require a separate sign-in. For manual mappings set `provider: ring` on each camera and `live_view: true` only on verified Live View entities. A Ring camera integration alone does not supply an alarm panel. |
| [Sonos](https://www.home-assistant.io/integrations/sonos/) | If Docker misses discovery, set the private speaker addresses under `sonos.media_player.hosts` in Home Assistant’s configuration.yaml. Back up and validate the file before restarting Home Assistant. A bonded home theater appears as one controllable room. |
| [Google Cast](https://www.home-assistant.io/integrations/cast/) | Enter known device addresses if multicast discovery is unavailable. Confirm that each player appears in Home Assistant. Available commands can change with playback. Create Cast groups in Google Home. |

Assign areas to devices so the dashboard can group them by room. Verify the entities in **Developer tools → States**. Use a dedicated non-administrator Home Assistant account with access to the desired devices for dashboard login. Its token carries that account's Home Assistant permissions, which may exceed this dashboard's local allowlist.

## 2. Review dashboard access

From the repository root, after installing dependencies with `make setup`, open a private terminal. Keep tokens, passwords, PINs and terminal output out of chat and screen shares.

For the local container, **`make pair`** opens a one-time browser form. Sign in to Home Assistant, expand the device review, then set your dashboard password and PIN. This flow leaves laundry, locks, covers, alarm and outlets without physical controls. Lights, Hue scenes, climate and speakers are controllable. Save only if you recognize and want every listed entity.

### Advanced setup

Use **`make connect`** in place of `make pair` for a different Home Assistant origin, individual exclusions or optional physical controls. The equivalent Python command is

```sh
.venv/bin/python -m backend.setup_home
```

1. Press Enter for the local container. Otherwise type your trusted Home Assistant origin, including the port if needed. Supply no path, embedded credentials, or query string.
2. Sign in to Home Assistant in the browser on this Mac. The [authorization flow](https://developers.home-assistant.io/docs/auth_api/) uses PKCE and a temporary loopback callback. The browser returns a short-lived code. The terminal exchanges it and requests revocation of the temporary login when setup exits. If you use SSH or an older Home Assistant release, run with `--token` and paste a long-lived access token from **Profile → Security** at the hidden prompt.
3. Decide whether to include locks, covers, outlets, the alarm and Ring lights and supported LG controls in the proposal. The default skips these controls. Lights, Hue scenes, thermostats and speakers may still be controllable. Discovery reads states and registries without operating devices.
4. Review all proposed IDs. Pay special attention to cameras, physical controls, lights affected by **All off**, and scenes that change several devices. Type a comma-separated list of unwanted entity IDs to exclude them, then review again. Enter alone cancels. Type `SAVE` only when ready.
5. Choose a unique dashboard password of 15–256 characters. Add a separate 6–12 digit dashboard PIN for protected actions, including scenes. Terminal entry is hidden, even while typing. Omitting a PIN leaves these actions unavailable. This PIN is distinct from any code required by the alarm panel.

Browser setup creates a named Home Assistant token with a one-year lifetime after approval. Manual token mode uses the supplied token. Setup writes owner-only `.env.live` and `config/home.yaml` and refuses to overwrite either. Both must remain private. The token is stored in `.env.live` along with salted password and PIN verifiers. Check for older settings in `.env` and exported shell variables before starting, since process environment variables take precedence.

## 3. Verify the connection

```sh
.venv/bin/python -m backend.setup_home --check
make build
make run
```

Open [the private dashboard](http://127.0.0.1:8420) and sign in. The check reports missing and unavailable mapped entities. It cannot verify the physical behavior of devices. Compare the displayed status with Home Assistant, change one light from its usual switch, and watch for the update. Verify a camera preview and compare the next laundry cycle with the LG app. Avoid testing alarms, locks, garage doors or appliances when doing so would be unsafe.

## Changes and troubleshooting

- **Check bandwidth** from Network. If no Home Assistant speed sensor is mapped, a Mac with `networkQuality` offers a manual test using Apple’s service. It can briefly saturate the connection and consume significant data. Set `MACOS_SPEEDTEST=false` to disable the Mac option. Routine network checks never start bandwidth tests.

- **Preview without saving** with `.venv/bin/python -m backend.setup_home --preview`. This also works with `--token`.
- **Add read-only connections** from **Overview → Connections → Check for new devices**. Review the detected LG machines, Ring cameras and weather, choose **Add to home** and confirm with your dashboard PIN. The dashboard saves a private backup and reconnects automatically. This option uses the default local mapping. It does not grant physical controls.
- **Add other devices** after pairing them by running `make refresh-home`. Review the proposed additions and type `SAVE` to apply them. The original YAML, including comments, stays in a private `data/home-*.yaml` backup. Existing values remain in place. Remove unwanted or renamed IDs manually in `config/home.yaml`, check the new configuration and restart the dashboard.
- **Missing associations** can occur if the account cannot read a registry, an entity was renamed or sensors are ambiguous. Compare the local mapping with [the example](../config/home.example.yaml). Use the actual entity IDs. A door-lock sensor cannot tell whether a washer door is open. Map a real door sensor only. A camera's motion link can point to an `event` entity.
- **Unavailable appliance controls** may be model-dependent. Check for a matching `select` entity or explicitly mapped buttons before adding them. Enable remote start at the appliance as required by its instructions. A power switch is not a cycle start button.
- **Ring motion notifications** use Home Assistant event entities. If Ring push registration fails, for example with [PHONE_REGISTRATION_ERROR](https://github.com/home-assistant/core/issues/189254), the dashboard shows a delay notice and reads each camera's separate Last Activity sensor. A timestamp from polling may lag or omit intervening events. Only a motion category counts as motion. Older mappings can add `activity_entity` through `make refresh-home`. Check the Ring app directly for urgent alerts.
- **Rotate credentials** before expiration or immediately on suspected exposure. Create a replacement in Home Assistant under **Profile → Security**, update `HA_TOKEN` in the private `.env.live` file, restart the dashboard and revoke the previous token. If the token may have leaked, revoke it first.

## LG Start

For the native LG ThinQ integration, use `make refresh-home` and choose to review physical controls. Exclude any other controls you do not want before saving. The optional `operation_entity` must be the matching machine's operation mode selector with a literal `start` option. Check its relationship to the current state and Remote Start entities in Home Assistant. Power and Stop are never used as substitutes for cycle commands. Ambiguous shared units are omitted.

Enable Remote Start on the machine according to its instructions and verify that the correct load and cycle are ready. Start appears only when the current state is `initial` or `ready` and the Remote Start sensor is on. The server requires confirmation and a dashboard PIN, reads the states again and sends only the `start` option. A 30 second cooldown limits duplicate submissions. Verify ambiguous results at the machine. To disable Start, remove the selector from the appliance mapping and restart the private dashboard. Separate, explicitly configured buttons are supported for installations that supply them.
