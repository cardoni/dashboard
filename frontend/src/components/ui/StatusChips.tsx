import { Bell, Lightbulb, Shield, Thermometer, Wifi } from "lucide-react";
import type { DashboardSnapshot, NavSection } from "../../types/dashboard";

interface Props {
  snapshot: DashboardSnapshot;
  alertCount: number;
  onNavigate: (id: NavSection) => void;
}

export function StatusChips({ snapshot: home, onNavigate, alertCount }: Props) {
  const lights = home.lights.filter((light) => light.online !== false);
  const on = lights.filter((light) => light.is_on).length;
  const alarm = home.security.state;
  const temps = home.climate.room_sensors.length
    ? home.climate.room_sensors.map((t) => t.temperature_f)
    : home.climate.thermostats.map((t) => t.current_temp_f).filter((t): t is number => t != null);
  const network = home.network;
  return (
    <nav aria-label="Quick home status" className="quick no-scrollbar">
      {home.security.alarm_entity_id && (
        <button
          data-warning={["triggered", "pending"].includes(alarm)}
          onClick={() => onNavigate("security")}
        >
          <Shield />
          {alarm === "unavailable"
            ? "Alarm unavailable"
            : alarm
                .split("_")
                .map((word) => word[0].toUpperCase() + word.slice(1))
                .join(" ")}
        </button>
      )}
      {!!temps.length && (
        <button onClick={() => onNavigate("climate")}>
          <Thermometer />
          {Math.round(temps.reduce((a, b) => a + b, 0) / temps.length)}° inside
        </button>
      )}
      {!!home.lights.length && (
        <button onClick={() => onNavigate("lights")}>
          <Lightbulb />
          {lights.length ? on + "/" + lights.length + " Lights" : "Lights offline"}
        </button>
      )}
      <button onClick={() => onNavigate("network")} data-warning={network.wan_online === false}>
        <Wifi />
        {network.wan_online === false
          ? "WAN Offline"
          : network.latency_ms == null
            ? "Network"
            : "WAN " + Math.round(network.latency_ms) + "ms"}
      </button>
      {!!alertCount && (
        <button onClick={() => document.getElementById("alerts")?.focus()}>
          <Bell />
          {alertCount} {alertCount === 1 ? "Alert" : "Alerts"}
        </button>
      )}
    </nav>
  );
}
