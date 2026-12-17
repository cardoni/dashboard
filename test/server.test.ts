import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import type { AppEnv } from "../src/domain/network";
import type { HomeSnapshot } from "../src/domain/types";
import { startServer, type RunningServer } from "../src/server/app";

const running: RunningServer[] = [];

afterEach(async () => {
  while (running.length > 0) {
    await running.pop()?.close();
  }
});

function demoEnv(password: string | null = null): AppEnv {
  return {
    demo: true,
    password,
    listenHost: "127.0.0.1",
    port: 0,
    haUrl: null,
    haToken: null,
    configPath: null,
  };
}

describe("dashboard server", () => {
  it("serves the demo house and applies a light command", async () => {
    const server = await startServer(demoEnv(), { clock: false });
    running.push(server);
    const home = (await (await fetch(`${server.url}/api/home`)).json()) as HomeSnapshot;
    expect(home.mode).toBe("demo");
    expect(home.entities.some((entity) => entity.id === "alarm_control_panel.ring_alarm")).toBe(true);
    const response = await fetch(`${server.url}/api/command`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Dashboard-Request": "1" },
      body: JSON.stringify({
        command: { type: "climate.set_temperature", entityId: "climate.thermostat", temperature: 72 },
      }),
    });
    const body = (await response.json()) as { snapshot: HomeSnapshot };
    expect(response.status).toBe(200);
    expect(body.snapshot.entities.find((entity) => entity.id === "climate.thermostat")?.attributes.temperature).toBe(72);
    const art = await fetch(`${server.url}/api/media/media_player.living_room`);
    expect(art.headers.get("content-type")).toContain("image/svg+xml");
    expect(await art.text()).toContain(">2A<");
  });

  it("requires the household password and does not log an alarm code", async () => {
    const logs: string[] = [];
    const spy = vi.spyOn(console, "log").mockImplementation((message: unknown) => {
      logs.push(String(message));
    });
    const server = await startServer(demoEnv("correct horse"), { clock: false });
    running.push(server);
    const locked = await fetch(`${server.url}/api/home`);
    expect(locked.status).toBe(401);
    const denied = await fetch(`${server.url}/api/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Dashboard-Request": "1" },
      body: JSON.stringify({ password: "nope" }),
    });
    expect(denied.status).toBe(401);
    const signed = await fetch(`${server.url}/api/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Dashboard-Request": "1" },
      body: JSON.stringify({ password: "correct horse" }),
    });
    expect(signed.status).toBe(200);
    const cookie = signed.headers.get("set-cookie")?.split(";")[0] ?? "";
    const command = await fetch(`${server.url}/api/command`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Dashboard-Request": "1", Cookie: cookie },
      body: JSON.stringify({
        command: { type: "alarm.disarm", entityId: "alarm_control_panel.ring_alarm", code: "4321" },
      }),
    });
    expect(command.status).toBe(200);
    expect(logs.join("\n")).not.toContain("4321");
    expect(logs.join("\n")).toContain("[redacted]");
    const forged = await fetch(`${server.url}/api/command`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Dashboard-Request": "1",
        Origin: "https://evil.example",
        Cookie: cookie,
        Host: new URL(server.url).host,
      },
      body: JSON.stringify({ command: { type: "light.turn_off", entityId: "light.kitchen" } }),
    });
    expect(forged.status).toBe(403);
    spy.mockRestore();
  });

  it("streams snapshots over the websocket", async () => {
    const server = await startServer(demoEnv(), { clock: false });
    running.push(server);
    const socket = new WebSocket(server.url.replace("http", "ws") + "/api/live");
    const message = await new Promise<HomeSnapshot>((resolve, reject) => {
      socket.once("message", (data) => {
        const parsed = JSON.parse(data.toString()) as { snapshot: HomeSnapshot };
        resolve(parsed.snapshot);
      });
      socket.once("error", reject);
    });
    expect(message.mode).toBe("demo");
    socket.close();
  });
});
