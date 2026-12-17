import React, { useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Bath,
  Bed,
  Briefcase,
  Car,
  CheckCircle2,
  DoorOpen,
  Droplets,
  Flame,
  Home,
  Info,
  Lamp,
  Lightbulb,
  Loader2,
  Moon,
  Music,
  Power,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Shirt,
  Snowflake,
  Sofa,
  Sparkles,
  Sun,
  Thermometer,
  Utensils,
  WashingMachine,
  Wifi,
  WifiOff,
} from "lucide-react";
import type { DashboardActions } from "../../api/client";
import type {
  ActivityEvent,
  AlarmState,
  DashboardAlert,
  DashboardSnapshot,
  NavSection,
  RoomSummary,
} from "../../types/dashboard";
import { GlassCard, type GlassHighlight } from "../ui/GlassCard";
import { Sparkline } from "../ui/Sparkline";

export interface OverviewViewProps {
  snapshot: DashboardSnapshot;
  onNavigate: (section: NavSection) => void;
  actions: DashboardActions;
}

const VALID_NAV_SECTIONS: ReadonlySet<NavSection> = new Set<NavSection>([
  "overview",
  "security",
  "climate",
  "lights",
  "media",
  "appliances",
  "network",
  "devices",
]);

function formatRelativeTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  const diffSec = Math.round((Date.now() - ts) / 1000);
  if (diffSec < 10) return "Just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}d ago`;
}

function getAlarmPresentation(state: AlarmState): {
  label: string;
  highlight: GlassHighlight;
  badgeClass: string;
  Icon: React.FC<{ className?: string }>;
} {
  switch (state) {
    case "armed_home":
      return {
        label: "Armed Home",
        highlight: "emerald",
        badgeClass:
          "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
        Icon: ShieldCheck,
      };
    case "armed_away":
      return {
        label: "Armed Away",
        highlight: "emerald",
        badgeClass:
          "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
        Icon: Shield,
      };
    case "arming":
      return {
        label: "Arming",
        highlight: "amber",
        badgeClass:
          "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
        Icon: Shield,
      };
    case "pending":
      return {
        label: "Pending",
        highlight: "amber",
        badgeClass:
          "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
        Icon: ShieldAlert,
      };
    case "triggered":
      return {
        label: "Triggered",
        highlight: "rose",
        badgeClass:
          "bg-rose-500/20 text-rose-700 dark:text-rose-200 border-rose-500/40",
        Icon: ShieldAlert,
      };
    case "disarmed":
    default:
      return {
        label: "Disarmed",
        highlight: "none",
        badgeClass:
          "bg-slate-200/80 dark:bg-white/[0.08] text-slate-700 dark:text-slate-200 border-slate-300/70 dark:border-white/10",
        Icon: ShieldOff,
      };
  }
}

function getRoomIcon(iconName: string): React.ReactNode {
  const key = iconName.toLowerCase();
  if (key.includes("sofa") || key.includes("living")) {
    return <Sofa className="w-4 h-4" />;
  }
  if (key.includes("kitchen") || key.includes("utensil") || key.includes("dining")) {
    return <Utensils className="w-4 h-4" />;
  }
  if (key.includes("bed") || key.includes("master") || key.includes("sleep")) {
    return <Bed className="w-4 h-4" />;
  }
  if (key.includes("bath") || key.includes("shower")) {
    return <Bath className="w-4 h-4" />;
  }
  if (key.includes("office") || key.includes("desk") || key.includes("briefcase")) {
    return <Briefcase className="w-4 h-4" />;
  }
  if (key.includes("garage") || key.includes("car")) {
    return <Car className="w-4 h-4" />;
  }
  if (key.includes("laundry") || key.includes("shirt") || key.includes("wash")) {
    return <Shirt className="w-4 h-4" />;
  }
  if (key.includes("door") || key.includes("entry") || key.includes("hall")) {
    return <DoorOpen className="w-4 h-4" />;
  }
  if (key.includes("lamp") || key.includes("light")) {
    return <Lamp className="w-4 h-4" />;
  }
  return <Home className="w-4 h-4" />;
}

function getSceneIcon(iconName: string): React.ReactNode {
  const key = iconName.toLowerCase();
  if (key.includes("moon") || key.includes("night") || key.includes("sleep")) {
    return <Moon className="w-4 h-4" />;
  }
  if (key.includes("sun") || key.includes("morning") || key.includes("bright")) {
    return <Sun className="w-4 h-4" />;
  }
  if (key.includes("movie") || key.includes("film") || key.includes("tv")) {
    return <Sparkles className="w-4 h-4" />;
  }
  if (key.includes("away") || key.includes("shield") || key.includes("lock")) {
    return <Shield className="w-4 h-4" />;
  }
  return <Sparkles className="w-4 h-4" />;
}

function getAlertTone(severity: DashboardAlert["severity"]): {
  container: string;
  badge: string;
  Icon: React.FC<{ className?: string }>;
} {
  switch (severity) {
    case "critical":
      return {
        container:
          "bg-rose-500/12 border-rose-500/35 text-rose-900 dark:text-rose-100",
        badge:
          "bg-rose-500/20 text-rose-700 dark:text-rose-200 border-rose-500/30",
        Icon: AlertCircle,
      };
    case "warning":
      return {
        container:
          "bg-amber-500/12 border-amber-500/35 text-amber-950 dark:text-amber-100",
        badge:
          "bg-amber-500/20 text-amber-800 dark:text-amber-200 border-amber-500/30",
        Icon: AlertTriangle,
      };
    case "info":
    default:
      return {
        container:
          "bg-indigo-500/10 border-indigo-500/30 text-indigo-950 dark:text-indigo-100",
        badge:
          "bg-indigo-500/15 text-indigo-700 dark:text-indigo-200 border-indigo-500/30",
        Icon: Info,
      };
  }
}

function getEventDotClass(severity: ActivityEvent["severity"]): string {
  switch (severity) {
    case "critical":
      return "bg-rose-500 ring-rose-500/25";
    case "warning":
      return "bg-amber-500 ring-amber-500/25";
    case "info":
    default:
      return "bg-indigo-400 ring-indigo-400/20";
  }
}

function toNavSection(domain: string): NavSection | null {
  const normalized = domain.toLowerCase() as NavSection;
  return VALID_NAV_SECTIONS.has(normalized) ? normalized : null;
}

export const OverviewView: React.FC<OverviewViewProps> = ({
  snapshot,
  onNavigate,
  actions,
}) => {
  const [busyRooms, setBusyRooms] = useState<Record<string, boolean>>({});
  const [busySceneId, setBusySceneId] = useState<string | null>(null);
  const [allOffBusy, setAllOffBusy] = useState(false);

  const alarmInfo = getAlarmPresentation(snapshot.security.state);
  const AlarmIcon = alarmInfo.Icon;

  const openSensorCount = useMemo(
    () =>
      snapshot.security.sensors.filter(
        (s) =>
          s.state === "open" ||
          s.state === "detected" ||
          s.state === "triggered"
      ).length,
    [snapshot.security.sensors]
  );

  const onlineCameraCount = useMemo(
    () =>
      snapshot.security.cameras.filter((c) => c.status !== "offline").length,
    [snapshot.security.cameras]
  );

  const mainThermostat = snapshot.climate.thermostats[0] ?? null;

  const washer = useMemo(
    () =>
      snapshot.appliances.find((a) => a.appliance_type === "washer") ?? null,
    [snapshot.appliances]
  );

  const dryer = useMemo(
    () => snapshot.appliances.find((a) => a.appliance_type === "dryer") ?? null,
    [snapshot.appliances]
  );

  const laundryHighlight: GlassHighlight = useMemo(() => {
    const statuses = snapshot.appliances.map((a) => a.status);
    if (statuses.includes("error")) return "rose";
    if (statuses.includes("done")) return "emerald";
    if (statuses.includes("running")) return "indigo";
    return "none";
  }, [snapshot.appliances]);

  const roomsByFloor = useMemo(() => {
    const groups = new Map<string, RoomSummary[]>();
    for (const room of snapshot.rooms) {
      const floor = room.floor || "Main Floor";
      const list = groups.get(floor) ?? [];
      list.push(room);
      groups.set(floor, list);
    }
    return Array.from(groups.entries());
  }, [snapshot.rooms]);

  const totalLightsOn = useMemo(
    () => snapshot.lights.filter((l) => l.is_on).length,
    [snapshot.lights]
  );

  const handleToggleRoomLights = async (room: RoomSummary) => {
    if (busyRooms[room.id]) return;
    setBusyRooms((prev) => ({ ...prev, [room.id]: true }));
    try {
      await actions.controlRoomLights(room.id, room.lights_on === 0);
    } finally {
      setBusyRooms((prev) => ({ ...prev, [room.id]: false }));
    }
  };

  const handleActivateScene = async (sceneId: string) => {
    if (busySceneId) return;
    setBusySceneId(sceneId);
    try {
      await actions.activateScene(sceneId);
    } finally {
      setBusySceneId(null);
    }
  };

  const handleAllLightsOff = async () => {
    if (allOffBusy) return;
    setAllOffBusy(true);
    try {
      await actions.allLightsOff();
    } finally {
      setAllOffBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Active Alerts Banner */}
      {snapshot.alerts.length > 0 && (
        <section aria-label="Active Alerts" className="space-y-2">
          {snapshot.alerts.map((alert) => {
            const tone = getAlertTone(alert.severity);
            const AlertIcon = tone.Icon;
            const targetSection = toNavSection(alert.domain);
            return (
              <div
                key={alert.id}
                onClick={
                  targetSection ? () => onNavigate(targetSection) : undefined
                }
                role={targetSection ? "button" : "status"}
                tabIndex={targetSection ? 0 : undefined}
                onKeyDown={
                  targetSection
                    ? (e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onNavigate(targetSection);
                        }
                      }
                    : undefined
                }
                className={`flex items-start sm:items-center justify-between gap-3 px-4 py-3 rounded-2xl border backdrop-blur-xl transition-all ${tone.container} ${
                  targetSection
                    ? "cursor-pointer hover:brightness-105 active:scale-[0.998]"
                    : ""
                }`}
              >
                <div className="flex items-start sm:items-center gap-3 min-w-0">
                  <AlertIcon className="w-5 h-5 flex-shrink-0 mt-0.5 sm:mt-0" />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold">
                        {alert.title}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wider border ${tone.badge}`}
                      >
                        {alert.severity}
                      </span>
                    </div>
                    <p className="text-xs opacity-85 mt-0.5 leading-snug">
                      {alert.message}
                    </p>
                  </div>
                </div>
                {targetSection && (
                  <span className="flex-shrink-0 inline-flex items-center gap-1 text-xs font-medium opacity-80">
                    View
                    <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                )}
              </div>
            );
          })}
        </section>
      )}

      {/* Home At-a-Glance Hero Grid */}
      <section aria-label="Home At-a-Glance">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {/* 1. Ring Alarm Card */}
          <GlassCard
            title="Ring Alarm"
            subtitle={
              openSensorCount > 0
                ? `${openSensorCount} sensor${openSensorCount === 1 ? "" : "s"} active`
                : "All sensors secure"
            }
            icon={<AlarmIcon className="w-5 h-5" />}
            highlight={alarmInfo.highlight}
            onClick={() => onNavigate("security")}
            action={
              <ArrowRight className="w-4 h-4 text-slate-400 dark:text-slate-500" />
            }
          >
            <div className="flex items-center justify-between gap-2 mt-1">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${alarmInfo.badgeClass}`}
              >
                <AlarmIcon className="w-3.5 h-3.5" />
                {alarmInfo.label}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {onlineCameraCount}/{snapshot.security.cameras.length} cams
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-3 truncate">
              Updated {formatRelativeTime(snapshot.security.last_changed)}
              {snapshot.security.changed_by
                ? ` · ${snapshot.security.changed_by}`
                : ""}
            </p>
          </GlassCard>

          {/* 2. Main Thermostat Card */}
          <GlassCard
            title={mainThermostat?.name ?? "Climate"}
            subtitle={
              snapshot.climate.outdoor_temp_f !== null
                ? `Outside ${Math.round(snapshot.climate.outdoor_temp_f)}°F${
                    snapshot.climate.outdoor_condition
                      ? ` · ${snapshot.climate.outdoor_condition}`
                      : ""
                  }`
                : "Indoor comfort"
            }
            icon={
              mainThermostat?.hvac_action === "heating" ? (
                <Flame className="w-5 h-5 text-amber-500" />
              ) : mainThermostat?.hvac_action === "cooling" ? (
                <Snowflake className="w-5 h-5 text-sky-400" />
              ) : (
                <Thermometer className="w-5 h-5" />
              )
            }
            highlight={
              mainThermostat?.hvac_action === "heating"
                ? "amber"
                : mainThermostat?.hvac_action === "cooling"
                  ? "indigo"
                  : "none"
            }
            onClick={() => onNavigate("climate")}
            action={
              <ArrowRight className="w-4 h-4 text-slate-400 dark:text-slate-500" />
            }
          >
            {mainThermostat ? (
              <>
                <div className="flex items-baseline justify-between gap-2">
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-2xl font-bold tracking-tight tabular-nums text-slate-900 dark:text-white">
                      {Math.round(mainThermostat.current_temp_f)}°
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      / Set {Math.round(mainThermostat.target_temp_f)}°
                    </span>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-medium capitalize bg-slate-100 dark:bg-white/[0.08] text-slate-700 dark:text-slate-200 border border-slate-200/70 dark:border-white/[0.08]">
                    {mainThermostat.hvac_mode.replace("_", "/")}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mt-3">
                  <span className="capitalize">
                    Action: {mainThermostat.hvac_action}
                  </span>
                  {mainThermostat.humidity_pct !== null && (
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Droplets className="w-3 h-3" />
                      {Math.round(mainThermostat.humidity_pct)}%
                    </span>
                  )}
                </div>
              </>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
                No thermostat configured
              </p>
            )}
          </GlassCard>

          {/* 3. Laundry Appliances Card */}
          <GlassCard
            title="Laundry"
            subtitle={
              washer?.status === "running"
                ? washer.phase || washer.cycle_name || "Wash cycle running"
                : "Washer & Dryer"
            }
            icon={<WashingMachine className="w-5 h-5" />}
            highlight={laundryHighlight}
            onClick={() => onNavigate("appliances")}
            action={
              <ArrowRight className="w-4 h-4 text-slate-400 dark:text-slate-500" />
            }
          >
            <div className="space-y-2.5">
              {/* Washer row */}
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-200 truncate">
                  {washer?.name ?? "Washer"}
                </span>
                {washer ? (
                  washer.status === "running" ? (
                    <span className="font-semibold tabular-nums text-indigo-600 dark:text-indigo-300">
                      {washer.remaining_minutes}m left
                    </span>
                  ) : washer.status === "done" ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-300">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Done
                    </span>
                  ) : (
                    <span className="capitalize text-slate-500 dark:text-slate-400">
                      {washer.status}
                    </span>
                  )
                ) : (
                  <span className="text-slate-400">—</span>
                )}
              </div>

              {washer?.status === "running" && (
                <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-white/[0.08] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-indigo-500 dark:bg-indigo-400 transition-all duration-300"
                    style={{
                      width: `${Math.min(100, Math.max(0, washer.progress_pct))}%`,
                    }}
                  />
                </div>
              )}

              {/* Dryer row */}
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-200 truncate">
                  {dryer?.name ?? "Dryer"}
                </span>
                {dryer ? (
                  dryer.status === "done" ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                      <CheckCircle2 className="w-3 h-3" />
                      Done
                    </span>
                  ) : dryer.status === "running" ? (
                    <span className="font-semibold tabular-nums text-indigo-600 dark:text-indigo-300">
                      {dryer.remaining_minutes}m left
                    </span>
                  ) : (
                    <span className="capitalize text-slate-500 dark:text-slate-400">
                      {dryer.status}
                    </span>
                  )
                ) : (
                  <span className="text-slate-400">—</span>
                )}
              </div>
            </div>
          </GlassCard>

          {/* 4. Internet / WAN Card */}
          <GlassCard
            title="Internet & WAN"
            subtitle={snapshot.network.isp_name}
            icon={
              snapshot.network.wan_online ? (
                <Wifi className="w-5 h-5 text-emerald-500" />
              ) : (
                <WifiOff className="w-5 h-5 text-rose-500" />
              )
            }
            highlight={snapshot.network.wan_online ? "emerald" : "rose"}
            onClick={() => onNavigate("network")}
            action={
              <ArrowRight className="w-4 h-4 text-slate-400 dark:text-slate-500" />
            }
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                  snapshot.network.wan_online
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                    : "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    snapshot.network.wan_online
                      ? "bg-emerald-500"
                      : "bg-rose-500"
                  }`}
                />
                {snapshot.network.wan_online ? "Online" : "Offline"}
              </span>
              <span className="text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                {Math.round(snapshot.network.latency_ms)} ms
              </span>
            </div>

            <div className="flex items-center justify-between text-[11px] font-medium tabular-nums text-slate-600 dark:text-slate-300 mt-2.5">
              <span>↓ {Math.round(snapshot.network.download_mbps)} Mbps</span>
              <span>↑ {Math.round(snapshot.network.upload_mbps)} Mbps</span>
            </div>

            {snapshot.network.latency_history.length > 1 && (
              <div className="mt-2">
                <Sparkline
                  points={snapshot.network.latency_history}
                  color={snapshot.network.wan_online ? "emerald" : "rose"}
                  height={24}
                  unit="ms"
                />
              </div>
            )}
          </GlassCard>
        </div>
      </section>

      {/* Quick Scenes Strip */}
      <section aria-label="Quick Scenes">
        <GlassCard
          title="Quick Scenes"
          subtitle="One-tap household routines"
          icon={<Sparkles className="w-4 h-4" />}
          padding="sm"
        >
          <div className="flex flex-wrap items-center gap-2.5">
            {snapshot.scenes.map((scene) => {
              const isBusy = busySceneId === scene.id;
              return (
                <button
                  key={scene.id}
                  type="button"
                  disabled={Boolean(busySceneId) || allOffBusy}
                  onClick={() => void handleActivateScene(scene.id)}
                  title={scene.description}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium bg-slate-100/90 hover:bg-indigo-500/15 dark:bg-white/[0.06] dark:hover:bg-indigo-500/20 text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-white/[0.08] hover:border-indigo-400/50 transition-all active:scale-[0.98] disabled:opacity-50"
                >
                  {isBusy ? (
                    <Loader2 className="w-4 h-4 animate-spin text-indigo-500" />
                  ) : (
                    <span className="text-indigo-500 dark:text-indigo-400">
                      {getSceneIcon(scene.icon)}
                    </span>
                  )}
                  <span>{scene.name}</span>
                </button>
              );
            })}

            <button
              type="button"
              disabled={allOffBusy || Boolean(busySceneId)}
              onClick={() => void handleAllLightsOff()}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/30 transition-all active:scale-[0.98] disabled:opacity-50 sm:ml-auto"
            >
              {allOffBusy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Power className="w-4 h-4" />
              )}
              <span>All Lights Off</span>
              {totalLightsOn > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] tabular-nums bg-rose-500/20">
                  {totalLightsOn}
                </span>
              )}
            </button>
          </div>
        </GlassCard>
      </section>

      {/* Auto-Discovered Room & Floor Grid */}
      <section aria-label="Rooms by Floor" className="space-y-5">
        {roomsByFloor.map(([floorName, rooms]) => {
          const floorLightsOn = rooms.reduce((sum, r) => sum + r.lights_on, 0);
          return (
            <div key={floorName} className="space-y-3">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  {floorName}
                </h2>
                <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {rooms.length} room{rooms.length === 1 ? "" : "s"} ·{" "}
                  {floorLightsOn} light{floorLightsOn === 1 ? "" : "s"} on
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
                {rooms.map((room) => {
                  const lightsActive = room.lights_on > 0;
                  const isBusy = Boolean(busyRooms[room.id]);
                  const hasLights = room.lights_total > 0;

                  return (
                    <GlassCard
                      key={room.id}
                      padding="sm"
                      highlight={lightsActive ? "amber" : "none"}
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 border ${
                              lightsActive
                                ? "bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30"
                                : "bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300 border-slate-200/70 dark:border-white/[0.06]"
                            }`}
                          >
                            {getRoomIcon(room.icon)}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {room.name}
                              </h3>
                              <span
                                title={
                                  room.occupancy ? "Occupied" : "Unoccupied"
                                }
                                aria-label={
                                  room.occupancy ? "Occupied" : "Unoccupied"
                                }
                                className={`w-2 h-2 rounded-full flex-shrink-0 ${
                                  room.occupancy
                                    ? "bg-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.7)]"
                                    : "bg-slate-300 dark:bg-slate-700"
                                }`}
                              />
                            </div>

                            <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                              {room.temperature_f !== null && (
                                <span>{Math.round(room.temperature_f)}°F</span>
                              )}
                              {room.humidity_pct !== null && (
                                <span>{Math.round(room.humidity_pct)}% RH</span>
                              )}
                              {room.temperature_f === null &&
                                room.humidity_pct === null && (
                                  <span>
                                    {room.occupancy ? "Occupied" : "Clear"}
                                  </span>
                                )}
                            </div>
                          </div>
                        </div>

                        {/* Instant room lights toggle */}
                        {hasLights && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleRoomLights(room)}
                            aria-label={`Turn ${lightsActive ? "off" : "on"} lights in ${room.name}`}
                            aria-pressed={lightsActive}
                            className={`flex-shrink-0 w-9 h-9 rounded-xl flex items-center justify-center border transition-all active:scale-95 disabled:opacity-50 ${
                              lightsActive
                                ? "bg-amber-500 text-slate-950 border-amber-400 shadow-sm shadow-amber-500/30 hover:bg-amber-400"
                                : "bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] text-slate-500 dark:text-slate-300 border-slate-200/80 dark:border-white/[0.08]"
                            }`}
                          >
                            {isBusy ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Lightbulb className="w-4 h-4" />
                            )}
                          </button>
                        )}
                      </div>

                      {/* Footer chips: lights count + media playing indicator */}
                      <div className="flex items-center justify-between gap-2 mt-3 pt-2.5 border-t border-slate-200/60 dark:border-white/[0.06] text-[11px]">
                        <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                          {hasLights
                            ? `${room.lights_on}/${room.lights_total} lights on`
                            : "No smart lights"}
                        </span>

                        {room.media_playing && (
                          <button
                            type="button"
                            onClick={() => onNavigate("media")}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-medium bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/25 hover:bg-indigo-500/25 transition-colors"
                          >
                            <Music className="w-3 h-3" />
                            <span>Playing</span>
                          </button>
                        )}
                      </div>
                    </GlassCard>
                  );
                })}
              </div>
            </div>
          );
        })}
      </section>

      {/* Recent Home Activity Timeline */}
      <section aria-label="Recent Home Activity">
        <GlassCard
          title="Recent Home Activity"
          subtitle="Live feed of security, climate, lighting, and device events"
          icon={<Activity className="w-4 h-4" />}
        >
          {snapshot.recent_events.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
              No recent activity recorded yet.
            </p>
          ) : (
            <ol className="divide-y divide-slate-200/60 dark:divide-white/[0.06]">
              {snapshot.recent_events.slice(0, 12).map((evt) => (
                <li
                  key={evt.id}
                  className="py-2.5 first:pt-0 last:pb-0 flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-3 min-w-0">
                    <span
                      className={`mt-1.5 w-2 h-2 rounded-full flex-shrink-0 ring-4 ${getEventDotClass(
                        evt.severity
                      )}`}
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100">
                          {evt.title}
                        </span>
                        <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium uppercase tracking-wide bg-slate-100 dark:bg-white/[0.06] text-slate-500 dark:text-slate-400">
                          {evt.domain}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                        {evt.detail}
                      </p>
                    </div>
                  </div>
                  <div className="flex-shrink-0 text-right">
                    <div className="text-[11px] font-medium tabular-nums text-slate-500 dark:text-slate-400">
                      {formatRelativeTime(evt.timestamp)}
                    </div>
                    <div className="text-[10px] text-slate-400 dark:text-slate-500 truncate max-w-[110px]">
                      {evt.actor}
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </GlassCard>
      </section>
    </div>
  );
};
