import { createServer } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocketServer } from "ws";
import { HaConnection, normalizeHa } from "../src/server/ha";

describe("Home Assistant normalization", () => {
  it("inherits a device area and skips disabled entities", () => {
    const home = normalizeHa({
      states: [
        {
          entity_id: "light.kitchen",
          state: "on",
          attributes: { friendly_name: "Kitchen", brightness: 10 },
          last_changed: "2026-12-17T00:00:00.000Z",
        },
        {
          entity_id: "light.hidden",
          state: "off",
          attributes: {},
          last_changed: "2026-12-17T00:00:00.000Z",
        },
      ],
      areas: [{ area_id: "kitchen", name: "Kitchen", floor_id: "main", temperature_entity_id: "sensor.kitchen" }],
      devices: [{ id: "device-1", area_id: "kitchen" }],
      entities: [
        { entity_id: "light.kitchen", device_id: "device-1", entity_category: null },
        { entity_id: "light.hidden", disabled_by: "user" },
      ],
      floors: [{ floor_id: "main", name: "Main", level: 1 }],
    });
    expect(home.entities.map((entity) => entity.id)).toEqual(["light.kitchen"]);
    expect(home.entities[0]?.areaId).toBe("kitchen");
    expect(home.areas[0]?.temperatureEntityId).toBe("sensor.kitchen");
    expect(home.floors[0]?.level).toBe(1);
  });
});

describe("Home Assistant socket", () => {
  const connections: HaConnection[] = [];
  const servers: WebSocketServer[] = [];

  afterEach(() => {
    for (const connection of connections) connection.stop();
    connections.length = 0;
    for (const server of servers) server.close();
    servers.length = 0;
  });

  it("authenticates, publishes state, and calls a service", async () => {
    const http = createServer();
    await new Promise<void>((resolve) => http.listen(0, "127.0.0.1", () => resolve()));
    const address = http.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const wss = new WebSocketServer({ server: http, path: "/api/websocket" });
    servers.push(wss);
    let service: Record<string, unknown> | null = null;
    wss.on("connection", (socket) => {
      socket.send(JSON.stringify({ type: "auth_required", ha_version: "2026.12.0" }));
      socket.on("message", (raw) => {
        const message = JSON.parse(raw.toString()) as { type?: string; id?: number; access_token?: string; domain?: string };
        if (message.type === "auth") {
          expect(message.access_token).toBe("token-1");
          socket.send(JSON.stringify({ type: "auth_ok", ha_version: "2026.12.0" }));
          return;
        }
        if (message.type === "get_states") {
          socket.send(
            JSON.stringify({
              id: message.id,
              type: "result",
              success: true,
              result: [
                {
                  entity_id: "light.kitchen",
                  state: "off",
                  attributes: { friendly_name: "Kitchen" },
                  last_changed: "2026-12-17T00:00:00.000Z",
                },
              ],
            }),
          );
          return;
        }
        if (typeof message.type === "string" && message.type.startsWith("config/")) {
          const result =
            message.type === "config/area_registry/list"
              ? [{ area_id: "kitchen", name: "Kitchen", floor_id: "main" }]
              : message.type === "config/floor_registry/list"
                ? [{ floor_id: "main", name: "Main", level: 1 }]
                : [];
          socket.send(JSON.stringify({ id: message.id, type: "result", success: true, result }));
          return;
        }
        if (message.type === "subscribe_events") {
          socket.send(JSON.stringify({ id: message.id, type: "result", success: true, result: null }));
          return;
        }
        if (message.type === "call_service") {
          service = message as unknown as Record<string, unknown>;
          socket.send(JSON.stringify({ id: message.id, type: "result", success: true, result: {} }));
        }
      });
    });

    const published: string[] = [];
    const connection = new HaConnection({
      url: `http://127.0.0.1:${port}`,
      token: "token-1",
      onHome: (next) => published.push(next.entities.map((entity) => entity.id).join(",")),
      onConnected: () => undefined,
      log: () => undefined,
    });
    connections.push(connection);
    connection.start();
    await waitFor(() => published.length > 0);
    expect(published.at(-1)).toBe("light.kitchen");
    await connection.callService("light", "turn_on", { brightness_pct: 40 }, { entity_id: "light.kitchen" });
    expect(service).toMatchObject({
      domain: "light",
      service: "turn_on",
      service_data: { brightness_pct: 40 },
      target: { entity_id: "light.kitchen" },
    });
    http.close();
  });
});

async function waitFor(check: () => boolean): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > 4000) throw new Error("Timed out waiting for Home Assistant.");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
