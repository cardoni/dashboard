import { domainOf } from "./features.js";
import type { Command, RawEntity, RawHome } from "./types.js";

function clone(home: RawHome): RawHome {
  return structuredClone(home);
}

function find(home: RawHome, id: string): RawEntity | undefined {
  return home.entities.find((entity) => entity.id === id);
}

function touch(entity: RawEntity, now: Date): void {
  entity.lastChanged = now.toISOString();
}

function setLight(entity: RawEntity, on: boolean, now: Date, brightness?: number, colorTemp?: number): void {
  entity.state = on ? "on" : "off";
  if (brightness !== undefined) entity.attributes.brightness = Math.round((brightness / 100) * 255);
  if (colorTemp !== undefined) entity.attributes.color_temp_kelvin = Math.round(colorTemp);
  touch(entity, now);
}

function lightsIn(home: RawHome, areaIds: Set<string>): RawEntity[] {
  return home.entities.filter((entity) => domainOf(entity.id) === "light" && entity.areaId && areaIds.has(entity.areaId));
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

interface Track {
  title?: string;
  artist?: string;
  album?: string;
}

function playlist(entity: RawEntity): Track[] {
  const value = entity.attributes.playlist;
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is Track => Boolean(item) && typeof item === "object");
}

function applyTrack(entity: RawEntity, track: Track): void {
  if (track.title) entity.attributes.media_title = track.title;
  if (track.artist) entity.attributes.media_artist = track.artist;
  if (track.album) entity.attributes.media_album_name = track.album;
}

function copyPlayback(from: RawEntity, to: RawEntity, now: Date): void {
  to.state = from.state;
  for (const key of ["media_title", "media_artist", "media_album_name", "entity_picture"] as const) {
    if (from.attributes[key] !== undefined) to.attributes[key] = from.attributes[key];
  }
  touch(to, now);
}

function sceneActions(entity: RawEntity): Array<Record<string, unknown>> {
  return Array.isArray(entity.attributes.actions)
    ? entity.attributes.actions.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    : [];
}

export function prepareDemo(home: RawHome, now: Date): RawHome {
  const next = clone(home);
  for (const entity of next.entities) {
    if (entity.attributes.demo_countdown === true) {
      entity.attributes.countdown_anchor = now.toISOString();
      entity.attributes.remaining_at_anchor = entity.attributes.remaining_seconds ?? 0;
    }
  }
  return next;
}

export function advanceDemo(home: RawHome, now: Date): { home: RawHome; changed: boolean } {
  const next = clone(home);
  let changed = false;
  for (const entity of next.entities) {
    if (domainOf(entity.id) === "alarm_control_panel" && entity.state === "arming") {
      const until = Date.parse(String(entity.attributes.arming_until ?? ""));
      if (Number.isFinite(until) && now.getTime() >= until) {
        entity.state = String(entity.attributes.pending_state ?? "armed_home");
        delete entity.attributes.pending_state;
        delete entity.attributes.arming_until;
        touch(entity, now);
        changed = true;
      }
    }
    if (entity.attributes.demo_countdown === true && entity.state === "running") {
      const anchor = Date.parse(String(entity.attributes.countdown_anchor ?? ""));
      const remainingAtAnchor = Number(entity.attributes.remaining_at_anchor ?? 0);
      if (!Number.isFinite(anchor)) continue;
      const elapsed = Math.max(0, Math.floor((now.getTime() - anchor) / 1000));
      const remaining = Math.max(0, remainingAtAnchor - elapsed);
      const previous = Number(entity.attributes.remaining_seconds ?? -1);
      if (remaining !== previous) {
        entity.attributes.remaining_seconds = remaining;
        const duration = Number(entity.attributes.duration_seconds ?? 0);
        const runtimeId = entity.attributes.runtime_entity;
        if (typeof runtimeId === "string") {
          const runtime = find(next, runtimeId);
          if (runtime && duration > 0) {
            runtime.state = String(Math.max(0, duration - remaining));
            touch(runtime, now);
          }
        }
        changed = true;
      }
      if (remaining === 0) {
        entity.state = "finished";
        touch(entity, now);
        const powerId = entity.attributes.power_entity;
        if (typeof powerId === "string") {
          const power = find(next, powerId);
          if (power) {
            power.state = "0";
            touch(power, now);
          }
        }
        const finishedId = entity.attributes.finished_entity;
        if (typeof finishedId === "string") {
          const finished = find(next, finishedId);
          if (finished) {
            finished.state = now.toISOString();
            touch(finished, now);
          }
        }
        changed = true;
      }
    }
  }
  return { home: changed ? next : home, changed };
}

export function applyDemoCommand(home: RawHome, command: Command, now: Date): { home: RawHome; error?: string } {
  const next = clone(home);
  const stamp = (id: string) => {
    const item = find(next, id);
    if (item) touch(item, now);
    return item;
  };

  switch (command.type) {
    case "light.turn_on": {
      const item = stamp(command.entityId);
      if (!item) return { home, error: "Unknown device." };
      setLight(item, true, now, command.brightnessPct, command.colorTempKelvin);
      return { home: next };
    }
    case "light.turn_off": {
      const item = stamp(command.entityId);
      if (!item) return { home, error: "Unknown device." };
      setLight(item, false, now);
      return { home: next };
    }
    case "switch.turn_on":
    case "switch.turn_off": {
      const item = stamp(command.entityId);
      if (!item) return { home, error: "Unknown device." };
      item.state = command.type === "switch.turn_on" ? "on" : "off";
      return { home: next };
    }
    case "fan.turn_on":
    case "fan.set_percentage": {
      const item = stamp(command.entityId);
      if (!item) return { home, error: "Unknown device." };
      item.state = (command.percentage ?? 100) > 0 ? "on" : "off";
      item.attributes.percentage = Math.round(command.percentage ?? 100);
      return { home: next };
    }
    case "fan.turn_off": {
      const item = stamp(command.entityId);
      if (!item) return { home, error: "Unknown device." };
      item.state = "off";
      item.attributes.percentage = 0;
      return { home: next };
    }
    case "cover.open":
    case "cover.close":
    case "cover.stop":
    case "cover.set_position": {
      const item = stamp(command.entityId);
      if (!item) return { home, error: "Unknown device." };
      if (command.type === "cover.stop") return { home: next };
      const position =
        command.type === "cover.open" ? 100 : command.type === "cover.close" ? 0 : Math.round(command.position);
      item.attributes.current_position = position;
      item.state = position > 0 ? "open" : "closed";
      return { home: next };
    }
    case "climate.set_temperature": {
      const item = stamp(command.entityId);
      if (!item) return { home, error: "Unknown device." };
      item.attributes.temperature = command.temperature;
      if (item.state === "heat" || item.state === "cool" || item.state === "auto") {
        const current = Number(item.attributes.current_temperature);
        if (Number.isFinite(current)) {
          item.attributes.hvac_action =
            item.state === "cool"
              ? command.temperature < current
                ? "cooling"
                : "idle"
              : command.temperature > current
                ? "heating"
                : "idle";
        }
      }
      return { home: next };
    }
    case "climate.set_hvac_mode": {
      const item = stamp(command.entityId);
      if (!item) return { home, error: "Unknown device." };
      item.state = command.hvacMode;
      item.attributes.hvac_action = command.hvacMode === "off" ? "off" : item.attributes.hvac_action;
      return { home: next };
    }
    case "climate.set_preset_mode": {
      const item = stamp(command.entityId);
      if (!item) return { home, error: "Unknown device." };
      item.attributes.preset_mode = command.presetMode;
      return { home: next };
    }
    case "media.play":
    case "media.pause":
    case "media.stop":
    case "media.turn_on":
    case "media.turn_off": {
      const item = stamp(command.entityId);
      if (!item) return { home, error: "Unknown device." };
      item.state =
        command.type === "media.play" || command.type === "media.turn_on"
          ? "playing"
          : command.type === "media.pause"
            ? "paused"
            : command.type === "media.turn_off"
              ? "off"
              : "idle";
      for (const memberId of stringList(item.attributes.group_members)) {
        const member = find(next, memberId);
        if (member) copyPlayback(item, member, now);
      }
      return { home: next };
    }
    case "media.next":
    case "media.previous": {
      const item = stamp(command.entityId);
      if (!item) return { home, error: "Unknown device." };
      const tracks = playlist(item);
      if (tracks.length > 0) {
        const current = Number(item.attributes.playlist_index ?? 0);
        const delta = command.type === "media.next" ? 1 : -1;
        const index = (current + delta + tracks.length) % tracks.length;
        item.attributes.playlist_index = index;
        applyTrack(item, tracks[index] ?? {});
        if (item.state === "idle" || item.state === "off") item.state = "playing";
      }
      for (const memberId of stringList(item.attributes.group_members)) {
        const member = find(next, memberId);
        if (member) copyPlayback(item, member, now);
      }
      return { home: next };
    }
    case "media.volume": {
      const item = stamp(command.entityId);
      if (!item) return { home, error: "Unknown device." };
      item.attributes.volume_level = command.volume;
      return { home: next };
    }
    case "media.mute": {
      const item = stamp(command.entityId);
      if (!item) return { home, error: "Unknown device." };
      item.attributes.is_volume_muted = command.mute;
      return { home: next };
    }
    case "media.join": {
      const item = stamp(command.entityId);
      if (!item) return { home, error: "Unknown device." };
      item.attributes.group_members = command.members;
      for (const memberId of command.members) {
        const member = find(next, memberId);
        if (member) copyPlayback(item, member, now);
      }
      return { home: next };
    }
    case "media.unjoin": {
      const item = stamp(command.entityId);
      if (!item) return { home, error: "Unknown device." };
      if (stringList(item.attributes.group_members).length > 0) {
        for (const memberId of stringList(item.attributes.group_members)) {
          const member = find(next, memberId);
          if (member) {
            member.state = "idle";
            touch(member, now);
          }
        }
        item.attributes.group_members = [];
      } else {
        item.state = "idle";
        for (const leader of next.entities) {
          const members = stringList(leader.attributes.group_members);
          if (members.includes(item.id)) {
            leader.attributes.group_members = members.filter((memberId) => memberId !== item.id);
            touch(leader, now);
          }
        }
      }
      return { home: next };
    }
    case "scene.activate": {
      const item = stamp(command.entityId);
      if (!item) return { home, error: "Unknown device." };
      for (const action of sceneActions(item)) {
        const entityId = action.entityId;
        if (typeof entityId !== "string") continue;
        const target = find(next, entityId);
        if (!target || domainOf(target.id) !== "light") continue;
        const on = action.state !== "off";
        setLight(
          target,
          on,
          now,
          typeof action.brightness === "number" ? Math.round((action.brightness / 255) * 100) : undefined,
          typeof action.color_temp_kelvin === "number" ? action.color_temp_kelvin : undefined,
        );
      }
      return { home: next };
    }
    case "alarm.arm_home":
    case "alarm.arm_away": {
      const item = stamp(command.entityId);
      if (!item) return { home, error: "Unknown device." };
      item.state = "arming";
      item.attributes.pending_state = command.type === "alarm.arm_home" ? "armed_home" : "armed_away";
      item.attributes.arming_until = new Date(now.getTime() + 3000).toISOString();
      return { home: next };
    }
    case "alarm.disarm": {
      const item = stamp(command.entityId);
      if (!item) return { home, error: "Unknown device." };
      item.state = "disarmed";
      delete item.attributes.pending_state;
      delete item.attributes.arming_until;
      return { home: next };
    }
    case "lock.lock":
    case "lock.unlock": {
      const item = stamp(command.entityId);
      if (!item) return { home, error: "Unknown device." };
      item.state = command.type === "lock.lock" ? "locked" : "unlocked";
      return { home: next };
    }
    case "button.press":
      stamp(command.entityId);
      return { home: next };
    case "area.lights": {
      for (const item of lightsIn(next, new Set([command.areaId]))) setLight(item, command.on, now);
      return { home: next };
    }
    case "floor.lights": {
      const areaIds = new Set(next.areas.filter((area) => area.floorId === command.floorId).map((area) => area.id));
      for (const item of lightsIn(next, areaIds)) setLight(item, command.on, now);
      return { home: next };
    }
    case "network.refresh_speedtest": {
      const downloads = next.entities.filter((entity) => entity.attributes.demo_speed === true);
      for (const entity of downloads) {
        const index = Number(entity.attributes.demo_speed_index ?? 0) + 1;
        entity.attributes.demo_speed_index = index;
        const base = Number(entity.attributes.demo_speed_base ?? entity.state);
        const delta = (index % 2 === 0 ? -1 : 1) * (18 + (index % 7));
        entity.state = String(Math.max(1, Math.round(base + delta)));
        touch(entity, now);
      }
      return { home: next };
    }
    default:
      return { home, error: "That command is not available." };
  }
}
