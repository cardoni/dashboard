import type { EntityView } from "../domain/types";
import { isMotion, isOpenSensor } from "../domain/selectors";

export function alarmLabel(state: string): string {
  switch (state) {
    case "disarmed":
      return "Disarmed";
    case "armed_home":
      return "Armed home";
    case "armed_away":
      return "Armed away";
    case "arming":
      return "Arming";
    case "pending":
      return "Entry delay";
    case "triggered":
      return "Triggered";
    default:
      return state.replaceAll("_", " ");
  }
}

export function relativeTime(iso: string, now = new Date()): string {
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return "";
  const seconds = Math.max(0, Math.round((now.getTime() - then) / 1000));
  if (seconds < 10) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 36) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

export function clockParts(now: Date): { time: string; date: string } {
  return {
    time: new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(now),
    date: new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(now),
  };
}

export function formatRemaining(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}

export function formatNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

export function sensorSummary(sensors: EntityView[]): string {
  const open = sensors.filter(isOpenSensor).length;
  const motion = sensors.filter(isMotion).length;
  const closed = sensors.filter((sensor) => sensor.deviceClass && ["door", "window", "opening", "garage_door"].includes(sensor.deviceClass) && sensor.state === "off").length;
  const parts = [
    open === 0 ? "All closed" : `${open} open`,
    closed > 0 && open > 0 ? `${closed} closed` : null,
    motion === 0 ? "No motion" : `${motion} motion`,
  ].filter((part): part is string => Boolean(part));
  return parts.join(" · ");
}

export function entityStatus(entity: EntityView): string {
  if (entity.unavailable) return "Unavailable";
  const unit = typeof entity.attributes.unit_of_measurement === "string" ? entity.attributes.unit_of_measurement : "";
  switch (entity.domain) {
    case "light":
    case "switch":
      return entity.state === "on" ? "On" : "Off";
    case "fan": {
      const speed = entity.attributes.percentage;
      return entity.state === "on" && typeof speed === "number" ? `On · ${Math.round(speed)}%` : entity.state === "on" ? "On" : "Off";
    }
    case "cover": {
      const position = entity.attributes.current_position;
      return typeof position === "number" ? `${entity.state} · ${Math.round(position)}%` : entity.state;
    }
    case "lock":
      return entity.state === "locked" ? "Locked" : entity.state === "unlocked" ? "Unlocked" : entity.state;
    case "climate": {
      const target = entity.attributes.temperature;
      return typeof target === "number" ? `${entity.state} · ${formatNumber(target)}°` : entity.state;
    }
    case "media_player": {
      const title = entity.attributes.media_title;
      if (entity.state === "playing" && typeof title === "string") return title;
      return entity.state;
    }
    case "alarm_control_panel":
      return alarmLabel(entity.state);
    case "binary_sensor":
      if (entity.deviceClass && ["door", "window", "opening", "garage_door"].includes(entity.deviceClass)) {
        return entity.state === "on" ? "Open" : "Closed";
      }
      if (entity.deviceClass && ["motion", "occupancy", "moving"].includes(entity.deviceClass)) {
        return entity.state === "on" ? "Motion" : "Clear";
      }
      if (entity.deviceClass === "connectivity") return entity.state === "on" ? "Online" : "Offline";
      if (entity.deviceClass === "smoke" || entity.deviceClass === "gas" || entity.deviceClass === "moisture") {
        return entity.state === "on" ? "Alert" : "Clear";
      }
      return entity.state === "on" ? "On" : "Off";
    case "sensor":
      return `${entity.state}${unit ? ` ${unit}` : ""}`;
    default:
      return entity.state;
  }
}
