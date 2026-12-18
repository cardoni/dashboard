import { useEffect, useRef, useState } from "react";
import {
  Bell,
  Camera,
  CloudSun,
  Lightbulb,
  Minimize2,
  Music,
  Shield,
  Thermometer,
  WashingMachine,
  type LucideIcon,
} from "lucide-react";
import type { DashboardSnapshot, NavSection } from "../../types/dashboard";
import { humanize } from "../views/controls";

interface KioskOverlayProps {
  open: boolean;
  snapshot: DashboardSnapshot | null;
  connected: boolean;
  onExit: () => void;
  onNavigate: (section: NavSection) => void;
}

export function KioskOverlay({ open, snapshot: home, connected, onExit, onNavigate }: KioskOverlayProps) {
  const [now, setNow] = useState(() => new Date());
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || !open) return;
    if (dialog.showModal) dialog.showModal();
    else dialog.setAttribute("open", "");
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 5000);
    return () => {
      window.clearInterval(timer);
      dialog.close?.();
    };
  }, [open]);
  if (!open) return null;

  function jump(section: NavSection) {
    onExit();
    onNavigate(section);
  }

  const offline = home?.mode === "ha" && (!home.host.ha_connected || !connected);
  const status = !home
    ? "Connecting"
    : home.mode === "demo"
      ? "Demo home"
      : offline
        ? "Readings may be stale"
        : "Live";
  const lights = home?.lights.filter((l) => l.online !== false) ?? [];
  const unavailable = (home?.lights.length ?? 0) - lights.length;
  const cameras = home?.security.cameras ?? [];
  const machines = home?.appliances ?? [];
  const player = home?.media_players.find((p) => p.state === "playing");
  const alerts = home?.alerts ?? [];
  const weather = home?.climate;
  const temperatures = (
    weather?.room_sensors.length
      ? weather.room_sensors.map((s) => s.temperature_f)
      : (weather?.thermostats.map((t) => t.current_temp_f) ?? [])
  ).filter((value): value is number => value != null && Number.isFinite(value));
  const cards: [NavSection, LucideIcon, string, string][] = [];
  if (home?.lights.length)
    cards.push([
      "lights",
      Lightbulb,
      "Lights",
      [
        lights.length && lights.filter((l) => l.is_on).length + " on",
        unavailable && unavailable + " offline",
      ]
        .filter(Boolean)
        .join(" · "),
    ]);
  if (home?.security.alarm_entity_id)
    cards.push(["security", Shield, "Alarm", humanize(home.security.state)]);
  if (cameras.length)
    cards.push([
      "security",
      Camera,
      "Cameras",
      cameras.filter((c) => c.status !== "offline").length + " of " + cameras.length + " online",
    ]);
  for (const a of machines) {
    const time =
      a.status === "running" && a.remaining_minutes != null ? " · " + a.remaining_minutes + " min" : "";
    cards.push([
      "appliances",
      WashingMachine,
      humanize(a.appliance_type),
      a.powered_off ? "Power off" : humanize(a.phase || a.status) + time,
    ]);
  }
  if (player) cards.push(["media", Music, "Now playing", player.media_title || "Playing"]);
  if (alerts.length)
    cards.push([
      "overview",
      Bell,
      "Activity",
      alerts.length + (alerts.length === 1 ? " alert" : " alerts"),
    ]);

  return (
    <dialog className="wall" ref={ref} aria-label="Wall display" onCancel={onExit}>
      <header>
        <div>
          <strong>{home?.home_name ?? "Home"}</strong>
          <small data-stale={offline}>{status}</small>
        </div>
        <button onClick={onExit} aria-label="Exit wall display">
          <Minimize2 size={18} />
          Exit
        </button>
      </header>
      <div className="wall-center">
        <div>
          <time>{now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</time>
          <p>{now.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}</p>
        </div>
        <div className="wall-weather">
          {weather?.outdoor_temp_f != null && (
            <button onClick={() => jump("climate")}>
              <CloudSun size={26} />
              {Math.round(weather.outdoor_temp_f)}°
              <small>{humanize(weather.outdoor_condition || "Outside")}</small>
            </button>
          )}
          {!!temperatures.length && (
            <button onClick={() => jump("climate")}>
              <Thermometer size={26} />
              {Math.round(temperatures.reduce((a, b) => a + b, 0) / temperatures.length)}°
              <small>Inside</small>
            </button>
          )}
        </div>
      </div>
      <footer>
        {cards.map(([id, Icon, title, value], i) => (
          <button key={id + i} onClick={() => jump(id)}>
            <small>
              <Icon size={19} />
              {title}
            </small>
            <span>{value}</span>
          </button>
        ))}
      </footer>
    </dialog>
  );
}
