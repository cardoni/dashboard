export type Mode = "demo" | "live";

export interface Floor {
  id: string;
  name: string;
  level: number;
}

export interface Area {
  id: string;
  name: string;
  floorId: string | null;
  temperatureEntityId: string | null;
  humidityEntityId: string | null;
}

export interface RawEntity {
  id: string;
  name: string;
  areaId: string | null;
  state: string;
  attributes: Record<string, unknown>;
  lastChanged: string;
  entityCategory?: "config" | "diagnostic" | null;
}

export interface RawHome {
  floors: Floor[];
  areas: Area[];
  entities: RawEntity[];
}

export interface EntityView {
  id: string;
  domain: string;
  name: string;
  areaId: string | null;
  floorId: string | null;
  state: string;
  unavailable: boolean;
  lastChanged: string;
  deviceClass: string | null;
  features: number | null;
  attributes: Record<string, unknown>;
}

export interface HomeSnapshot {
  mode: Mode;
  connected: boolean;
  updatedAt: string;
  floors: Floor[];
  areas: Area[];
  entities: EntityView[];
  speedtestRefresh: boolean;
  config: DashboardConfig;
}

export interface LaundryMachineConfig {
  status: string | null;
  runtime: string | null;
  power: string | null;
  door: string | null;
  finishedAt: string | null;
}

export interface DashboardConfig {
  internet: {
    reachability: string | null;
    latency: string | null;
    jitter: string | null;
    packetLoss: string | null;
    download: string | null;
    upload: string | null;
    ping: string | null;
    refreshSpeedtest: boolean;
  };
  laundry: {
    washer: LaundryMachineConfig | null;
    dryer: LaundryMachineConfig | null;
  };
  media: {
    speakers: string[];
    televisions: string[];
  };
  buttons: string[];
  hide: string[];
}

export type Command =
  | { type: "light.turn_on"; entityId: string; brightnessPct?: number; colorTempKelvin?: number }
  | { type: "light.turn_off"; entityId: string }
  | { type: "switch.turn_on"; entityId: string }
  | { type: "switch.turn_off"; entityId: string }
  | { type: "fan.turn_on"; entityId: string; percentage?: number }
  | { type: "fan.turn_off"; entityId: string }
  | { type: "fan.set_percentage"; entityId: string; percentage: number }
  | { type: "cover.open"; entityId: string }
  | { type: "cover.close"; entityId: string }
  | { type: "cover.set_position"; entityId: string; position: number }
  | { type: "cover.stop"; entityId: string }
  | { type: "climate.set_temperature"; entityId: string; temperature: number }
  | { type: "climate.set_hvac_mode"; entityId: string; hvacMode: string }
  | { type: "climate.set_preset_mode"; entityId: string; presetMode: string }
  | { type: "media.play"; entityId: string }
  | { type: "media.pause"; entityId: string }
  | { type: "media.stop"; entityId: string }
  | { type: "media.next"; entityId: string }
  | { type: "media.previous"; entityId: string }
  | { type: "media.turn_on"; entityId: string }
  | { type: "media.turn_off"; entityId: string }
  | { type: "media.volume"; entityId: string; volume: number }
  | { type: "media.mute"; entityId: string; mute: boolean }
  | { type: "media.join"; entityId: string; members: string[] }
  | { type: "media.unjoin"; entityId: string }
  | { type: "scene.activate"; entityId: string }
  | { type: "alarm.arm_home"; entityId: string; code?: string }
  | { type: "alarm.arm_away"; entityId: string; code?: string }
  | { type: "alarm.disarm"; entityId: string; code?: string }
  | { type: "lock.lock"; entityId: string; code?: string }
  | { type: "lock.unlock"; entityId: string; code?: string }
  | { type: "button.press"; entityId: string }
  | { type: "area.lights"; areaId: string; on: boolean }
  | { type: "floor.lights"; floorId: string; on: boolean }
  | { type: "network.refresh_speedtest" };

export interface HaCall {
  domain: string;
  service: string;
  data: Record<string, unknown>;
  target?: Record<string, unknown>;
}
