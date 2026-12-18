import { useState } from "react";
import { ChevronRight, DoorClosed, Lock, LockOpen, Plug, Radar, ToggleLeft, UserRound } from "lucide-react";
import type { DeviceCommandPayload } from "../../api/client";
import type { DashboardSnapshot, IoTDevice, NavSection } from "../../types/dashboard";
import { GlassCard } from "../ui/GlassCard";
import { cameraName, CommandButton, humanize, roomName, when, type ViewProps } from "./controls";

export interface DevicesViewProps extends ViewProps {
  onNavigate?: (id: NavSection, room?: string) => void;
}

const categories = {
  lock: { label: "Locks", icon: Lock },
  cover: { label: "Covers", icon: DoorClosed },
  plug: { label: "Plugs", icon: Plug },
  switch: { label: "Switches", icon: ToggleLeft },
  sensor: { label: "Sensors", icon: Radar },
  presence: { label: "Presence", icon: UserRound },
};

const sections = {
  lights: "Lights",
  security: "Security",
  appliances: "Laundry",
  media: "Media",
  climate: "Climate",
};

interface Reading {
  id: string;
  name: string;
  room_id: string;
  battery_pct?: number | null;
  online?: boolean;
  category: keyof typeof sections;
  state: string;
}

function inventory(home: DashboardSnapshot): Reading[] {
  const items: Reading[] = [];
  for (const light of home.lights) {
    items.push({ ...light, category: "lights", state: light.is_on ? "on" : "off" });
  }
  for (const sensor of home.security.sensors) items.push({ ...sensor, category: "security" });
  for (const camera of home.security.cameras)
    items.push({ ...camera, name: cameraName(camera), category: "security", state: camera.status });
  for (const item of home.appliances)
    items.push({ ...item, category: "appliances", state: item.powered_off ? "power_off" : item.status });
  for (const player of home.media_players) items.push({ ...player, category: "media" });
  for (const zone of home.climate.thermostats) {
    const state = zone.current_temp_f == null ? zone.hvac_mode ?? "unavailable" : `${zone.current_temp_f}°F`;
    items.push({ ...zone, category: "climate", state });
  }
  for (const sensor of home.climate.room_sensors) {
    items.push({
      ...sensor,
      category: "climate",
      name: sensor.room_name,
      state: `${sensor.temperature_f}°F`,
    });
  }
  const existing = new Set(home.devices.map((item) => item.id));
  return items.filter((item) => !existing.has(item.id));
}

function offline(item: Reading | IoTDevice) {
  return item.online === false || ["unknown", "unavailable", "offline"].includes(item.state);
}

function Watchdog({ items }: { items: (Reading | IoTDevice)[] }) {
  const warnings = items.flatMap((item) => {
    const battery = item.battery_pct;
    const reasons = [
      offline(item) && "Offline / Unavailable",
      battery != null && battery <= 20 && `Low battery (${battery}%)`,
    ]
      .filter(Boolean)
      .join(" · ");
    return reasons ? [{ id: item.id, name: item.name, reasons }] : [];
  });

  if (!warnings.length) return null;
  return (
    <GlassCard highlight="amber">
      <section aria-label="Battery and connection alerts">
        <h2>Needs attention</h2>
        <ul className="detail-small-grid mt-4">
          {warnings.map((item) => (
            <li key={item.id}>
              <p className="font-medium">{item.name}</p>
              <p className="detail-warm text-sm">{item.reasons}</p>
            </li>
          ))}
        </ul>
      </section>
    </GlassCard>
  );
}

// Only offer an explicit transition from a known, stable state.
function nextAction(device: IoTDevice): DeviceCommandPayload["action"] | null {
  if (!device.online) return null;
  const { category, state } = device;
  if (category === "lock") return state === "locked" ? "unlock" : state === "unlocked" ? "lock" : null;
  if (category === "cover") return state === "open" ? "close" : state === "closed" ? "open" : null;
  if (category === "switch" || category === "plug") {
    return state === "on" ? "turn_off" : state === "off" ? "turn_on" : null;
  }
  return null;
}

function DeviceCard({ snapshot, actions, device }: ViewProps & { device: IoTDevice }) {
  const { id, name, state, category, battery_pct, power_w } = device;
  const Icon = category === "lock" && state === "unlocked" ? LockOpen : categories[category].icon;
  const room = roomName(snapshot, device.room_id);
  const action = nextAction(device);
  const guarded =
    action === "open" ||
    action === "unlock" ||
    (device.requires_confirm && (category === "switch" || category === "plug"));
  const lastSeen = when(device.last_seen);
  const readings = [
    battery_pct != null && `Battery ${battery_pct}%`,
    power_w != null && `${power_w} W`,
    lastSeen && `Last seen ${lastSeen}`,
  ].filter(Boolean);
  return (
    <GlassCard className="h-full">
      <section className="flex flex-col h-full gap-4" aria-label={name}>
        <div className="flex items-center gap-3">
          <Icon size={22} className="detail-warm shrink-0" aria-hidden />
          <div>
            <h3>{name}</h3>
            <p className="detail-note">
              {room} · {humanize(category)}
            </p>
          </div>
        </div>
        {readings.length > 0 && <p className="detail-note">{readings.join(" · ")}</p>}
        <div className="detail-row detail-rule pt-3 mt-auto">
          <span className={device.online ? "font-medium" : "detail-alert"}>
            {device.online ? humanize(state) : "Offline"}
          </span>
          {action && (
            <CommandButton
              key={action}
              guard={
                guarded
                  ? {
                      title: `${humanize(action)} ${name}?`,
                      description: `Enter your security PIN to continue in ${room}.`,
                      confirmLabel: humanize(action),
                    }
                  : undefined
              }
              onRun={(pin, confirmed) =>
                actions.controlDevice(id, guarded ? { action, pin, confirmed } : { action })
              }
            >
              {humanize(action)}
              {guarded ? " (PIN)" : ""}
            </CommandButton>
          )}
        </div>
      </section>
    </GlassCard>
  );
}

export function DevicesView({ snapshot, actions, onNavigate }: DevicesViewProps) {
  const { devices, recent_events } = snapshot;
  const readings = inventory(snapshot);
  const items = [...devices, ...readings];
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const search = query.trim().toLowerCase();
  const groups = [
    { id: "all", label: "All", count: items.length },
    ...Object.entries(categories).map(([id, group]) => ({
      id,
      label: group.label,
      count: devices.filter((device) => device.category === id).length,
    })),
    ...Object.entries(sections).map(([id, label]) => ({
      id,
      label,
      count: readings.filter((item) => item.category === id).length,
    })),
  ].filter((group) => group.count);
  const selected = groups.some((group) => group.id === filter) ? filter : "all";
  const matches = (device: Reading | IoTDevice) => {
    if (selected !== "all" && selected !== device.category) return false;
    return (
      !search ||
      [
        device.name,
        roomName(snapshot, device.room_id),
        device.category,
        offline(device) ? "offline" : device.state,
        offline(device) ? "unavailable" : "online",
      ].some((text) => text.toLowerCase().includes(search))
    );
  };
  const results = devices.filter(matches);
  const other = readings.filter(matches);

  return (
    <div className="detail">
      <Watchdog items={items} />
      {items.length > 0 ? (
        <>
          <div className="detail-row">
            <h2>Inventory</h2>
            <input
              type="search"
              className="detail-field sm:max-w-sm"
              aria-label="Search devices"
              value={query}
              placeholder="Search by name, room or state"
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          <div className="flex gap-2 flex-wrap" role="group" aria-label="Device types">
            {groups.map((group) => (
              <button
                key={group.id}
                type="button"
                className="detail-choice"
                aria-pressed={selected === group.id}
                onClick={() => setFilter(group.id)}
              >
                {group.label} · {group.count}
              </button>
            ))}
          </div>
          {results.length > 0 && (
            <div className="detail-small-grid">
              {results.map((device) => (
                <DeviceCard key={device.id} snapshot={snapshot} actions={actions} device={device} />
              ))}
            </div>
          )}
          {other.length > 0 && (
            <GlassCard>
              <ul className="detail-small-grid">
                {other.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className="flex w-full gap-3 items-center text-left min-h-12"
                      disabled={!onNavigate}
                      onClick={() =>
                        onNavigate?.(item.category, item.category === "security" ? item.id : item.room_id)
                      }
                    >
                      <span className="flex-1">
                        <span className="font-medium">{item.name}</span>
                        <span className="detail-note block">
                          {sections[item.category]} · {roomName(snapshot, item.room_id)}
                        </span>
                      </span>
                      <span className={offline(item) ? "detail-alert text-sm" : "detail-note"}>
                        {offline(item) ? "Offline" : humanize(item.state)}
                      </span>
                      {onNavigate && (
                        <ChevronRight size={16} aria-hidden className="detail-note shrink-0" />
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            </GlassCard>
          )}
          {!results.length && !other.length && (
            <div className="detail-row">
              <p role="status" className="detail-note">
                No matching devices.
              </p>
              <button
                type="button"
                className="detail-button"
                onClick={() => {
                  setFilter("all");
                  setQuery("");
                }}
              >
                Clear filters
              </button>
            </div>
          )}
        </>
      ) : (
        <p className="detail-note">
          No devices mapped yet. Add locks, switches, covers and sensors in Home Assistant.
        </p>
      )}
      <GlassCard>
        <h2>Recent activity</h2>
        {!recent_events.length && <p className="detail-note mt-2">No activity recorded yet.</p>}
        <ol className="detail-list mt-4">
          {recent_events.map((event) => (
            <li key={event.id}>
              <div className="detail-row">
                <strong
                  className={
                    event.severity === "critical"
                      ? "detail-alert"
                      : event.severity === "warning"
                        ? "detail-warm"
                        : "font-medium"
                  }
                >
                  {event.title}
                </strong>
                <span className="detail-note">
                  {event.actor} · {when(event.timestamp)}
                </span>
              </div>
              <p className="detail-note">{event.detail}</p>
            </li>
          ))}
        </ol>
      </GlassCard>
    </div>
  );
}
