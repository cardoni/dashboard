/**
 * Shared TypeScript domain models mirroring backend/models.py.
 */

export interface RoomSummary {
  id: string;
  name: string;
  floor: string;
  icon: string;
  temperature_f: number | null;
  humidity_pct: number | null;
  lights_on: number;
  lights_total: number;
  occupancy: boolean | null;
  media_playing: boolean;
}

export type AlarmState =
  | "unavailable"
  | "disarmed"
  | "armed_home"
  | "armed_away"
  | "arming"
  | "pending"
  | "triggered";

export interface SecuritySensor {
  id: string;
  name: string;
  room_id: string;
  sensor_type: "contact" | "motion" | "glass_break" | "smoke" | "flood" | "tamper";
  state: "closed" | "open" | "clear" | "detected" | "triggered" | "unavailable";
  battery_pct: number | null;
  last_changed: string | null;
}

export interface SecurityCamera {
  last_activity?: string | null;
  activity_kind?: "motion" | "ding" | "on_demand" | "activity" | null;
  motion_feed_available?: boolean | null;
  id: string;
  name: string;
  room_id: string;
  status: "online" | "offline" | "recording";
  last_motion: string | null;
  last_event_summary: string | null;
  snapshot_source?: "camera" | "ring_recording";
  snapshot_url: string | null;
  live_view_available?: boolean;
  battery_pct: number | null;
}

export interface RingSummaryItem {
  id: string;
  camera: string;
  timestamp: string;
  summary: string;
  severity: "info" | "attention" | "alert";
}

export interface SecuritySystem {
  alarm_entity_id: string;
  state: AlarmState;
  delay_seconds_remaining: number;
  changed_by: string | null;
  last_changed: string | null;
  pin_required_for_disarm: boolean;
  sensors: SecuritySensor[];
  cameras: SecurityCamera[];
  ring_summaries: RingSummaryItem[];
  ring_summarizer_connected: boolean;
}

export type HvacMode = "off" | "heat" | "cool" | "heat_cool" | "auto" | "fan_only" | "dry";
export type HvacAction = "idle" | "heating" | "cooling" | "fan" | "off" | "drying" | "defrosting" | "preheating";

export interface HistoryPoint {
  timestamp: string;
  value: number;
}

export interface Thermostat {
  id: string;
  name: string;
  room_id: string;
  online?: boolean;
  current_temp_f: number | null;
  target_temp_step_f?: number | null;
  target_temp_f: number | null;
  target_temp_low_f: number | null;
  target_temp_high_f: number | null;
  humidity_pct: number | null;
  hvac_mode: HvacMode | null;
  hvac_action: HvacAction | null;
  hvac_modes?: HvacMode[] | null;
  preset_modes?: string[] | null;
  fan_modes?: string[] | null;
  preset_mode: string | null;
  fan_mode: string | null;
  min_temp_f: number;
  max_temp_f: number;
  history_24h: HistoryPoint[];
}

export interface RoomClimateSensor {
  id: string;
  room_id: string;
  room_name: string;
  temperature_f: number;
  humidity_pct: number | null;
  history_24h: HistoryPoint[];
}

export interface ClimateState {
  thermostats: Thermostat[];
  room_sensors: RoomClimateSensor[];
  outdoor_temp_f: number | null;
  outdoor_condition: string | null;
}

export interface LightEntity {
  online?: boolean;
  id: string;
  name: string;
  room_id: string;
  is_on: boolean;
  brightness_pct: number;
  color_temp_k: number | null;
  min_kelvin: number;
  max_kelvin: number;
  supports_dimming: boolean;
  supports_color_temp: boolean;
  supports_color?: boolean;
  rgb_color?: [number, number, number] | null;
  power_w: number | null;
}

export interface SceneEntity {
  online?: boolean;
  id: string;
  name: string;
  icon: string;
  room_id: string | null;
  description: string;
}

export interface MediaPlayer {
  supported_actions?: string[] | null;
  online?: boolean;
  id: string;
  name: string;
  room_id: string;
  state: "playing" | "paused" | "idle" | "off" | "buffering";
  volume_pct: number | null;
  is_muted: boolean;
  media_title: string | null;
  media_artist: string | null;
  media_album: string | null;
  media_artwork_url: string | null;
  media_duration_s: number | null;
  media_position_s: number | null;
  source: string | null;
  source_list: string[];
  group_leader_id: string | null;
  group_members: string[];
  supports_grouping: boolean;
  grouping_platform?: string | null;
  group_read_only?: boolean;
  ecosystem: "sonos" | "airplay" | "music_assistant" | "chromecast" | "generic";
}

export type ApplianceStatus = "idle" | "running" | "paused" | "done" | "error" | "unavailable";

export interface Appliance {
  remote_start_enabled?: boolean | null;
  start_configured?: boolean;
  powered_off?: boolean;
  supported_actions?: string[] | null;
  id: string;
  name: string;
  appliance_type: "washer" | "dryer" | "dishwasher";
  room_id: string;
  status: ApplianceStatus;
  cycle_name: string | null;
  phase: string | null;
  phases: string[];
  progress_pct: number | null;
  remaining_minutes: number | null;
  door_open: boolean | null;
  power_w: number | null;
  completed_at: string | null;
}

export interface ProbeTarget {
  name: string;
  host: string;
  latency_ms: number | null;
  packet_loss_pct: number;
  online: boolean;
}

export interface NetworkStatus {
  wan_online: boolean | null;
  isp_name: string;
  public_ip_masked: string;
  download_mbps: number | null;
  upload_mbps: number | null;
  latency_ms: number | null;
  jitter_ms: number | null;
  packet_loss_pct: number | null;
  supports_speedtest?: boolean;
  speedtest_provider?: "macos" | "home_assistant" | null;
  dns_blocked_pct: number | null;
  connected_clients: number | null;
  uptime_pct_24h: number | null;
  probes: ProbeTarget[];
  latency_history: HistoryPoint[];
  jitter_history?: HistoryPoint[];
  packet_loss_history?: HistoryPoint[];
  last_speedtest: string | null;
}

export interface HostHealth {
  hostname: string;
  platform: string;
  cpu_pct: number;
  memory_pct: number;
  disk_pct: number;
  uptime_seconds: number | null;
  ha_connected: boolean;
  ha_local?: boolean;
  ha_mode: "demo" | "ha";
  ha_latency_ms: number | null;
  mesh_vpn_status: "connected" | "local_only" | "degraded" | null;
}

export interface IoTDevice {
  id: string;
  name: string;
  room_id: string;
  category: "lock" | "cover" | "plug" | "switch" | "sensor" | "presence";
  state: string;
  requires_confirm: boolean;
  battery_pct: number | null;
  online: boolean;
  power_w: number | null;
  last_seen: string | null;
}

export interface ActivityEvent {
  id: string;
  timestamp: string;
  domain: "security" | "climate" | "lights" | "media" | "appliances" | "network" | "devices" | "system";
  severity: "info" | "warning" | "critical";
  title: string;
  detail: string;
  actor: string;
}

export interface DashboardAlert {
  id: string;
  severity: "info" | "warning" | "critical";
  domain: string;
  title: string;
  message: string;
}

export interface DashboardSnapshot {
  generated_at: string;
  mode: "demo" | "ha";
  home_name: string;
  rooms: RoomSummary[];
  security: SecuritySystem;
  climate: ClimateState;
  lights: LightEntity[];
  light_zones?: { id: string; name: string; light_ids: string[] }[];
  scenes: SceneEntity[];
  media_players: MediaPlayer[];
  appliances: Appliance[];
  network: NetworkStatus;
  host: HostHealth;
  devices: IoTDevice[];
  alerts: DashboardAlert[];
  recent_events: ActivityEvent[];
}

export interface CommandResult {
  ok: boolean;
  message: string;
  entity_id?: string | null;
  details?: Record<string, unknown>;
}

export type NavSection =
  | "overview"
  | "security"
  | "climate"
  | "lights"
  | "media"
  | "appliances"
  | "network"
  | "devices";
