import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse as parseYaml } from "yaml";
import { describe, expect, it } from "vitest";
import { parseDashboardConfig } from "../src/domain/config";
import { validateCommand } from "../src/domain/commands";
import { advanceDemo, applyDemoCommand, prepareDemo } from "../src/domain/demo";
import { isPrivateHaUrl, parseAppEnv } from "../src/domain/network";
import { redact } from "../src/domain/redact";
import { alarmPanel, internet, laundry, lightsOn, nowPlaying, speakers } from "../src/domain/selectors";
import { buildSnapshot } from "../src/domain/snapshot";
import type { RawHome } from "../src/domain/types";

const root = resolve(import.meta.dirname, "..");
const fixture = JSON.parse(readFileSync(resolve(root, "fixtures/demo-home.json"), "utf8")) as RawHome;
const config = parseDashboardConfig(parseYaml(readFileSync(resolve(root, "dashboard.example.yaml"), "utf8")));
const now = new Date("2026-12-17T05:00:00.000Z");

function home() {
  return prepareDemo(structuredClone(fixture), now);
}

describe("private Home Assistant URLs", () => {
  it("accepts loopback, mDNS, and private LAN addresses", () => {
    expect(isPrivateHaUrl("http://127.0.0.1:8123")).toBe(true);
    expect(isPrivateHaUrl("http://localhost:8123")).toBe(true);
    expect(isPrivateHaUrl("http://homeassistant.local:8123")).toBe(true);
    expect(isPrivateHaUrl("http://192.168.1.20:8123")).toBe(true);
    expect(isPrivateHaUrl("http://10.1.1.1:8123")).toBe(true);
    expect(isPrivateHaUrl("http://172.16.4.2:8123")).toBe(true);
  });

  it("rejects public hosts and embedded credentials", () => {
    expect(isPrivateHaUrl("http://8.8.8.8:8123")).toBe(false);
    expect(isPrivateHaUrl("https://example.com")).toBe(false);
    expect(isPrivateHaUrl("http://user:pass@192.168.1.2:8123")).toBe(false);
  });
});

describe("process environment", () => {
  it("refuses demo mode with a live token", () => {
    const parsed = parseAppEnv({ DEMO: "1", HA_TOKEN: "secret" });
    expect(parsed.ok).toBe(false);
  });

  it("requires a token, URL, and password for live mode", () => {
    expect(parseAppEnv({}).ok).toBe(false);
    expect(parseAppEnv({ HA_URL: "http://192.168.1.20:8123", HA_TOKEN: "t" }).ok).toBe(false);
    const ok = parseAppEnv({
      HA_URL: "http://192.168.1.20:8123",
      HA_TOKEN: "t",
      DASHBOARD_PASSWORD: "house",
    });
    expect(ok.ok).toBe(true);
  });

  it("refuses a public Home Assistant URL unless explicitly allowed", () => {
    expect(parseAppEnv({ HA_URL: "https://example.com", HA_TOKEN: "t", DASHBOARD_PASSWORD: "house" }).ok).toBe(false);
    expect(
      parseAppEnv({
        HA_URL: "https://example.com",
        HA_TOKEN: "t",
        DASHBOARD_PASSWORD: "house",
        ALLOW_NONPRIVATE_HA: "1",
      }).ok,
    ).toBe(true);
  });

  it("refuses non-loopback listen without a flag and a password", () => {
    expect(parseAppEnv({ DEMO: "1", LISTEN_HOST: "0.0.0.0" }).ok).toBe(false);
    expect(parseAppEnv({ DEMO: "1", LISTEN_HOST: "0.0.0.0", ALLOW_NON_LOOPBACK: "1" }).ok).toBe(false);
    expect(
      parseAppEnv({ DEMO: "1", LISTEN_HOST: "0.0.0.0", ALLOW_NON_LOOPBACK: "1", DASHBOARD_PASSWORD: "house" }).ok,
    ).toBe(true);
  });
});

describe("commands", () => {
  it("rejects shell, scripts, and panic", () => {
    const prepared = home();
    for (const type of ["shell_command.restart", "script.turn_on", "alarm.panic", "call_service"]) {
      const parsed = validateCommand(prepared, config, { type, entityId: "light.kitchen" });
      expect(parsed.ok).toBe(false);
    }
  });

  it("dims a light, joins speakers, and keeps alarm codes out of the house", () => {
    let prepared = home();
    const dim = validateCommand(prepared, config, {
      type: "light.turn_on",
      entityId: "light.living_room_lamps",
      brightnessPct: 40,
    });
    expect(dim.ok).toBe(true);
    if (!dim.ok) return;
    prepared = applyDemoCommand(prepared, dim.command, now).home;
    expect(prepared.entities.find((entity) => entity.id === "light.living_room_lamps")?.attributes.brightness).toBe(102);

    const join = validateCommand(prepared, config, {
      type: "media.join",
      entityId: "media_player.living_room",
      members: ["media_player.kitchen"],
    });
    expect(join.ok).toBe(true);
    if (!join.ok) return;
    prepared = applyDemoCommand(prepared, join.command, now).home;
    expect(prepared.entities.find((entity) => entity.id === "media_player.kitchen")?.state).toBe("playing");
    const next = validateCommand(prepared, config, { type: "media.next", entityId: "media_player.living_room" });
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    prepared = applyDemoCommand(prepared, next.command, now).home;
    expect(prepared.entities.find((entity) => entity.id === "media_player.living_room")?.attributes.media_title).toBe("Myth");
    expect(prepared.entities.find((entity) => entity.id === "media_player.kitchen")?.attributes.media_title).toBe("Myth");

    const disarm = validateCommand(prepared, config, {
      type: "alarm.disarm",
      entityId: "alarm_control_panel.ring_alarm",
      code: "4321",
    });
    expect(disarm.ok).toBe(true);
    if (!disarm.ok) return;
    const logged = JSON.stringify(redact(disarm.command));
    expect(logged).not.toContain("4321");
    expect(logged).toContain("[redacted]");
    prepared = applyDemoCommand(prepared, disarm.command, now).home;
    expect(JSON.stringify(prepared)).not.toContain("4321");
    expect(prepared.entities.find((entity) => entity.id === "alarm_control_panel.ring_alarm")?.state).toBe("disarmed");
  });

  it("rejects brightness on a light that has no dimmer", () => {
    const parsed = validateCommand(home(), config, {
      type: "light.turn_on",
      entityId: "light.laundry",
      brightnessPct: 50,
    });
    expect(parsed.ok).toBe(false);
  });

  it("rejects a television join", () => {
    const parsed = validateCommand(home(), config, {
      type: "media.join",
      entityId: "media_player.living_room_tv",
      members: ["media_player.kitchen"],
    });
    expect(parsed.ok).toBe(false);
  });

  it("turns a floor of lights off and activates goodnight", () => {
    let prepared = home();
    const scene = validateCommand(prepared, config, { type: "scene.activate", entityId: "scene.goodnight" });
    expect(scene.ok).toBe(true);
    if (!scene.ok) return;
    prepared = applyDemoCommand(prepared, scene.command, now).home;
    expect(prepared.entities.find((entity) => entity.id === "light.kitchen")?.state).toBe("off");
    expect(prepared.entities.find((entity) => entity.id === "light.primary_bedroom_reading")?.state).toBe("on");
    const floor = validateCommand(prepared, config, { type: "floor.lights", floorId: "upper", on: false });
    expect(floor.ok).toBe(true);
    if (!floor.ok) return;
    prepared = applyDemoCommand(prepared, floor.command, now).home;
    expect(prepared.entities.find((entity) => entity.id === "light.primary_bedroom_reading")?.state).toBe("off");
  });
});

describe("demo clock", () => {
  it("finishes the washer and completes arming without storing a code", () => {
    let prepared = home();
    const arm = validateCommand(prepared, config, { type: "alarm.arm_away", entityId: "alarm_control_panel.ring_alarm" });
    expect(arm.ok).toBe(true);
    if (!arm.ok) return;
    prepared = applyDemoCommand(prepared, arm.command, now).home;
    expect(prepared.entities.find((entity) => entity.id === "alarm_control_panel.ring_alarm")?.state).toBe("arming");
    prepared = advanceDemo(prepared, new Date(now.getTime() + 4000)).home;
    expect(prepared.entities.find((entity) => entity.id === "alarm_control_panel.ring_alarm")?.state).toBe("armed_away");

    const finished = advanceDemo(prepared, new Date(now.getTime() + 40_000)).home;
    expect(finished.entities.find((entity) => entity.id === "sensor.washer_status")?.state).toBe("finished");
    expect(finished.entities.find((entity) => entity.id === "sensor.washer_power")?.state).toBe("0");
    expect(JSON.stringify(finished)).not.toContain("4321");
  });
});

describe("snapshot", () => {
  it("hides diagnostics, cameras, and private markers", () => {
    const snapshot = buildSnapshot(home(), config, { mode: "demo", connected: true, now });
    const blob = JSON.stringify(snapshot);
    expect(blob).not.toContain("secret-scene-marker");
    expect(blob).not.toContain("secret-playlist-marker");
    expect(blob).not.toContain("power_entity");
    expect(blob).not.toContain("sensor.diagnostic_rssi");
    expect(snapshot.entities.some((entity) => entity.domain === "camera")).toBe(false);
    expect(alarmPanel(snapshot.entities)?.state).toBe("disarmed");
    expect(lightsOn(snapshot.entities)).toHaveLength(6);
    expect(nowPlaying(snapshot.entities)?.attributes.media_title).toBe("Holocene");
    expect(internet(snapshot.entities, config).up).toBe(true);
    expect(laundry(snapshot.entities, config).find((machine) => machine.role === "washer")?.phase).toBe("running");
    expect(speakers(snapshot.entities, config).map((entity) => entity.id)).not.toContain("media_player.living_room_tv");
    const picture = snapshot.entities.find((entity) => entity.id === "media_player.living_room")?.attributes.entity_picture;
    expect(picture).toBe("/api/media/media_player.living_room");
  });
});
