import { useState } from "react";
import {
  ArrowUpRight,
  Bath,
  Bed,
  Bell,
  Car,
  ChevronRight,
  CloudSun,
  DoorOpen,
  Film,
  House,
  Lamp,
  TreePine,
  Laptop,
  Lightbulb,
  Moon,
  Music2,
  Power,
  Sofa,
  Sparkles,
  Sun,
  Utensils,
  WashingMachine,
  type LucideIcon,
} from "lucide-react";
import type { NavSection, RoomSummary } from "../../types/dashboard";
import { cameraActivity, cameraName, CommandButton, useCommand, type ViewProps } from "./controls";
import { StatusChips } from "../ui/StatusChips";
import { Connections } from "../ui/Connections";
import { Hillside } from "../ui/Hillside";

type OverviewProps = ViewProps & { onNavigate: (id: NavSection, room?: string) => void };
const icons: Record<string, LucideIcon> = {
  sofa: Sofa,
  bed: Bed,
  laptop: Laptop,
  shirt: WashingMachine,
  car: Car,
  "door-open": DoorOpen,
  utensils: Utensils,
  sun: Sun,
  sunrise: Sun,
  moon: Moon,
  film: Film,
  power: Power,
};

function Room({ room, snapshot, actions, onNavigate }: OverviewProps & { room: RoomSummary }) {
  const matches: [RegExp, LucideIcon][] = [
    [/bed|guest|nursery/i, Bed],
    [/dining|kitchen/i, Utensils],
    [/family|living|lounge|den/i, Sofa],
    [/office|study/i, Laptop],
    [/entry|hall/i, DoorOpen],
    [/bath/i, Bath],
    [/laundry/i, WashingMachine],
    [/garden|patio|outside|yard|outdoor/i, TreePine],
    [/garage/i, Car],
    [/closet/i, Lamp],
  ];
  const Icon = icons[room.icon] ?? matches.find(([pattern]) => pattern.test(room.name))?.[1] ?? House;
  const lights = snapshot.lights.filter((l) => l.room_id === room.id && l.online !== false);
  const on = lights.filter((l) => l.is_on).length;
  const { busy, run } = useCommand();
  const detail = [
    room.temperature_f != null && Math.round(room.temperature_f) + "°",
    room.humidity_pct != null && Math.round(room.humidity_pct) + "%",
    room.occupancy && "Occupied",
  ]
    .filter(Boolean)
    .join(" · ");
  const route = room.lights_total
    ? "lights"
    : snapshot.appliances.some((a) => a.room_id === room.id)
      ? "appliances"
      : snapshot.security.cameras.some((c) => c.room_id === room.id)
        ? "security"
        : room.media_playing
          ? "media"
          : room.temperature_f != null
            ? "climate"
            : "devices";
  return (
    <article className="room surface" data-lit={on > 0}>
      <div className="room-top">
        <Icon size={24} strokeWidth={1.7} />
        {room.media_playing && (
          <button aria-label={"Music in " + room.name} onClick={() => onNavigate("media")}>
            <Music2 size={15} />
          </button>
        )}
        {!!room.lights_total && (
          <button
            role="switch"
            aria-checked={on > 0}
            aria-label={room.name + " lights"}
            className="light-toggle"
            disabled={busy || !lights.length}
            aria-busy={busy}
            onClick={() => void run(() => actions.controlRoomLights(room.id, !on))}
          >
            <Lightbulb size={18} fill={on ? "currentColor" : "none"} />
          </button>
        )}
      </div>
      <button className="room-body" onClick={() => onNavigate(route, room.id)}>
        <strong>{room.name}</strong>
        <span>{detail || room.floor}</span>
        <small>
          {room.lights_total
            ? !lights.length
              ? "Lights unavailable"
              : on
                ? on + (on === 1 ? " light on" : " lights on")
                : "Lights off"
            : room.media_playing
              ? "Playing"
              : "Details"}{" "}
          <ChevronRight size={14} />
        </small>
      </button>
    </article>
  );
}

export function OverviewView(props: OverviewProps) {
  const { snapshot: home, actions, onNavigate } = props;
  const [floor, setFloor] = useState("");
  const [expanded, setExpanded] = useState(false);
  const areas = home.rooms.filter(
    (r) => r.id !== "unassigned" || r.lights_total || r.media_playing || r.temperature_f != null,
  );
  const floors = [...new Set(areas.map((r) => r.floor).filter(Boolean))];
  const rooms = floor && floors.includes(floor) ? areas.filter((r) => r.floor === floor) : areas;
  const now = new Date(home.generated_at);
  const hour = now.getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const weather = home.climate;
  const lights = home.lights.filter((l) => l.online !== false);
  const on = lights.filter((l) => l.is_on).length;
  const offline = home.devices.filter((d) => !d.online && !home.alerts.some((a) => a.id.includes(d.id)));
  const alerts = [
    ...home.alerts,
    ...(home.host.ha_connected && lights.length < home.lights.length
      ? [
          {
            id: "lights-offline",
            severity: "warning",
            domain: "devices",
            title: home.lights.length - lights.length + " lights unavailable",
            message: "Check power or the bridge connection.",
          },
        ]
      : []),
    ...offline.map((d) => ({
      id: d.id,
      severity: "warning",
      domain: "devices",
      title: d.name + " offline",
      message: "Check the connection.",
    })),
  ].sort((a, b) => Number(b.severity === "critical") - Number(a.severity === "critical"));
  const sensors = [...home.security.cameras].sort(
    (a, b) => Date.parse(b.last_activity ?? "1970-01-01") - Date.parse(a.last_activity ?? "1970-01-01"),
  );
  return (
    <div className="overview">
      <div className="vista">
        <Hillside lit={on / Math.max(lights.length, 1)} />
        <div className="welcome">
          <span>
            {now.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
          </span>
          <h2>{greeting}</h2>
          <div>
            {weather.outdoor_temp_f != null && (
              <button onClick={() => onNavigate("climate")}>
                <CloudSun size={20} />
                {Math.round(weather.outdoor_temp_f)}° {weather.outdoor_condition?.replaceAll("_", " ")}
              </button>
            )}
            {home.mode === "demo" ? (
              <span>Simulated devices</span>
            ) : (
              <span>{home.host.ha_connected ? home.home_name : "Home Assistant offline"}</span>
            )}
          </div>
        </div>
      </div>
      <StatusChips snapshot={home} alertCount={alerts.length} onNavigate={onNavigate} />
      <div className="overview-grid">
        <div className="overview-stack">
          {!!home.scenes.length && (
            <section aria-label="Quick scenes">
              <div className="block-head">
                <h2>Scenes</h2>
                <button onClick={() => onNavigate("lights")}>
                  View all <ChevronRight />
                </button>
              </div>
              <div className="scene-grid no-scrollbar">
                {home.scenes.slice(0, 5).map((scene) => {
                  const Icon =
                    icons[scene.icon] ??
                    (/relax|night|rest/i.test(scene.name)
                      ? Moon
                      : /bright|day|sun/i.test(scene.name)
                        ? Sun
                        : Sparkles);
                  return (
                    <CommandButton
                      key={scene.id}
                      className="scene surface"
                      disabled={scene.online === false}
                      guard={
                        home.mode === "ha"
                          ? {
                              title: scene.name,
                              description: scene.description || "Run this scene in your home?",
                              confirmLabel: "Run scene",
                            }
                          : undefined
                      }
                      onRun={(pin, confirmed) => actions.activateScene(scene.id, pin, confirmed)}
                    >
                      <Icon size={21} />
                      <span>{scene.name}</span>
                    </CommandButton>
                  );
                })}
              </div>
            </section>
          )}
          <section aria-label="Rooms by Floor">
            <div className="block-head">
              <h2>Rooms</h2>
              {floors.length > 1 && (
                <select
                  aria-label="Filter rooms by floor"
                  value={floor}
                  onChange={(e) => setFloor(e.target.value)}
                >
                  <option value="">All floors</option>
                  {floors.map((value) => (
                    <option key={value}>{value}</option>
                  ))}
                </select>
              )}
            </div>
            <div className="room-grid">
              {rooms.map((room) => (
                <Room {...props} room={room} key={room.id} />
              ))}
            </div>
            {!rooms.length && (
              <p className="surface empty-message">
                Assign rooms in Home Assistant, then refresh the dashboard mapping.
              </p>
            )}
          </section>
        </div>
        <div className="overview-stack">
          <section id="alerts" aria-label="Active Alerts" tabIndex={-1}>
            <div className="block-head">
              <h2>Activity</h2>
              {alerts.length > 3 && (
                <button onClick={() => setExpanded(!expanded)}>
                  {expanded ? "Show less" : "Show all " + alerts.length}
                </button>
              )}
            </div>
            <div className="surface list-card">
              {alerts.slice(0, expanded ? undefined : 3).map((a) => (
                <button
                  key={a.id}
                  data-level={a.severity}
                  onClick={() => onNavigate(a.domain === "system" ? "network" : (a.domain as NavSection))}
                >
                  <Bell size={18} />
                  <span>
                    <strong>{a.title}</strong>
                    <small>{a.message}</small>
                  </span>
                  <ChevronRight size={16} />
                </button>
              ))}
              {!alerts.length && <p className="empty-message">No active alerts</p>}
            </div>
          </section>
          {home.mode === "ha" && <Connections {...props} />}
          {!!home.appliances.length && (
            <section>
              <div className="block-head">
                <h2>Laundry</h2>
                <button aria-label="Open laundry" onClick={() => onNavigate("appliances")}>
                  <ArrowUpRight />
                </button>
              </div>
              <div className="surface list-card">
                {home.appliances.map((a) => (
                  <button key={a.id} onClick={() => onNavigate("appliances")}>
                    <WashingMachine size={22} />
                    <span>
                      <strong>{a.name}</strong>
                      <small>
                        {a.powered_off
                          ? "Power off"
                          : a.phase || (a.status === "done" ? "Cycle complete" : a.status)}
                      </small>
                      {a.status === "running" && a.progress_pct != null && (
                        <progress max={100} value={a.progress_pct} aria-label={a.name + " progress"} />
                      )}
                    </span>
                    {a.status === "running" && a.remaining_minutes != null ? (
                      <b>{a.remaining_minutes} min</b>
                    ) : (
                      <ChevronRight size={16} />
                    )}
                  </button>
                ))}
              </div>
            </section>
          )}
          {!!sensors.length && (
            <section>
              <div className="block-head">
                <h2>Cameras</h2>
                <button onClick={() => onNavigate("security")}>
                  View all <ChevronRight />
                </button>
              </div>
              <div className="surface list-card">
                {sensors.slice(0, 3).map((c) => (
                  <button key={c.id} onClick={() => onNavigate("security", c.id)}>
                    <i data-status={c.status === "offline" ? "Hub offline" : "Live"} />
                    <span>
                      <strong>{cameraName(c)}</strong>
                      <small>{c.status === "offline" ? "Offline" : (cameraActivity(c) ?? c.status)}</small>
                    </span>
                    <ChevronRight size={16} />
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
