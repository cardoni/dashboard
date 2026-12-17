# Architecture

One Node process serves the browser UI and holds the Home Assistant connection.

```
browser  --cookie session-->  dashboard on 127.0.0.1
dashboard --websocket + token-->  Home Assistant
Home Assistant  -->  lights, thermostat, speakers, Ring via ring-mqtt, laundry, ping
```

The browser never receives the Home Assistant token. Album art is proxied from the Home Assistant origin, and only from that origin. Entity attributes sent to the browser are an allowlist: names, levels, titles, and feature flags. Tokens, codes, scene action lists, and playlists stay on the server.

## Modes

Demo mode loads `fixtures/demo-home.json` and refuses to start if `HA_TOKEN` or `HA_URL` is set. Live mode requires a private Home Assistant URL, a token, and a dashboard password. Listening beyond loopback also requires `ALLOW_NON_LOOPBACK=1` and a password.

## Commands

The server accepts a fixed set of commands: lights, switches, fans, covers, climate, media transport and grouping, scenes, alarm arm and disarm, locks, allowlisted buttons, area and floor lights, and a speed-test refresh. Anything else, including scripts, shell commands, and panic controls, is rejected. Alarm and lock codes are redacted from logs and are not written back onto entities.

Home Assistant service calls are produced from those commands. Area lights use an area target. A floor fans out to the areas on that floor. The speed test calls `homeassistant.update_entity` only for the download, upload, and ping entities named in `dashboard.yaml`.

## State

The dashboard does not keep its own database. Live state comes from Home Assistant `get_states` plus the area, device, entity, and floor registries, then `state_changed`. Rooms are whatever areas and floors exist there. `dashboard.yaml` only assigns roles that Home Assistant cannot infer: which sensor is the internet, which entities are the washer and dryer, and which media players are speakers rather than a television.

Diagnostic and config entities are hidden unless a role mapping names them. Cameras, people, device trackers, scripts, and automations are not shown.

## Sessions

A household password, compared without a short-circuit on the hash, sets an HttpOnly `SameSite=Lax` cookie. Posts require a custom header so a foreign page cannot submit a form command. WebSocket upgrades and posts that carry an `Origin` must match the dashboard host.
