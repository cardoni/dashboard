import { speedtestEntityIds } from "./config.js";
import {
  AlarmFeature,
  ClimateFeature,
  CoverFeature,
  FanFeature,
  LightFeature,
  MediaFeature,
  domainOf,
  hasFeature,
  isAreaId,
  isEntityId,
} from "./features.js";
import type { Command, DashboardConfig, HaCall, RawEntity, RawHome } from "./types.js";

type Parsed = { ok: true; command: Command } | { ok: false; error: string };

function fail(error: string): Parsed {
  return { ok: false, error };
}

function entity(home: RawHome, entityId: string, domain: string): RawEntity | string {
  if (!isEntityId(entityId)) return "Unknown device.";
  const found = home.entities.find((item) => item.id === entityId);
  if (!found || domainOf(found.id) !== domain) return "Unknown device.";
  if (found.state === "unavailable") return "That device is unavailable.";
  if (found.state === "unknown" && domain !== "scene") return "That device is unavailable.";
  return found;
}

function featuresOf(item: RawEntity): number | null {
  const value = item.attributes.supported_features;
  return typeof value === "number" ? value : null;
}

function percent(value: unknown, label: string): number | string {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100) {
    return `${label} must be between 0 and 100.`;
  }
  return value;
}

function codeValue(value: unknown): string | null | string {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || !/^[0-9]{4,12}$/.test(value)) return "invalid";
  return value;
}

function needsCode(item: RawEntity, kind: "arm" | "disarm" | "unlock"): boolean {
  const format = item.attributes.code_format;
  const armRequired = item.attributes.code_arm_required === true;
  if (kind === "arm") return armRequired;
  return typeof format === "string" && format.length > 0;
}

export function validateCommand(home: RawHome, config: DashboardConfig, input: unknown): Parsed {
  if (!input || typeof input !== "object" || Array.isArray(input)) return fail("That command is not available.");
  const raw = input as Record<string, unknown>;
  const type = raw.type;
  if (typeof type !== "string" || /shell|script|panic|call_service|notify/i.test(type)) {
    return fail("That command is not available.");
  }

  switch (type) {
    case "light.turn_on":
    case "light.turn_off": {
      const found = entity(home, String(raw.entityId ?? ""), "light");
      if (typeof found === "string") return fail(found);
      if (type === "light.turn_off") return { ok: true, command: { type, entityId: found.id } };
      const brightness = raw.brightnessPct === undefined ? undefined : percent(raw.brightnessPct, "Brightness");
      if (typeof brightness === "string") return fail(brightness);
      const color =
        raw.colorTempKelvin === undefined
          ? undefined
          : typeof raw.colorTempKelvin === "number" &&
              raw.colorTempKelvin >= 1000 &&
              raw.colorTempKelvin <= 10000
            ? raw.colorTempKelvin
            : "Color temperature is out of range.";
      if (typeof color === "string") return fail(color);
      const features = featuresOf(found);
      if (brightness !== undefined && !hasFeature(features, LightFeature.BRIGHTNESS, false)) {
        return fail("This light has no brightness control.");
      }
      if (color !== undefined && !hasFeature(features, LightFeature.COLOR_TEMP, false)) {
        return fail("This light has no color temperature control.");
      }
      return {
        ok: true,
        command: {
          type,
          entityId: found.id,
          ...(brightness !== undefined ? { brightnessPct: brightness } : {}),
          ...(color !== undefined ? { colorTempKelvin: color } : {}),
        },
      };
    }
    case "switch.turn_on":
    case "switch.turn_off": {
      const found = entity(home, String(raw.entityId ?? ""), "switch");
      if (typeof found === "string") return fail(found);
      return { ok: true, command: { type, entityId: found.id } };
    }
    case "fan.turn_on":
    case "fan.turn_off":
    case "fan.set_percentage": {
      const found = entity(home, String(raw.entityId ?? ""), "fan");
      if (typeof found === "string") return fail(found);
      if (type === "fan.turn_off") return { ok: true, command: { type, entityId: found.id } };
      const value = percent(type === "fan.turn_on" ? (raw.percentage ?? 100) : raw.percentage, "Speed");
      if (typeof value === "string") return fail(value);
      if (!hasFeature(featuresOf(found), FanFeature.SET_SPEED, true) && raw.percentage !== undefined) {
        return fail("This fan has no speed control.");
      }
      if (type === "fan.turn_on") return { ok: true, command: { type, entityId: found.id, percentage: value } };
      return { ok: true, command: { type, entityId: found.id, percentage: value } };
    }
    case "cover.open":
    case "cover.close":
    case "cover.stop":
    case "cover.set_position": {
      const found = entity(home, String(raw.entityId ?? ""), "cover");
      if (typeof found === "string") return fail(found);
      const features = featuresOf(found);
      const bit =
        type === "cover.open"
          ? CoverFeature.OPEN
          : type === "cover.close"
            ? CoverFeature.CLOSE
            : type === "cover.stop"
              ? CoverFeature.STOP
              : CoverFeature.SET_POSITION;
      if (!hasFeature(features, bit, true)) return fail("That cover command is not available.");
      if (type === "cover.set_position") {
        const position = percent(raw.position, "Position");
        if (typeof position === "string") return fail(position);
        return { ok: true, command: { type, entityId: found.id, position } };
      }
      return { ok: true, command: { type, entityId: found.id } };
    }
    case "climate.set_temperature":
    case "climate.set_hvac_mode":
    case "climate.set_preset_mode": {
      const found = entity(home, String(raw.entityId ?? ""), "climate");
      if (typeof found === "string") return fail(found);
      const features = featuresOf(found);
      if (type === "climate.set_temperature") {
        if (!hasFeature(features, ClimateFeature.TARGET_TEMPERATURE, true)) {
          return fail("This thermostat has no setpoint.");
        }
        const temperature = raw.temperature;
        if (typeof temperature !== "number" || !Number.isFinite(temperature)) return fail("Temperature is invalid.");
        const min = typeof found.attributes.min_temp === "number" ? found.attributes.min_temp : -50;
        const max = typeof found.attributes.max_temp === "number" ? found.attributes.max_temp : 90;
        if (temperature < min || temperature > max) return fail("Temperature is out of range.");
        return { ok: true, command: { type, entityId: found.id, temperature } };
      }
      const key = type === "climate.set_hvac_mode" ? "hvacMode" : "presetMode";
      const listKey = type === "climate.set_hvac_mode" ? "hvac_modes" : "preset_modes";
      const mode = raw[key];
      if (typeof mode !== "string" || !/^[a-z0-9_]{1,32}$/.test(mode)) return fail("That mode is not available.");
      const list = found.attributes[listKey];
      if (Array.isArray(list) && !list.includes(mode)) return fail("That mode is not available.");
      if (type === "climate.set_preset_mode" && !hasFeature(features, ClimateFeature.PRESET_MODE, true)) {
        return fail("This thermostat has no presets.");
      }
      if (type === "climate.set_hvac_mode") return { ok: true, command: { type, entityId: found.id, hvacMode: mode } };
      return { ok: true, command: { type, entityId: found.id, presetMode: mode } };
    }
    case "media.play":
    case "media.pause":
    case "media.stop":
    case "media.next":
    case "media.previous":
    case "media.turn_on":
    case "media.turn_off":
    case "media.volume":
    case "media.mute":
    case "media.unjoin": {
      const found = entity(home, String(raw.entityId ?? ""), "media_player");
      if (typeof found === "string") return fail(found);
      const features = featuresOf(found);
      const requirement: Record<string, { bit: number; whenAbsent: boolean; label: string }> = {
        "media.play": { bit: MediaFeature.PLAY, whenAbsent: true, label: "Play is not available." },
        "media.pause": { bit: MediaFeature.PAUSE, whenAbsent: true, label: "Pause is not available." },
        "media.stop": { bit: MediaFeature.STOP, whenAbsent: true, label: "Stop is not available." },
        "media.next": { bit: MediaFeature.NEXT_TRACK, whenAbsent: true, label: "Next is not available." },
        "media.previous": { bit: MediaFeature.PREVIOUS_TRACK, whenAbsent: true, label: "Previous is not available." },
        "media.turn_on": { bit: MediaFeature.TURN_ON, whenAbsent: false, label: "Power on is not available." },
        "media.turn_off": { bit: MediaFeature.TURN_OFF, whenAbsent: false, label: "Power off is not available." },
        "media.volume": { bit: MediaFeature.VOLUME_SET, whenAbsent: true, label: "Volume is not available." },
        "media.mute": { bit: MediaFeature.VOLUME_MUTE, whenAbsent: true, label: "Mute is not available." },
        "media.unjoin": { bit: MediaFeature.GROUPING, whenAbsent: false, label: "Grouping is not available." },
      };
      const rule = requirement[type];
      if (!hasFeature(features, rule.bit, rule.whenAbsent)) return fail(rule.label);
      if (type === "media.volume") {
        const volume = raw.volume;
        if (typeof volume !== "number" || !Number.isFinite(volume) || volume < 0 || volume > 1) {
          return fail("Volume must be between 0 and 1.");
        }
        return { ok: true, command: { type, entityId: found.id, volume } };
      }
      if (type === "media.mute") {
        if (typeof raw.mute !== "boolean") return fail("Mute must be true or false.");
        return { ok: true, command: { type, entityId: found.id, mute: raw.mute } };
      }
      return { ok: true, command: { type, entityId: found.id } };
    }
    case "media.join": {
      const found = entity(home, String(raw.entityId ?? ""), "media_player");
      if (typeof found === "string") return fail(found);
      if (!hasFeature(featuresOf(found), MediaFeature.GROUPING, false)) return fail("Grouping is not available.");
      if (!Array.isArray(raw.members) || raw.members.length < 1 || raw.members.length > 8) {
        return fail("Choose one to eight speakers.");
      }
      const members: string[] = [];
      for (const member of raw.members) {
        if (typeof member !== "string") return fail("Unknown speaker.");
        const speaker = entity(home, member, "media_player");
        if (typeof speaker === "string") return fail("Unknown speaker.");
        if (speaker.id === found.id) return fail("A speaker cannot join itself.");
        if (!hasFeature(featuresOf(speaker), MediaFeature.GROUPING, false)) return fail("Grouping is not available.");
        if (!members.includes(speaker.id)) members.push(speaker.id);
      }
      return { ok: true, command: { type, entityId: found.id, members } };
    }
    case "scene.activate": {
      const found = entity(home, String(raw.entityId ?? ""), "scene");
      if (typeof found === "string") return fail(found);
      return { ok: true, command: { type, entityId: found.id } };
    }
    case "alarm.arm_home":
    case "alarm.arm_away":
    case "alarm.disarm": {
      const found = entity(home, String(raw.entityId ?? ""), "alarm_control_panel");
      if (typeof found === "string") return fail(found);
      const features = featuresOf(found);
      if (type === "alarm.arm_home" && !hasFeature(features, AlarmFeature.ARM_HOME, true)) {
        return fail("Arm home is not available.");
      }
      if (type === "alarm.arm_away" && !hasFeature(features, AlarmFeature.ARM_AWAY, true)) {
        return fail("Arm away is not available.");
      }
      const kind = type === "alarm.disarm" ? "disarm" : "arm";
      const parsedCode = codeValue(raw.code);
      if (parsedCode === "invalid") return fail("Enter the alarm code.");
      if (needsCode(found, kind) && !parsedCode) return fail("Enter the alarm code.");
      return {
        ok: true,
        command: parsedCode ? { type, entityId: found.id, code: parsedCode } : { type, entityId: found.id },
      };
    }
    case "lock.lock":
    case "lock.unlock": {
      const found = entity(home, String(raw.entityId ?? ""), "lock");
      if (typeof found === "string") return fail(found);
      const parsedCode = codeValue(raw.code);
      if (parsedCode === "invalid") return fail("Enter the lock code.");
      if (type === "lock.unlock" && needsCode(found, "unlock") && !parsedCode) return fail("Enter the lock code.");
      return {
        ok: true,
        command: parsedCode ? { type, entityId: found.id, code: parsedCode } : { type, entityId: found.id },
      };
    }
    case "button.press": {
      const found = entity(home, String(raw.entityId ?? ""), "button");
      if (typeof found === "string") return fail(found);
      if (!config.buttons.includes(found.id)) return fail("That command is not available.");
      return { ok: true, command: { type, entityId: found.id } };
    }
    case "area.lights": {
      const areaId = String(raw.areaId ?? "");
      if (!isAreaId(areaId) || !home.areas.some((area) => area.id === areaId)) return fail("Unknown room.");
      if (typeof raw.on !== "boolean") return fail("That command is not available.");
      return { ok: true, command: { type, areaId, on: raw.on } };
    }
    case "floor.lights": {
      const floorId = String(raw.floorId ?? "");
      if (!isAreaId(floorId) || !home.floors.some((floor) => floor.id === floorId)) return fail("Unknown floor.");
      if (typeof raw.on !== "boolean") return fail("That command is not available.");
      return { ok: true, command: { type, floorId, on: raw.on } };
    }
    case "network.refresh_speedtest": {
      if (!config.internet.refreshSpeedtest || speedtestEntityIds(config).length === 0) {
        return fail("Speed test is not configured.");
      }
      return { ok: true, command: { type } };
    }
    default:
      return fail("That command is not available.");
  }
}

export function commandToHaCalls(command: Command, home: RawHome, config: DashboardConfig): HaCall[] {
  const target = (entityId: string): Record<string, unknown> => ({ entity_id: entityId });
  switch (command.type) {
    case "light.turn_on":
      return [
        {
          domain: "light",
          service: "turn_on",
          data: {
            ...(command.brightnessPct !== undefined ? { brightness_pct: Math.round(command.brightnessPct) } : {}),
            ...(command.colorTempKelvin !== undefined
              ? { color_temp_kelvin: Math.round(command.colorTempKelvin) }
              : {}),
          },
          target: target(command.entityId),
        },
      ];
    case "light.turn_off":
      return [{ domain: "light", service: "turn_off", data: {}, target: target(command.entityId) }];
    case "switch.turn_on":
    case "switch.turn_off":
      return [
        {
          domain: "switch",
          service: command.type === "switch.turn_on" ? "turn_on" : "turn_off",
          data: {},
          target: target(command.entityId),
        },
      ];
    case "fan.turn_on":
      return [
        {
          domain: "fan",
          service: "turn_on",
          data: command.percentage !== undefined ? { percentage: Math.round(command.percentage) } : {},
          target: target(command.entityId),
        },
      ];
    case "fan.turn_off":
      return [{ domain: "fan", service: "turn_off", data: {}, target: target(command.entityId) }];
    case "fan.set_percentage":
      return [
        {
          domain: "fan",
          service: "set_percentage",
          data: { percentage: Math.round(command.percentage) },
          target: target(command.entityId),
        },
      ];
    case "cover.open":
      return [{ domain: "cover", service: "open_cover", data: {}, target: target(command.entityId) }];
    case "cover.close":
      return [{ domain: "cover", service: "close_cover", data: {}, target: target(command.entityId) }];
    case "cover.stop":
      return [{ domain: "cover", service: "stop_cover", data: {}, target: target(command.entityId) }];
    case "cover.set_position":
      return [
        {
          domain: "cover",
          service: "set_cover_position",
          data: { position: Math.round(command.position) },
          target: target(command.entityId),
        },
      ];
    case "climate.set_temperature":
      return [
        {
          domain: "climate",
          service: "set_temperature",
          data: { temperature: command.temperature },
          target: target(command.entityId),
        },
      ];
    case "climate.set_hvac_mode":
      return [
        {
          domain: "climate",
          service: "set_hvac_mode",
          data: { hvac_mode: command.hvacMode },
          target: target(command.entityId),
        },
      ];
    case "climate.set_preset_mode":
      return [
        {
          domain: "climate",
          service: "set_preset_mode",
          data: { preset_mode: command.presetMode },
          target: target(command.entityId),
        },
      ];
    case "media.play":
      return [{ domain: "media_player", service: "media_play", data: {}, target: target(command.entityId) }];
    case "media.pause":
      return [{ domain: "media_player", service: "media_pause", data: {}, target: target(command.entityId) }];
    case "media.stop":
      return [{ domain: "media_player", service: "media_stop", data: {}, target: target(command.entityId) }];
    case "media.next":
      return [{ domain: "media_player", service: "media_next_track", data: {}, target: target(command.entityId) }];
    case "media.previous":
      return [
        { domain: "media_player", service: "media_previous_track", data: {}, target: target(command.entityId) },
      ];
    case "media.turn_on":
      return [{ domain: "media_player", service: "turn_on", data: {}, target: target(command.entityId) }];
    case "media.turn_off":
      return [{ domain: "media_player", service: "turn_off", data: {}, target: target(command.entityId) }];
    case "media.volume":
      return [
        {
          domain: "media_player",
          service: "volume_set",
          data: { volume_level: command.volume },
          target: target(command.entityId),
        },
      ];
    case "media.mute":
      return [
        {
          domain: "media_player",
          service: "volume_mute",
          data: { is_volume_muted: command.mute },
          target: target(command.entityId),
        },
      ];
    case "media.join":
      return [
        {
          domain: "media_player",
          service: "join",
          data: { group_members: command.members },
          target: target(command.entityId),
        },
      ];
    case "media.unjoin":
      return [{ domain: "media_player", service: "unjoin", data: {}, target: target(command.entityId) }];
    case "scene.activate":
      return [{ domain: "scene", service: "turn_on", data: {}, target: target(command.entityId) }];
    case "alarm.arm_home":
    case "alarm.arm_away":
    case "alarm.disarm": {
      const service =
        command.type === "alarm.arm_home"
          ? "alarm_arm_home"
          : command.type === "alarm.arm_away"
            ? "alarm_arm_away"
            : "alarm_disarm";
      return [
        {
          domain: "alarm_control_panel",
          service,
          data: command.code ? { code: command.code } : {},
          target: target(command.entityId),
        },
      ];
    }
    case "lock.lock":
    case "lock.unlock":
      return [
        {
          domain: "lock",
          service: command.type === "lock.lock" ? "lock" : "unlock",
          data: command.code ? { code: command.code } : {},
          target: target(command.entityId),
        },
      ];
    case "button.press":
      return [{ domain: "button", service: "press", data: {}, target: target(command.entityId) }];
    case "area.lights":
      return [
        {
          domain: "light",
          service: command.on ? "turn_on" : "turn_off",
          data: {},
          target: { area_id: command.areaId },
        },
      ];
    case "floor.lights":
      return home.areas
        .filter((area) => area.floorId === command.floorId)
        .map((area) => ({
          domain: "light",
          service: command.on ? "turn_on" : "turn_off",
          data: {},
          target: { area_id: area.id },
        }));
    case "network.refresh_speedtest":
      return [
        {
          domain: "homeassistant",
          service: "update_entity",
          data: {},
          target: { entity_id: speedtestEntityIds(config) },
        },
      ];
    default:
      return [];
  }
}
