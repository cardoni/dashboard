import type { Area, DashboardConfig, EntityView, Floor, LaundryMachineConfig } from "./types";

const OPEN_CLASSES = new Set(["door", "window", "opening", "garage_door"]);
const MOTION_CLASSES = new Set(["motion", "occupancy", "moving"]);
const SECURITY_CLASSES = new Set([
  "door",
  "window",
  "opening",
  "garage_door",
  "motion",
  "occupancy",
  "moving",
  "tamper",
  "gas",
  "smoke",
  "moisture",
  "safety",
  "vibration",
  "sound",
]);

export function areaName(areas: Area[], areaId: string | null): string {
  if (!areaId) return "Unassigned";
  return areas.find((area) => area.id === areaId)?.name ?? "Unassigned";
}

export function entitiesByDomain(entities: EntityView[], domain: string): EntityView[] {
  return entities.filter((entity) => entity.domain === domain);
}

export function alarmPanel(entities: EntityView[]): EntityView | null {
  return entities.find((entity) => entity.domain === "alarm_control_panel") ?? null;
}

export function securitySensors(entities: EntityView[], config?: DashboardConfig): EntityView[] {
  const applianceDoors = new Set(
    [config?.laundry.washer?.door, config?.laundry.dryer?.door].filter((id): id is string => Boolean(id)),
  );
  return entities.filter(
    (entity) =>
      entity.domain === "binary_sensor" &&
      entity.deviceClass &&
      SECURITY_CLASSES.has(entity.deviceClass) &&
      !applianceDoors.has(entity.id),
  );
}

export function locks(entities: EntityView[]): EntityView[] {
  return entitiesByDomain(entities, "lock");
}

export function isOpenSensor(entity: EntityView): boolean {
  return Boolean(entity.deviceClass && OPEN_CLASSES.has(entity.deviceClass) && entity.state === "on");
}

export function isMotion(entity: EntityView): boolean {
  return Boolean(entity.deviceClass && MOTION_CLASSES.has(entity.deviceClass) && entity.state === "on");
}

export function thermostats(entities: EntityView[]): EntityView[] {
  return entitiesByDomain(entities, "climate");
}

export function temperatureSensors(entities: EntityView[]): EntityView[] {
  return entities.filter((entity) => entity.domain === "sensor" && entity.deviceClass === "temperature");
}

export function humiditySensors(entities: EntityView[]): EntityView[] {
  return entities.filter((entity) => entity.domain === "sensor" && entity.deviceClass === "humidity");
}

export function lights(entities: EntityView[]): EntityView[] {
  return entitiesByDomain(entities, "light");
}

export function lightsOn(entities: EntityView[]): EntityView[] {
  return lights(entities).filter((entity) => entity.state === "on");
}

export function scenes(entities: EntityView[]): EntityView[] {
  return entitiesByDomain(entities, "scene");
}

export function covers(entities: EntityView[]): EntityView[] {
  return entitiesByDomain(entities, "cover");
}

export function fans(entities: EntityView[]): EntityView[] {
  return entitiesByDomain(entities, "fan");
}

export function switches(entities: EntityView[]): EntityView[] {
  return entitiesByDomain(entities, "switch");
}

export function roomTemperature(area: Area, entities: EntityView[]): EntityView | null {
  if (area.temperatureEntityId) {
    const named = entities.find((entity) => entity.id === area.temperatureEntityId);
    if (named) return named;
  }
  return (
    entities.find(
      (entity) => entity.areaId === area.id && entity.domain === "sensor" && entity.deviceClass === "temperature",
    ) ?? null
  );
}

export function floorsWithAreas(floors: Floor[], areas: Area[]): Array<{ floor: Floor | null; areas: Area[] }> {
  const grouped: Array<{ floor: Floor | null; areas: Area[] }> = floors.map((floor) => ({
    floor,
    areas: areas.filter((area) => area.floorId === floor.id),
  }));
  const loose = areas.filter((area) => !area.floorId || !floors.some((floor) => floor.id === area.floorId));
  if (loose.length > 0) grouped.push({ floor: null, areas: loose });
  return grouped.filter((group) => group.areas.length > 0);
}

function numberAttr(entity: EntityView | null | undefined, key: string): number | null {
  if (!entity) return null;
  const value = entity.attributes[key];
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return null;
}

export interface LaundryView {
  role: "washer" | "dryer";
  name: string;
  phase: "idle" | "running" | "finished" | "unknown";
  remainingSeconds: number | null;
  durationSeconds: number | null;
  runtime: string | null;
  power: string | null;
  door: "open" | "closed" | null;
  finishedAt: string | null;
}

function phaseOf(state: string | undefined, power: number | null): LaundryView["phase"] {
  const normalized = (state ?? "").toLowerCase();
  if (["running", "on", "cleaning", "drying", "active", "started"].includes(normalized)) return "running";
  if (["finished", "complete", "completed", "done"].includes(normalized)) return "finished";
  if (["idle", "off", "standby", "ready", "none"].includes(normalized)) return "idle";
  if (power !== null && power > 5) return "running";
  if (!state) return "unknown";
  return "unknown";
}

function machineView(
  role: LaundryView["role"],
  config: LaundryMachineConfig,
  entities: EntityView[],
): LaundryView | null {
  const status = config.status ? entities.find((entity) => entity.id === config.status) : undefined;
  const runtime = config.runtime ? entities.find((entity) => entity.id === config.runtime) : undefined;
  const power = config.power ? entities.find((entity) => entity.id === config.power) : undefined;
  const door = config.door ? entities.find((entity) => entity.id === config.door) : undefined;
  const finished = config.finishedAt ? entities.find((entity) => entity.id === config.finishedAt) : undefined;
  if (!status && !power) return null;
  const powerNumber = power ? Number(power.state) : null;
  const phase = phaseOf(status?.state, Number.isFinite(powerNumber) ? powerNumber : null);
  const unit = power?.attributes.unit_of_measurement;
  return {
    role,
    name: status?.name ?? (role === "washer" ? "Washer" : "Dryer"),
    phase,
    remainingSeconds: numberAttr(status, "remaining_seconds"),
    durationSeconds: numberAttr(status, "duration_seconds"),
    runtime: runtime && runtime.state !== "unknown" && runtime.state !== "unavailable" ? runtime.state : null,
    power: power && power.state !== "unavailable" ? `${power.state}${unit ? ` ${unit}` : ""}` : null,
    door: door ? (door.state === "on" ? "open" : door.state === "off" ? "closed" : null) : null,
    finishedAt:
      finished && finished.state !== "unknown" && finished.state !== "unavailable" && finished.state !== "none"
        ? finished.state
        : null,
  };
}

export function laundry(entities: EntityView[], config: DashboardConfig): LaundryView[] {
  const views = [
    config.laundry.washer ? machineView("washer", config.laundry.washer, entities) : null,
    config.laundry.dryer ? machineView("dryer", config.laundry.dryer, entities) : null,
  ];
  return views.filter((view): view is LaundryView => Boolean(view));
}

export function speakers(entities: EntityView[], config: DashboardConfig): EntityView[] {
  const televisions = new Set(config.media.televisions);
  const players = entities.filter((entity) => entity.domain === "media_player" && !televisions.has(entity.id));
  if (config.media.speakers.length === 0) return players;
  const wanted = new Set(config.media.speakers);
  const matched = players.filter((entity) => wanted.has(entity.id));
  return matched.length > 0 ? matched : players;
}

export function nowPlaying(entities: EntityView[]): EntityView | null {
  const playing = entities.filter((entity) => entity.domain === "media_player" && entity.state === "playing");
  const members = new Set(
    playing.flatMap((entity) =>
      Array.isArray(entity.attributes.group_members)
        ? entity.attributes.group_members.filter((item): item is string => typeof item === "string")
        : [],
    ),
  );
  const leaders = playing.filter((entity) => !members.has(entity.id));
  return leaders[0] ?? playing[0] ?? null;
}

export interface InternetView {
  up: boolean | null;
  latency: string | null;
  jitter: string | null;
  packetLoss: string | null;
  download: string | null;
  upload: string | null;
  ping: string | null;
  refreshable: boolean;
}

function measure(entity: EntityView | undefined): string | null {
  if (!entity || entity.unavailable) return null;
  const unit = entity.attributes.unit_of_measurement;
  return `${entity.state}${unit ? ` ${unit}` : ""}`;
}

export function internet(entities: EntityView[], config: DashboardConfig): InternetView {
  const byId = (id: string | null) => (id ? entities.find((entity) => entity.id === id) : undefined);
  const reachability = byId(config.internet.reachability);
  return {
    up: reachability ? (reachability.unavailable ? null : reachability.state === "on") : null,
    latency: measure(byId(config.internet.latency)),
    jitter: measure(byId(config.internet.jitter)),
    packetLoss: measure(byId(config.internet.packetLoss)),
    download: measure(byId(config.internet.download)),
    upload: measure(byId(config.internet.upload)),
    ping: measure(byId(config.internet.ping)),
    refreshable: config.internet.refreshSpeedtest,
  };
}

export function networkDevices(entities: EntityView[], config: DashboardConfig): EntityView[] {
  return entities.filter(
    (entity) =>
      entity.domain === "binary_sensor" &&
      entity.deviceClass === "connectivity" &&
      entity.id !== config.internet.reachability,
  );
}

export function groupMembers(entity: EntityView): string[] {
  const value = entity.attributes.group_members;
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

export function brightnessPct(entity: EntityView): number | null {
  const value = entity.attributes.brightness;
  if (typeof value !== "number") return null;
  return Math.round((value / 255) * 100);
}
