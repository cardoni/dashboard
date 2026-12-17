import { referencedIds } from "./config.js";
import { domainOf } from "./features.js";
import type { DashboardConfig, RawEntity } from "./types.js";

const VISIBLE_DOMAINS = new Set([
  "light",
  "switch",
  "fan",
  "cover",
  "climate",
  "media_player",
  "scene",
  "alarm_control_panel",
  "lock",
  "binary_sensor",
  "sensor",
  "button",
]);

const PRIVATE_DOMAINS = new Set([
  "camera",
  "image",
  "person",
  "device_tracker",
  "zone",
  "script",
  "automation",
  "shell_command",
  "notify",
  "conversation",
  "tts",
  "stt",
]);

export function isHidden(entity: RawEntity, config: DashboardConfig): boolean {
  if (config.hide.includes(entity.id)) return true;
  const domain = domainOf(entity.id);
  if (PRIVATE_DOMAINS.has(domain)) return true;
  if (domain === "button") return !config.buttons.includes(entity.id);
  if (!VISIBLE_DOMAINS.has(domain) && !referencedIds(config).has(entity.id)) return true;
  if (
    (entity.entityCategory === "diagnostic" || entity.entityCategory === "config") &&
    !referencedIds(config).has(entity.id)
  ) {
    return true;
  }
  return false;
}
