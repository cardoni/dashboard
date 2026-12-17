import type { DashboardConfig, LaundryMachineConfig } from "./types.js";
import { isEntityId } from "./features.js";

export function emptyConfig(): DashboardConfig {
  return {
    internet: {
      reachability: null,
      latency: null,
      jitter: null,
      packetLoss: null,
      download: null,
      upload: null,
      ping: null,
      refreshSpeedtest: false,
    },
    laundry: { washer: null, dryer: null },
    media: { speakers: [], televisions: [] },
    buttons: [],
    hide: [],
  };
}

function optionalId(value: unknown, label: string): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || !isEntityId(value)) {
    throw new Error(`${label} must be an entity id.`);
  }
  return value;
}

function idList(value: unknown, label: string): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error(`${label} must be a list of entity ids.`);
  return value.map((item, index) => {
    if (typeof item !== "string" || !isEntityId(item)) {
      throw new Error(`${label}[${index}] must be an entity id.`);
    }
    return item;
  });
}

function machine(value: unknown, label: string): LaundryMachineConfig | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be a mapping.`);
  }
  const record = value as Record<string, unknown>;
  return {
    status: optionalId(record.status, `${label}.status`),
    runtime: optionalId(record.runtime, `${label}.runtime`),
    power: optionalId(record.power, `${label}.power`),
    door: optionalId(record.door, `${label}.door`),
    finishedAt: optionalId(record.finishedAt, `${label}.finishedAt`),
  };
}

export function parseDashboardConfig(input: unknown): DashboardConfig {
  const config = emptyConfig();
  if (input === undefined || input === null) return config;
  if (typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Dashboard config must be a mapping.");
  }
  const root = input as Record<string, unknown>;

  if (root.internet !== undefined) {
    if (typeof root.internet !== "object" || root.internet === null || Array.isArray(root.internet)) {
      throw new Error("internet must be a mapping.");
    }
    const internet = root.internet as Record<string, unknown>;
    config.internet = {
      reachability: optionalId(internet.reachability, "internet.reachability"),
      latency: optionalId(internet.latency, "internet.latency"),
      jitter: optionalId(internet.jitter, "internet.jitter"),
      packetLoss: optionalId(internet.packetLoss, "internet.packetLoss"),
      download: optionalId(internet.download, "internet.download"),
      upload: optionalId(internet.upload, "internet.upload"),
      ping: optionalId(internet.ping, "internet.ping"),
      refreshSpeedtest: internet.refreshSpeedtest === true,
    };
  }

  if (root.laundry !== undefined) {
    if (typeof root.laundry !== "object" || root.laundry === null || Array.isArray(root.laundry)) {
      throw new Error("laundry must be a mapping.");
    }
    const laundry = root.laundry as Record<string, unknown>;
    config.laundry = {
      washer: machine(laundry.washer, "laundry.washer"),
      dryer: machine(laundry.dryer, "laundry.dryer"),
    };
  }

  if (root.media !== undefined) {
    if (typeof root.media !== "object" || root.media === null || Array.isArray(root.media)) {
      throw new Error("media must be a mapping.");
    }
    const media = root.media as Record<string, unknown>;
    config.media = {
      speakers: idList(media.speakers, "media.speakers"),
      televisions: idList(media.televisions, "media.televisions"),
    };
  }

  if (root.buttons !== undefined) {
    if (typeof root.buttons !== "object" || root.buttons === null || Array.isArray(root.buttons)) {
      throw new Error("buttons must be a mapping.");
    }
    config.buttons = idList((root.buttons as Record<string, unknown>).allow, "buttons.allow");
  }

  config.hide = idList(root.hide, "hide");

  if (config.internet.refreshSpeedtest) {
    const target = config.internet.download ?? config.internet.upload ?? config.internet.ping;
    if (!target) {
      throw new Error("internet.refreshSpeedtest needs a download, upload, or ping entity.");
    }
  }

  return config;
}

export function referencedIds(config: DashboardConfig): Set<string> {
  const machines = [config.laundry.washer, config.laundry.dryer];
  const ids = [
    config.internet.reachability,
    config.internet.latency,
    config.internet.jitter,
    config.internet.packetLoss,
    config.internet.download,
    config.internet.upload,
    config.internet.ping,
    ...machines.flatMap((machine) =>
      machine ? [machine.status, machine.runtime, machine.power, machine.door, machine.finishedAt] : [],
    ),
    ...config.media.speakers,
    ...config.media.televisions,
    ...config.buttons,
  ];
  return new Set(ids.filter((id): id is string => Boolean(id)));
}

export function speedtestEntityIds(config: DashboardConfig): string[] {
  return [config.internet.download, config.internet.upload, config.internet.ping].filter(
    (id): id is string => Boolean(id),
  );
}
