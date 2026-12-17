# Operations

The dashboard belongs on the dedicated Mac mini from the project notes: a single-purpose machine, not the daily computer. Bind it to `127.0.0.1`. Reach it through the private mesh VPN. Do not port-forward it and do not publish a public URL.

Home Assistant is not a native Mac app. Install Home Assistant OS in a virtual machine. Container installs omit the add-on store, which is where Ring and Music Assistant are easiest to run.

Keep the env file outside the repo, mode `600`, owned by the automation user. The dashboard user in Home Assistant should not be an owner account. Create a long-lived token for that user only.

## dashboard.yaml

Copy `dashboard.example.yaml` to `dashboard.yaml` (gitignored) and replace the demo entity ids.

- `internet.reachability` is a connectivity binary sensor, usually from the Ping integration against a public resolver such as `1.1.1.1`. Enable the latency, jitter, and packet-loss sensors in that integration if you want them on the network page.
- Speedtest.net provides download, upload, and ping. The dashboard button calls `homeassistant.update_entity` on those sensors. Speed tests saturate the link, so leave Home Assistant's interval hourly.
- `laundry` maps status, runtime, power, door, and finished time for the washer and the dryer. A native appliance integration or a power-based integration such as WashData both work, as long as the entities exist. An electric dryer usually must not sit on a 120 V smart plug; use a plug rated for the machine or a hardwired meter.
- `media.speakers` lists room players and group players. `media.televisions` keeps TVs off the music page. Music Assistant group players show up as ordinary media players. Speakers that support grouping can be joined from the music page with `media_player.join`.
- `buttons.allow` is empty unless a specific button entity should be pressable. `hide` drops noisy entities.

## Ring Alarm

The official Ring integration covers doorbells and cameras, not the alarm. Install the `ring-mqtt` add-on, with the Mosquitto broker, and complete Ring's two-factor login in the add-on web UI. The dashboard then sees an `alarm_control_panel` and contact sensors through MQTT discovery. Ring's password never goes in this repo or this app. Disarm asks for the code each time and does not store it.

Do not enable ring-mqtt panic switches for this dashboard. The UI has no panic control. Ring video still streams through Ring's cloud; this version does not show cameras.

## Speakers

Install Music Assistant if you want permanent multi-room groups across AirPlay, Sonos, Cast, or Snapcast. The dashboard does not browse a music library. It plays, pauses, sets volume, and joins players that Home Assistant reports as groupable.

## Network

Ping is the reachability check. Speedtest.net is the throughput check. The Tailscale integration can add mesh-node sensors later; map any of those ids in `dashboard.yaml` if you want them treated as the internet check. The network page also lists other `connectivity` binary sensors, which is where a printer or access point shows online or offline.

## What stays undecided

The Mac mini's hardware budget, and how the isolated LAN segment is built on the current router, are still open. This app does not change router configuration.
