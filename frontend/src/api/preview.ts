/**
 * Vercel showcase only. This tab owns its own synthetic home. No API client,
 * device credentials, browser persistence, external images, or network calls.
 */
import seed from "./preview.json";
import type {
  ActivityEvent,
  Appliance,
  CommandResult,
  DashboardSnapshot,
  MediaPlayer,
} from "../types/dashboard";
import type { LightCommandPayload, MediaCommandPayload, ThermostatCommandPayload } from "./client";

const started = Date.now();
const shift = started - Date.parse(seed.generated_at);
const iso = (time = Date.now()) => new Date(time).toISOString();

// The fixture comes solely from HomeSimulator.snapshot(), with artwork URLs
// removed, synthetic names and a fixed epoch. Rebase timestamps at page load.
const home: DashboardSnapshot = JSON.parse(JSON.stringify(seed), (_, value) =>
  typeof value === "string" && /^\d{4}-\d\d-\d\dT/.test(value) ? iso(Date.parse(value) + shift) : value,
);
home.network.jitter_history = home.network.latency_history.slice(1).map(({ timestamp, value }, index) => ({
  timestamp,
  value: Math.round(Math.abs(value - home.network.latency_history[index].value) * 10) / 10,
}));
home.network.packet_loss_history = home.network.latency_history.map(({ timestamp }) => ({
  timestamp,
  value: 0,
}));

function find<T extends { id: string }>(items: T[], id: string): T {
  const match = items.find((item) => item.id === id);
  if (!match) throw new Error("This device is unavailable.");
  return match;
}

let sequence = 0;
function event(domain: ActivityEvent["domain"], title: string, detail: string): CommandResult {
  home.recent_events.unshift({
    id: "change_" + ++sequence,
    timestamp: iso(),
    severity: "info",
    actor: "Demo",
    domain,
    title,
    detail,
  });
  home.recent_events.length = Math.min(25, home.recent_events.length);
  return { ok: true, message: title };
}

function lights(ids: string[], cmd: LightCommandPayload) {
  for (const id of ids) {
    const light = find(home.lights, id);
    if (cmd.rgb_color && (!light.supports_color || cmd.color_temp_k != null)) {
      throw new Error("Choose a supported color mode.");
    }
    light.is_on = cmd.is_on ?? cmd.brightness_pct !== 0;
    if (cmd.brightness_pct != null) light.brightness_pct = cmd.brightness_pct;
    if (light.is_on && !light.brightness_pct) light.brightness_pct = 100;
    if (cmd.color_temp_k != null) {
      light.color_temp_k = cmd.color_temp_k;
      light.rgb_color = null;
    }
    if (cmd.rgb_color) {
      light.rgb_color = cmd.rgb_color;
      light.color_temp_k = null;
    }
    light.power_w = light.is_on ? Math.round(light.brightness_pct * 1.5) / 10 : 0;
  }
}

function scene(id: string) {
  const selected = find(home.scenes, id);
  lights(
    home.lights.map((l) => l.id),
    { is_on: false },
  );
  const set = (ids: string[], brightness_pct: number, color_temp_k: number) =>
    lights(ids, { is_on: true, brightness_pct, color_temp_k });
  if (id === "scene_movie_night") {
    set(["light_living_lamp"], 25, 2400);
    set(["light_living_overhead"], 12, 2400);
  } else if (id === "scene_goodnight") {
    set(["light_bedroom_nightstand"], 18, 2200);
  } else if (id !== "scene_all_off") {
    const morning = id === "scene_morning_energize";
    const rooms = ["living_room", "kitchen", "entryway"];
    if (morning) rooms.push("home_office");
    set(
      home.lights.filter((l) => rooms.includes(l.room_id)).map((l) => l.id),
      morning ? 92 : 70,
      morning ? 4800 : 2700,
    );
  }
  return event("lights", selected.name, selected.description);
}

function climate(id: string, cmd: ThermostatCommandPayload) {
  const zone = find(home.climate.thermostats, id);
  if (cmd.hvac_mode) zone.hvac_mode = cmd.hvac_mode;
  if (cmd.fan_mode) zone.fan_mode = cmd.fan_mode;
  if (cmd.preset_mode) {
    zone.preset_mode = cmd.preset_mode;
    const targets = new Map([
      ["home", 70],
      ["sleep", 68],
      ["eco", 67],
      ["away", 65],
    ]);
    zone.target_temp_f = targets.get(cmd.preset_mode) ?? zone.target_temp_f;
  }
  if (cmd.target_temp_f != null) zone.target_temp_f = cmd.target_temp_f;
  const mode = zone.hvac_mode ?? "off";
  const target = zone.target_temp_f ?? 70;
  const diff = target - (zone.current_temp_f ?? target);
  const auto = mode === "heat_cool" || mode === "auto";
  zone.hvac_action =
    mode === "off"
      ? "off"
      : mode === "fan_only"
        ? "fan"
        : diff > 0.5 && (auto || mode === "heat")
          ? "heating"
          : diff < -0.5 && (auto || mode === "cool")
            ? "cooling"
            : "idle";
  return event("climate", zone.name + " updated", target + "°F · " + mode.replace("_", " / "));
}

const playlist = [
  ["Midnight City (Acoustic Sessions)", "M83", "Hurry Up, We're Dreaming", 244],
  ["Golden Hour", "Khruangbin & Leon Bridges", "Texas Sun", 252],
  ["Sunset Lover", "Petit Biscuit", "Presence", 238],
  ["Electric Feel", "MGMT", "Oracular Spectacular", 229],
] as const;

function cue(player: MediaPlayer, step: number) {
  const current = playlist.findIndex(([title]) => title === player.media_title);
  const index = (Math.max(current, 0) + step + playlist.length) % playlist.length;
  [player.media_title, player.media_artist, player.media_album, player.media_duration_s] = playlist[index];
  player.media_position_s = 0;
  player.state = "playing";
}

function sync(leader: MediaPlayer) {
  for (const id of leader.group_members) {
    if (id === leader.id) continue;
    const member = find(home.media_players, id);
    member.state = leader.state;
    member.source = leader.source;
    member.media_title = leader.media_title;
    member.media_artist = leader.media_artist;
    member.media_album = leader.media_album;
    member.media_position_s = leader.media_position_s;
    member.media_duration_s = leader.media_duration_s;
  }
}

function group(leaderId: string, ids: string[]) {
  const leader = find(home.media_players, leaderId);
  const selected = [...new Set([leaderId, ...ids])];
  for (const id of selected) find(home.media_players, id);
  for (const player of home.media_players) {
    const joining = selected.includes(player.id);
    const members = joining ? selected : player.group_members.filter((id) => !selected.includes(id));
    if (!joining && player.group_leader_id === leader.id) player.state = "idle";
    player.group_leader_id = members.length > 1 ? members[0] : null;
    player.group_members = members.length > 1 ? members : [];
  }
  sync(leader);
  return event(
    "media",
    selected.length > 1 ? selected.length + " speakers grouped" : "Group separated",
    leader.name,
  );
}

function media(id: string, cmd: MediaCommandPayload) {
  const player = find(home.media_players, id);
  const leader = find(home.media_players, player.group_leader_id || id);
  const action = cmd.action;
  if (action === "set_volume" && cmd.volume_pct != null) {
    player.volume_pct = cmd.volume_pct;
    player.is_muted = false;
  } else if (action === "mute" || action === "unmute") {
    player.is_muted = action === "mute";
  } else if (action === "select_source" && cmd.source && leader.source_list.includes(cmd.source)) {
    leader.source = cmd.source;
  } else if (action === "next" || action === "previous") {
    cue(leader, action === "next" ? 1 : -1);
  } else if (action === "pause" || (action === "toggle" && leader.state === "playing")) {
    leader.state = "paused";
  } else if (action === "play" || action === "toggle") {
    if (!leader.media_title) cue(leader, 0);
    leader.state = "playing";
  } else {
    throw new Error("Playback action unavailable.");
  }
  sync(leader);
  return event("media", player.name + " updated", action.replace("_", " "));
}

const laundryClock = new Map<string, number>();
function laundry(id: string, action: string) {
  const app = find(home.appliances, id);
  if (action === "start" || (action === "resume" && app.status === "paused")) {
    if (action === "start") {
      app.remaining_minutes = 50;
      app.progress_pct = 0;
      app.phase = app.phases[0];
    }
    app.status = "running";
    app.completed_at = null;
    app.power_w = app.appliance_type === "washer" ? 420 : 2200;
    laundryClock.set(id, Date.now());
  } else if (action === "pause" && app.status === "running") {
    app.status = "paused";
    app.power_w = 5;
  } else if (action === "acknowledge" || action === "reset") {
    app.status = "idle";
    app.remaining_minutes = app.progress_pct = 0;
    app.phase = app.completed_at = null;
    app.power_w = 1.5;
  } else {
    throw new Error("Cycle action unavailable.");
  }
  home.alerts = home.alerts.filter((alert) => alert.id !== "alert_app_done_" + id);
  return event("appliances", app.name + " · " + app.status, app.cycle_name || "Cycle updated");
}

function advanceCycle(app: Appliance, now: number) {
  if (app.status !== "running") return;
  const from = laundryClock.get(app.id) ?? started;
  const minutes = Math.floor((now - from) / 60000);
  if (minutes < 1) return;
  laundryClock.set(app.id, from + minutes * 60000);
  app.remaining_minutes = Math.max(0, (app.remaining_minutes ?? 0) - minutes);
  app.progress_pct = 100 - app.remaining_minutes * 2;
  app.phase = app.phases[Math.floor((app.progress_pct * (app.phases.length - 1)) / 100)];
  if (app.remaining_minutes === 0) {
    app.status = "done";
    app.completed_at = iso(now);
    app.power_w = 1.5;
    const title = app.name + " cycle complete";
    const message = "Ready to unload.";
    home.alerts.unshift({
      id: "alert_app_done_" + app.id,
      domain: "appliances",
      severity: "info",
      title,
      message,
    });
    event("appliances", title, message);
  }
}

function network(speedTest: boolean) {
  const network = home.network;
  const sample = (base: number) => +(base + Math.random() * 2).toFixed(1);
  network.latency_ms = sample(7);
  network.jitter_ms = sample(0.5);
  network.probes.forEach((probe, i) => {
    probe.latency_ms = sample(i === 2 ? 1 : 7);
  });
  const timestamp = iso();
  network.latency_history.push({ timestamp, value: network.latency_ms });
  network.latency_history.shift();
  network.jitter_history?.push({ timestamp, value: network.jitter_ms });
  network.jitter_history?.shift();
  network.packet_loss_history?.push({ timestamp, value: network.packet_loss_pct ?? 0 });
  network.packet_loss_history?.shift();
  if (speedTest) {
    network.download_mbps = sample(931);
    network.upload_mbps = sample(882);
    network.last_speedtest = iso();
  }
  return event(
    "network",
    speedTest ? "Simulated speed test complete" : "Simulated probe complete",
    network.latency_ms + " ms",
  );
}

let lastTick = started;
function advance() {
  const now = Date.now();
  const elapsed = Math.floor((now - lastTick) / 1000);
  if (elapsed < 1) return;
  lastTick += elapsed * 1000;
  if (home.host.uptime_seconds != null) home.host.uptime_seconds += elapsed;
  for (const player of home.media_players) {
    if (player.state !== "playing" || player.media_position_s == null) continue;
    player.media_position_s += elapsed;
    if (player.media_duration_s && player.media_position_s >= player.media_duration_s) cue(player, 1);
  }
  home.appliances.forEach((app) => advanceCycle(app, now));
}

function requirePin(request: { pin?: string; confirmed?: boolean }) {
  if (request.pin !== "1234" || request.confirmed !== true)
    throw new Error("Confirm with the demo PIN 1234.");
}

export async function previewRequest(
  path: string,
  init?: RequestInit,
): Promise<DashboardSnapshot | CommandResult> {
  advance();
  if (path === "/api/snapshot" && (!init?.method || init.method === "GET")) {
    home.generated_at = iso();
    for (const room of home.rooms) {
      room.lights_on = home.lights.filter((l) => l.room_id === room.id && l.is_on).length;
      room.media_playing = home.media_players.some((p) => p.room_id === room.id && p.state === "playing");
    }
    return JSON.parse(JSON.stringify(home));
  }
  if (!path.startsWith("/api/") || init?.method !== "POST") throw new Error("Demo action unavailable.");
  const cmd = typeof init.body === "string" ? JSON.parse(init.body) : {};
  const [, , type, id, detail] = path.split("/").map(decodeURIComponent);
  switch (type) {
    case "security": {
      if (cmd.action === "disarm") requirePin(cmd);
      else if (!["arm_home", "arm_away"].includes(cmd.action)) throw new Error("Unknown alarm action.");
      const state =
        cmd.action === "disarm" ? "disarmed" : cmd.action === "arm_home" ? "armed_home" : "armed_away";
      home.security.state = state;
      home.security.last_changed = iso();
      home.security.changed_by = "Demo";
      return event("security", "Alarm " + state.replace("_", " "), "Updated in this preview.");
    }
    case "climate":
      return climate(detail, cmd);
    case "lights": {
      if (id === "all-off") {
        lights(
          home.lights.map((l) => l.id),
          { is_on: false },
        );
        return event("lights", "All lights off", "Every room");
      }
      lights([id], cmd);
      const light = find(home.lights, id);
      return event(
        "lights",
        light.name + (light.is_on ? " on" : " off"),
        light.is_on ? light.brightness_pct + "%" : "Off",
      );
    }
    case "rooms": {
      const room = find(home.rooms, id);
      lights(
        home.lights.filter((l) => l.room_id === id).map((l) => l.id),
        cmd,
      );
      return event("lights", room.name + " lights " + (cmd.is_on ? "on" : "off"), "Room updated");
    }
    case "scenes":
      return scene(id);
    case "media":
      return id === "group" ? group(cmd.leader_id, cmd.member_ids) : media(id, cmd);
    case "appliances":
      return laundry(id, cmd.action);
    case "network":
      return network(id === "speedtest");
    case "devices": {
      const device = find(home.devices, id);
      const action = cmd.action;
      if (!device.online) throw new Error("Device offline.");
      if (action === "unlock" || action === "open") requirePin(cmd);
      if (device.category === "lock" && ["lock", "unlock"].includes(action)) device.state = action + "ed";
      else if (device.category === "cover" && ["open", "close"].includes(action))
        device.state = action === "open" ? "open" : "closed";
      else if (device.category === "plug" && ["turn_on", "turn_off", "toggle"].includes(action)) {
        const on = action === "toggle" ? device.state === "off" : action === "turn_on";
        device.state = on ? "on" : "off";
        device.power_w = on ? find(seed.devices, id).power_w || 15 : 0;
      } else throw new Error("Control unavailable.");
      device.last_seen = iso();
      return event("devices", device.name + " " + device.state, "Updated in this preview.");
    }
    default:
      throw new Error("Demo action unavailable.");
  }
}
