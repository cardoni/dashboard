import WebSocket from "ws";
import { haWebsocketUrl } from "../domain/network.js";
import type { Area, Floor, RawEntity, RawHome } from "../domain/types.js";

export interface HaState {
  entity_id: string;
  state: string;
  attributes: Record<string, unknown>;
  last_changed?: string;
  last_updated?: string;
}

interface HaArea {
  area_id: string;
  name: string;
  floor_id?: string | null;
  temperature_entity_id?: string | null;
  humidity_entity_id?: string | null;
}

interface HaDevice {
  id: string;
  area_id?: string | null;
  disabled_by?: string | null;
  name?: string | null;
  name_by_user?: string | null;
}

interface HaEntityReg {
  entity_id: string;
  area_id?: string | null;
  device_id?: string | null;
  disabled_by?: string | null;
  entity_category?: "config" | "diagnostic" | null;
  name?: string | null;
  original_name?: string | null;
}

interface HaFloor {
  floor_id: string;
  name: string;
  level?: number | null;
}

export function normalizeHa(input: {
  states: HaState[];
  areas: HaArea[];
  devices: HaDevice[];
  entities: HaEntityReg[];
  floors: HaFloor[];
}): RawHome {
  const devices = new Map(input.devices.map((device) => [device.id, device]));
  const registry = new Map(input.entities.map((entity) => [entity.entity_id, entity]));
  const entities: RawEntity[] = [];
  for (const state of input.states) {
    const meta = registry.get(state.entity_id);
    if (meta?.disabled_by) continue;
    const device = meta?.device_id ? devices.get(meta.device_id) : undefined;
    if (device?.disabled_by) continue;
    const attributes = state.attributes ?? {};
    const friendly = attributes.friendly_name;
    entities.push({
      id: state.entity_id,
      name:
        (typeof friendly === "string" && friendly) ||
        meta?.name ||
        meta?.original_name ||
        device?.name_by_user ||
        device?.name ||
        state.entity_id,
      areaId: meta?.area_id ?? device?.area_id ?? null,
      state: state.state,
      attributes,
      lastChanged: state.last_changed ?? state.last_updated ?? new Date(0).toISOString(),
      entityCategory: meta?.entity_category ?? null,
    });
  }
  const floors: Floor[] = input.floors.map((floor) => ({
    id: floor.floor_id,
    name: floor.name,
    level: typeof floor.level === "number" ? floor.level : 0,
  }));
  const areas: Area[] = input.areas.map((area) => ({
    id: area.area_id,
    name: area.name,
    floorId: area.floor_id ?? null,
    temperatureEntityId: area.temperature_entity_id ?? null,
    humidityEntityId: area.humidity_entity_id ?? null,
  }));
  return { floors, areas, entities };
}

type Waiter =
  | { kind: "states" | "areas" | "devices" | "entities" | "floors" | "subscribe" | "registries" }
  | { kind: "call"; resolve: () => void; reject: (error: Error) => void; timer: NodeJS.Timeout };

interface HaResult {
  id?: number;
  type?: string;
  success?: boolean;
  result?: unknown;
  error?: { message?: string };
  event?: { event_type?: string; data?: { entity_id?: string; new_state?: HaState | null } };
  ha_version?: string;
}

export class HaConnection {
  private ws: WebSocket | null = null;
  private stopped = false;
  private authFailed = false;
  private attempt = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private nextId = 1;
  private pending = new Map<number, Waiter>();
  private states: HaState[] | null = null;
  private areas: HaArea[] | null = null;
  private devices: HaDevice[] | null = null;
  private entities: HaEntityReg[] | null = null;
  private floors: HaFloor[] | null = null;
  private loggedDisconnect = false;

  constructor(
    private readonly options: {
      url: string;
      token: string;
      onHome: (home: RawHome) => void;
      onConnected: (connected: boolean) => void;
      log: (message: string) => void;
    },
  ) {}

  start(): void {
    this.connect();
  }

  stop(): void {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.rejectCalls(new Error("Home Assistant disconnected."));
    this.ws?.close();
  }

  async callService(
    domain: string,
    service: string,
    data: Record<string, unknown>,
    target?: Record<string, unknown>,
  ): Promise<void> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error("Home Assistant is disconnected.");
    }
    const id = this.nextId++;
    const payload: Record<string, unknown> = {
      id,
      type: "call_service",
      domain,
      service,
      service_data: data,
    };
    if (target) payload.target = target;
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error("Home Assistant did not answer."));
      }, 15000);
      timer.unref?.();
      this.pending.set(id, { kind: "call", resolve, reject, timer });
      this.ws?.send(JSON.stringify(payload));
    });
  }

  private connect(): void {
    if (this.stopped || this.authFailed) return;
    const ws = new WebSocket(haWebsocketUrl(this.options.url));
    this.ws = ws;
    ws.on("message", (data) => {
      this.onMessage(data.toString());
    });
    ws.on("close", () => {
      this.options.onConnected(false);
      this.rejectCalls(new Error("Home Assistant disconnected."));
      this.clearSync();
      if (!this.loggedDisconnect && !this.authFailed) {
        this.options.log("Home Assistant disconnected.");
        this.loggedDisconnect = true;
      }
      if (!this.stopped && !this.authFailed) this.schedule();
    });
    ws.on("error", () => {
      ws.close();
    });
  }

  private schedule(): void {
    const delay = Math.min(30000, 1000 * 2 ** Math.min(this.attempt, 5));
    this.attempt += 1;
    this.reconnectTimer = setTimeout(() => this.connect(), delay);
    this.reconnectTimer.unref?.();
  }

  private clearSync(): void {
    for (const [id, waiter] of this.pending) {
      if (waiter.kind === "call") continue;
      this.pending.delete(id);
    }
    this.states = null;
    this.areas = null;
    this.devices = null;
    this.entities = null;
    this.floors = null;
  }

  private rejectCalls(error: Error): void {
    for (const [id, waiter] of this.pending) {
      if (waiter.kind !== "call") continue;
      clearTimeout(waiter.timer);
      waiter.reject(error);
      this.pending.delete(id);
    }
  }

  private send(type: string, kind: Waiter["kind"], extra?: Record<string, unknown>): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const id = this.nextId++;
    this.pending.set(id, { kind } as Waiter);
    this.ws.send(JSON.stringify({ id, type, ...extra }));
  }

  private requestInitial(): void {
    this.send("get_states", "states");
    this.send("config/area_registry/list", "areas");
    this.send("config/device_registry/list", "devices");
    this.send("config/entity_registry/list", "entities");
    this.send("config/floor_registry/list", "floors");
    this.send("subscribe_events", "subscribe", { event_type: "state_changed" });
    for (const eventType of [
      "area_registry_updated",
      "device_registry_updated",
      "entity_registry_updated",
      "floor_registry_updated",
    ]) {
      this.send("subscribe_events", "subscribe", { event_type: eventType });
    }
  }

  private publish(): void {
    if (!this.states || !this.areas || !this.devices || !this.entities || !this.floors) return;
    this.options.onConnected(true);
    this.loggedDisconnect = false;
    this.attempt = 0;
    this.options.onHome(
      normalizeHa({
        states: this.states,
        areas: this.areas,
        devices: this.devices,
        entities: this.entities,
        floors: this.floors,
      }),
    );
  }

  private onMessage(raw: string): void {
    let message: HaResult;
    try {
      message = JSON.parse(raw) as HaResult;
    } catch {
      return;
    }
    if (message.type === "auth_required") {
      this.ws?.send(JSON.stringify({ type: "auth", access_token: this.options.token }));
      return;
    }
    if (message.type === "auth_invalid") {
      this.authFailed = true;
      this.options.log("Home Assistant rejected the token.");
      this.ws?.close();
      return;
    }
    if (message.type === "auth_ok") {
      this.requestInitial();
      return;
    }
    if (message.type === "ping") {
      this.ws?.send(JSON.stringify({ type: "pong", id: message.id }));
      return;
    }
    if (message.type === "event") {
      this.onEvent(message);
      return;
    }
    if (message.type === "result" && typeof message.id === "number") {
      this.onResult(message.id, message);
    }
  }

  private onResult(id: number, message: HaResult): void {
    const waiter = this.pending.get(id);
    if (!waiter) return;
    this.pending.delete(id);
    if (waiter.kind === "call") {
      clearTimeout(waiter.timer);
      if (message.success) waiter.resolve();
      else waiter.reject(new Error(this.safeError(message.error?.message)));
      return;
    }
    if (waiter.kind === "subscribe") return;
    if (!message.success && waiter.kind !== "floors") {
      this.options.log("Home Assistant sync failed.");
      this.ws?.close();
      return;
    }
    const value = message.success && Array.isArray(message.result) ? message.result : [];
    if (waiter.kind === "states") this.states = value as HaState[];
    if (waiter.kind === "areas") this.areas = value as HaArea[];
    if (waiter.kind === "devices") this.devices = value as HaDevice[];
    if (waiter.kind === "entities") this.entities = value as HaEntityReg[];
    if (waiter.kind === "floors") this.floors = value as HaFloor[];
    this.publish();
  }

  private onEvent(message: HaResult): void {
    const eventType = message.event?.event_type ?? "";
    if (eventType === "state_changed" && this.states) {
      const entityId = message.event?.data?.entity_id;
      const next = message.event?.data?.new_state;
      if (!entityId) return;
      if (!next) this.states = this.states.filter((state) => state.entity_id !== entityId);
      else {
        const index = this.states.findIndex((state) => state.entity_id === entityId);
        if (index === -1) this.states.push(next);
        else this.states[index] = next;
      }
      this.publish();
      return;
    }
    if (eventType.endsWith("_registry_updated")) {
      this.areas = null;
      this.devices = null;
      this.entities = null;
      this.floors = null;
      this.send("config/area_registry/list", "areas");
      this.send("config/device_registry/list", "devices");
      this.send("config/entity_registry/list", "entities");
      this.send("config/floor_registry/list", "floors");
    }
  }

  private safeError(message: string | undefined): string {
    const text = (message ?? "Home Assistant rejected the command.").replaceAll(this.options.token, "[redacted]");
    return text.slice(0, 180);
  }
}
