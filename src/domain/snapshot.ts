import { isHidden } from "./classify.js";
import { domainOf } from "./features.js";
import type { DashboardConfig, EntityView, HomeSnapshot, Mode, RawEntity, RawHome } from "./types.js";

const ATTRIBUTE_KEYS = new Set([
  "brightness",
  "color_temp_kelvin",
  "min_color_temp_kelvin",
  "max_color_temp_kelvin",
  "temperature",
  "current_temperature",
  "hvac_modes",
  "hvac_action",
  "preset_mode",
  "preset_modes",
  "min_temp",
  "max_temp",
  "temperature_unit",
  "volume_level",
  "is_volume_muted",
  "media_title",
  "media_artist",
  "media_album_name",
  "group_members",
  "current_position",
  "code_format",
  "code_arm_required",
  "unit_of_measurement",
  "percentage",
  "remaining_seconds",
  "duration_seconds",
]);

function copyAttributes(entity: RawEntity): Record<string, unknown> {
  const attributes: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(entity.attributes)) {
    if (!ATTRIBUTE_KEYS.has(key)) continue;
    if (key === "group_members") {
      attributes[key] = Array.isArray(value) ? value.filter((item) => typeof item === "string") : [];
      continue;
    }
    attributes[key] = value;
  }
  if (typeof entity.attributes.entity_picture === "string" && entity.attributes.entity_picture.length > 0) {
    attributes.entity_picture = `/api/media/${entity.id}`;
  }
  return attributes;
}

export function presentEntity(entity: RawEntity, areas: RawHome["areas"]): EntityView {
  const area = entity.areaId ? areas.find((item) => item.id === entity.areaId) : undefined;
  const features = entity.attributes.supported_features;
  const deviceClass = entity.attributes.device_class;
  return {
    id: entity.id,
    domain: domainOf(entity.id),
    name: entity.name,
    areaId: entity.areaId,
    floorId: area?.floorId ?? null,
    state: entity.state,
    unavailable:
      entity.state === "unavailable" || (entity.state === "unknown" && domainOf(entity.id) !== "scene"),
    lastChanged: entity.lastChanged,
    deviceClass: typeof deviceClass === "string" ? deviceClass : null,
    features: typeof features === "number" ? features : null,
    attributes: copyAttributes(entity),
  };
}

export function buildSnapshot(
  home: RawHome,
  config: DashboardConfig,
  options: { mode: Mode; connected: boolean; now: Date },
): HomeSnapshot {
  const entities = home.entities
    .filter((entity) => !isHidden(entity, config))
    .map((entity) => presentEntity(entity, home.areas))
    .sort((a, b) => a.name.localeCompare(b.name));
  const floors = [...home.floors].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
  const areas = [...home.areas].sort((a, b) => a.name.localeCompare(b.name));
  return {
    mode: options.mode,
    connected: options.connected,
    updatedAt: options.now.toISOString(),
    floors,
    areas,
    entities,
    speedtestRefresh: config.internet.refreshSpeedtest,
    config,
  };
}
