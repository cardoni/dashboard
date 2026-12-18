import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DashboardSnapshot } from "../types/dashboard";
import type { previewRequest } from "../api/preview";

let request: typeof previewRequest;
async function snapshot() {
  return (await request("/api/snapshot")) as DashboardSnapshot;
}
function send(path: string, cmd?: object) {
  return request("/api/" + path, { method: "POST", body: JSON.stringify(cmd) });
}

describe("isolated public showcase", () => {
  beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2030-05-27T18:00:00Z"));
    vi.stubGlobal(
      "fetch",
      vi.fn(() => {
        throw new Error("Unexpected network");
      }),
    );
    vi.stubGlobal(
      "WebSocket",
      vi.fn(() => {
        throw new Error("Unexpected socket");
      }),
    );
    request = (await import("../api/preview")).previewRequest;
  });

  afterEach(() => {
    expect(fetch).not.toHaveBeenCalled();
    expect(WebSocket).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("ships only synthetic data and resets in a new tab", async () => {
    const initial = await snapshot();
    expect(initial.mode).toBe("demo");
    expect(initial.host.hostname).toBe("demo-hub");
    expect(initial.generated_at).toBe(new Date().toISOString());
    expect(JSON.stringify(initial)).not.toMatch(/Cardoni|Greg|https?:\/\/|access_token|bearer /i);
    await send("lights/all-off");
    const changed = await snapshot();
    expect(initial.rooms[0].lights_on).toBe(2);
    expect(changed.rooms[0].lights_on).toBe(0);
    vi.resetModules();
    const { previewRequest: otherTab } = await import("../api/preview");
    expect(await otherTab("/api/snapshot")).toEqual(initial);
  });

  it("updates fixtures, rooms, scenes and climate", async () => {
    await send("lights/light_living_lamp", { rgb_color: [0, 128, 255] });
    expect((await snapshot()).lights[1]).toMatchObject({ rgb_color: [0, 128, 255], color_temp_k: null });
    await send("lights/light_living_lamp", { brightness_pct: 22, color_temp_k: 4200 });
    expect((await snapshot()).lights[1]).toMatchObject({
      brightness_pct: 22,
      color_temp_k: 4200,
      rgb_color: null,
    });
    await send("rooms/living_room/lights", { is_on: false });
    expect((await snapshot()).rooms[0].lights_on).toBe(0);
    await send("scenes/scene_movie_night/activate");
    const movie = await snapshot();
    expect(movie.lights.filter((light) => light.is_on)).toHaveLength(2);
    expect(movie.lights[0].brightness_pct).toBe(12);
    await send("climate/thermostats/thermostat_main", { hvac_mode: "heat", target_temp_f: 75 });
    expect((await snapshot()).climate.thermostats[0].hvac_action).toBe("heating");
  });

  it("confirms simulated security actions locally without retaining PINs", async () => {
    const pin = { pin: "1234", confirmed: true };
    const lock = "devices/lock_front_door/control";
    await expect(send(lock, { action: "unlock" })).rejects.toThrow("demo PIN");
    await expect(send("security/alarm", { action: "disarm", pin: "1234" })).rejects.toThrow("demo PIN");
    await send("security/alarm", { action: "disarm", ...pin });
    await send(lock, { action: "unlock", ...pin });
    await send("devices/cover_garage_door/control", { action: "open", ...pin });
    await send("devices/plug_patio/control", { action: "turn_on" });
    const changed = await snapshot();
    expect(changed.devices.slice(0, 3).map((d) => d.state)).toEqual(["unlocked", "open", "on"]);
    expect(changed.security.state).toBe("disarmed");
    expect(JSON.stringify(changed.recent_events)).not.toContain("1234");
  });

  it("syncs group playback and leaves volume under individual control", async () => {
    const id = "media_living_sonos";
    const bedroom = "media_bedroom_sonos";
    await send("media/group", { leader_id: id, member_ids: [bedroom] });
    await send("media/" + bedroom + "/control", { action: "next" });
    await send("media/" + bedroom + "/control", { action: "set_volume", volume_pct: 0 });
    vi.advanceTimersByTime(10000);
    const [leader, kitchen, , member] = (await snapshot()).media_players;
    expect(member.group_leader_id).toBe(id);
    expect(kitchen.group_leader_id).toBeNull();
    expect(leader.media_title).toBe("Golden Hour");
    expect(member.media_title).toBe(leader.media_title);
    expect(member.media_position_s).toBe(10);
    expect(leader.volume_pct).toBe(42);
    expect(member.volume_pct).toBe(0);
  });

  it("advances laundry, alerts, and simulated network readings without timers or probes", async () => {
    const washer = "appliances/appliance_washer/action";
    await send(washer, { action: "pause" });
    vi.advanceTimersByTime(60000);
    expect((await snapshot()).appliances[0].remaining_minutes).toBe(18);
    await send(washer, { action: "resume" });
    vi.advanceTimersByTime(18 * 60000);
    expect((await snapshot()).appliances[0].status).toBe("done");
    await send(washer, { action: "acknowledge" });
    await send("network/probe");
    await send("network/speedtest");
    const changed = await snapshot();
    expect(changed.appliances[0].status).toBe("idle");
    expect(changed.alerts.some((alert) => alert.id.endsWith("washer"))).toBe(false);
    expect(changed.network.last_speedtest).toBe(new Date().toISOString());
    expect(changed.network.latency_history.at(-1)?.timestamp).toBe(new Date().toISOString());
  });
});
