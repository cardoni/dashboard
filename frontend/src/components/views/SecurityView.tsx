import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Battery,
  BatteryLow,
  BellRing,
  Camera,
  CheckCircle2,
  Clock,
  DoorClosed,
  DoorOpen,
  Droplets,
  Eye,
  Flame,
  Loader2,
  Lock,
  Radio,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Sparkles,
  Video,
  VideoOff,
} from "lucide-react";
import type { AlarmAction, DashboardActions } from "../../api/client";
import type {
  AlarmState,
  DashboardSnapshot,
  RingSummaryItem,
  SecurityCamera,
  SecuritySensor,
} from "../../types/dashboard";
import { ConfirmModal } from "../ui/ConfirmModal";
import { GlassCard, type GlassHighlight } from "../ui/GlassCard";

export interface SecurityViewProps {
  snapshot: DashboardSnapshot;
  actions: DashboardActions;
}

type SensorFilter =
  | "all"
  | "active"
  | "contact"
  | "motion"
  | "glass_break"
  | "smoke"
  | "flood";

const SENSOR_FILTERS: { id: SensorFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "active", label: "Open / Active" },
  { id: "contact", label: "Contact" },
  { id: "motion", label: "Motion" },
  { id: "glass_break", label: "Glass Break" },
  { id: "smoke", label: "Smoke" },
  { id: "flood", label: "Flood" },
];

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

function formatClockTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function getAlarmMeta(state: AlarmState): {
  label: string;
  sublabel: string;
  highlight: GlassHighlight;
  badgeClass: string;
  iconBg: string;
  Icon: React.FC<{ className?: string }>;
} {
  switch (state) {
    case "armed_home":
      return {
        label: "Armed Home",
        sublabel: "Perimeter sensors active · interior motion bypassed",
        highlight: "emerald",
        badgeClass:
          "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35",
        iconBg:
          "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30",
        Icon: ShieldCheck,
      };
    case "armed_away":
      return {
        label: "Armed Away",
        sublabel: "Full perimeter & interior protection active",
        highlight: "emerald",
        badgeClass:
          "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35",
        iconBg:
          "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30",
        Icon: Shield,
      };
    case "arming":
      return {
        label: "Arming",
        sublabel: "Exit delay in progress",
        highlight: "amber",
        badgeClass:
          "bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/35",
        iconBg:
          "bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30",
        Icon: Shield,
      };
    case "pending":
      return {
        label: "Pending",
        sublabel: "Entry delay active — disarm now to cancel alarm",
        highlight: "amber",
        badgeClass:
          "bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/35",
        iconBg:
          "bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30",
        Icon: ShieldAlert,
      };
    case "triggered":
      return {
        label: "Triggered",
        sublabel: "Alarm siren active — verify cameras and disarm with PIN",
        highlight: "rose",
        badgeClass:
          "bg-rose-500/20 text-rose-700 dark:text-rose-200 border-rose-500/45",
        iconBg:
          "bg-rose-500/20 text-rose-600 dark:text-rose-300 border-rose-500/40",
        Icon: ShieldAlert,
      };
    case "disarmed":
    default:
      return {
        label: "Disarmed",
        sublabel: "Monitoring paused · sensors still reporting live state",
        highlight: "none",
        badgeClass:
          "bg-slate-200/80 dark:bg-white/[0.08] text-slate-700 dark:text-slate-200 border-slate-300/80 dark:border-white/10",
        iconBg:
          "bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300 border-slate-200/80 dark:border-white/[0.08]",
        Icon: ShieldOff,
      };
  }
}

function isSensorAlertState(state: SecuritySensor["state"]): boolean {
  return (
    state === "open" ||
    state === "detected" ||
    state === "triggered" ||
    state === "unavailable"
  );
}

function getSensorIcon(sensor: SecuritySensor): React.ReactNode {
  switch (sensor.sensor_type) {
    case "contact":
      return sensor.state === "open" ? (
        <DoorOpen className="w-4 h-4" />
      ) : (
        <DoorClosed className="w-4 h-4" />
      );
    case "motion":
      return <Eye className="w-4 h-4" />;
    case "glass_break":
      return <Radio className="w-4 h-4" />;
    case "smoke":
      return <Flame className="w-4 h-4" />;
    case "flood":
      return <Droplets className="w-4 h-4" />;
    case "tamper":
    default:
      return <AlertTriangle className="w-4 h-4" />;
  }
}

function getSensorStateBadge(state: SecuritySensor["state"]): {
  label: string;
  className: string;
} {
  switch (state) {
    case "triggered":
      return {
        label: "Triggered",
        className:
          "bg-rose-500/20 text-rose-700 dark:text-rose-200 border-rose-500/40",
      };
    case "open":
      return {
        label: "Open",
        className:
          "bg-amber-500/15 text-amber-800 dark:text-amber-200 border-amber-500/35",
      };
    case "detected":
      return {
        label: "Detected",
        className:
          "bg-amber-500/15 text-amber-800 dark:text-amber-200 border-amber-500/35",
      };
    case "unavailable":
      return {
        label: "Offline",
        className:
          "bg-slate-200 dark:bg-white/[0.08] text-slate-600 dark:text-slate-400 border-slate-300 dark:border-white/10",
      };
    case "closed":
      return {
        label: "Closed",
        className:
          "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25",
      };
    case "clear":
    default:
      return {
        label: "Clear",
        className:
          "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25",
      };
  }
}

function getCameraStatusBadge(status: SecurityCamera["status"]): {
  label: string;
  dotClass: string;
  pillClass: string;
} {
  switch (status) {
    case "recording":
      return {
        label: "Recording",
        dotClass: "bg-rose-500 animate-pulse",
        pillClass:
          "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30",
      };
    case "offline":
      return {
        label: "Offline",
        dotClass: "bg-slate-400",
        pillClass:
          "bg-slate-200/80 dark:bg-white/[0.08] text-slate-600 dark:text-slate-400 border-slate-300/70 dark:border-white/10",
      };
    case "online":
    default:
      return {
        label: "Online",
        dotClass: "bg-emerald-500",
        pillClass:
          "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
      };
  }
}

function getSummarySeverityPill(severity: RingSummaryItem["severity"]): string {
  switch (severity) {
    case "alert":
      return "bg-rose-500/20 text-rose-700 dark:text-rose-200 border-rose-500/35";
    case "attention":
      return "bg-amber-500/15 text-amber-800 dark:text-amber-200 border-amber-500/35";
    case "info":
    default:
      return "bg-indigo-500/15 text-indigo-700 dark:text-indigo-200 border-indigo-500/30";
  }
}

function formatSensorType(type: SecuritySensor["sensor_type"]): string {
  return type.replace("_", " ");
}

export const SecurityView: React.FC<SecurityViewProps> = ({
  snapshot,
  actions,
}) => {
  const { security } = snapshot;

  const [pendingAction, setPendingAction] = useState<AlarmAction | null>(null);
  const [disarmModalOpen, setDisarmModalOpen] = useState(false);
  const [disarmLoading, setDisarmLoading] = useState(false);
  const [disarmError, setDisarmError] = useState<string | null>(null);
  const [sensorFilter, setSensorFilter] = useState<SensorFilter>("all");

  const alarmMeta = getAlarmMeta(security.state);
  const AlarmIcon = alarmMeta.Icon;

  const roomNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const room of snapshot.rooms) {
      map.set(room.id, room.name);
    }
    return map;
  }, [snapshot.rooms]);

  const resolveRoomName = (roomId: string): string =>
    roomNameById.get(roomId) ?? roomId.replace(/_/g, " ");

  const sensorCounts = useMemo(() => {
    const counts: Record<SensorFilter, number> = {
      all: security.sensors.length,
      active: 0,
      contact: 0,
      motion: 0,
      glass_break: 0,
      smoke: 0,
      flood: 0,
    };
    for (const s of security.sensors) {
      if (isSensorAlertState(s.state)) counts.active += 1;
      if (s.sensor_type in counts) {
        counts[s.sensor_type as SensorFilter] += 1;
      }
    }
    return counts;
  }, [security.sensors]);

  const filteredSensors = useMemo(() => {
    const list = security.sensors.filter((s) => {
      if (sensorFilter === "all") return true;
      if (sensorFilter === "active") return isSensorAlertState(s.state);
      return s.sensor_type === sensorFilter;
    });
    return [...list].sort((a, b) => {
      const aAlert = isSensorAlertState(a.state) ? 0 : 1;
      const bAlert = isSensorAlertState(b.state) ? 0 : 1;
      if (aAlert !== bAlert) return aAlert - bAlert;
      return a.name.localeCompare(b.name);
    });
  }, [security.sensors, sensorFilter]);

  const handleImmediateAlarmAction = async (action: "arm_home" | "arm_away") => {
    if (pendingAction) return;
    setPendingAction(action);
    try {
      await actions.controlAlarm(action);
    } finally {
      setPendingAction(null);
    }
  };

  const handleOpenDisarm = () => {
    setDisarmError(null);
    setDisarmModalOpen(true);
  };

  const handleConfirmDisarm = async (payload: {
    pin?: string;
    confirmed: boolean;
  }) => {
    setDisarmLoading(true);
    setDisarmError(null);
    try {
      const result = await actions.controlAlarm("disarm", {
        pin: payload.pin,
        confirmed: payload.confirmed,
      });
      if (result.ok) {
        setDisarmModalOpen(false);
        setDisarmError(null);
      } else {
        setDisarmError(result.message || "Unable to disarm alarm. Check PIN.");
      }
    } finally {
      setDisarmLoading(false);
    }
  };

  const isDisarmed = security.state === "disarmed";
  const isArmedHome = security.state === "armed_home";
  const isArmedAway = security.state === "armed_away";

  const disarmDescription = security.pin_required_for_disarm
    ? snapshot.mode === "demo"
      ? "Enter your security PIN to disarm the Ring Alarm. (Demo PIN: 1234)"
      : "Enter your security PIN to disarm the Ring Alarm."
    : "Confirm that you want to disarm the Ring Alarm system.";

  return (
    <div className="space-y-6">
      {/* Ring Alarm Command Panel */}
      <GlassCard highlight={alarmMeta.highlight} padding="lg">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          {/* Status Identity */}
          <div className="flex items-start sm:items-center gap-4">
            <div
              className={`w-16 h-16 rounded-2xl border flex items-center justify-center flex-shrink-0 ${alarmMeta.iconBg}`}
            >
              <AlarmIcon className="w-8 h-8" />
            </div>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                  Ring Alarm
                </h2>
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs sm:text-sm font-semibold border ${alarmMeta.badgeClass}`}
                >
                  <AlarmIcon className="w-3.5 h-3.5" />
                  {alarmMeta.label}
                  {security.delay_seconds_remaining > 0 && (
                    <span className="tabular-nums">
                      ({security.delay_seconds_remaining}s)
                    </span>
                  )}
                </span>
              </div>

              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                {alarmMeta.sublabel}
              </p>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" />
                  Changed {formatRelativeTime(security.last_changed)}
                  {formatClockTime(security.last_changed)
                    ? ` (${formatClockTime(security.last_changed)})`
                    : ""}
                </span>
                {security.changed_by && (
                  <span>By {security.changed_by}</span>
                )}
                {security.pin_required_for_disarm && (
                  <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                    <Lock className="w-3 h-3" />
                    PIN required to disarm
                    {snapshot.mode === "demo" && (
                      <span className="opacity-70">(Demo: 1234)</span>
                    )}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* 3 Big Tactile Mode Buttons */}
          <div className="grid grid-cols-3 gap-2.5 sm:gap-3 lg:min-w-[360px]">
            <button
              type="button"
              disabled={isArmedHome || Boolean(pendingAction)}
              onClick={() => void handleImmediateAlarmAction("arm_home")}
              className={`flex flex-col items-center justify-center gap-1.5 px-3 py-3.5 rounded-2xl border text-xs sm:text-sm font-semibold transition-all active:scale-[0.98] disabled:cursor-not-allowed ${
                isArmedHome
                  ? "bg-emerald-500 text-slate-950 border-emerald-400 shadow-md shadow-emerald-500/25"
                  : "bg-slate-100/90 hover:bg-emerald-500/15 dark:bg-white/[0.06] dark:hover:bg-emerald-500/20 text-slate-800 dark:text-slate-100 border-slate-200/80 dark:border-white/[0.09] hover:border-emerald-400/50"
              }`}
            >
              {pendingAction === "arm_home" ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <ShieldCheck className="w-5 h-5" />
              )}
              <span>Arm Home</span>
            </button>

            <button
              type="button"
              disabled={isArmedAway || Boolean(pendingAction)}
              onClick={() => void handleImmediateAlarmAction("arm_away")}
              className={`flex flex-col items-center justify-center gap-1.5 px-3 py-3.5 rounded-2xl border text-xs sm:text-sm font-semibold transition-all active:scale-[0.98] disabled:cursor-not-allowed ${
                isArmedAway
                  ? "bg-emerald-500 text-slate-950 border-emerald-400 shadow-md shadow-emerald-500/25"
                  : "bg-slate-100/90 hover:bg-indigo-500/15 dark:bg-white/[0.06] dark:hover:bg-indigo-500/20 text-slate-800 dark:text-slate-100 border-slate-200/80 dark:border-white/[0.09] hover:border-indigo-400/50"
              }`}
            >
              {pendingAction === "arm_away" ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <Shield className="w-5 h-5" />
              )}
              <span>Arm Away</span>
            </button>

            <button
              type="button"
              disabled={isDisarmed || Boolean(pendingAction)}
              onClick={handleOpenDisarm}
              className={`flex flex-col items-center justify-center gap-1.5 px-3 py-3.5 rounded-2xl border text-xs sm:text-sm font-semibold transition-all active:scale-[0.98] disabled:cursor-not-allowed ${
                isDisarmed
                  ? "bg-slate-200 dark:bg-white/[0.12] text-slate-600 dark:text-slate-300 border-slate-300 dark:border-white/15"
                  : "bg-amber-500/15 hover:bg-amber-500/25 text-amber-800 dark:text-amber-200 border-amber-500/40"
              }`}
            >
              <ShieldOff className="w-5 h-5" />
              <span>Disarm</span>
            </button>
          </div>
        </div>
      </GlassCard>

      {/* Perimeter & Interior Sensor Matrix */}
      <GlassCard
        title="Perimeter & Interior Sensors"
        subtitle={
          sensorCounts.active > 0
            ? `${sensorCounts.active} sensor${sensorCounts.active === 1 ? "" : "s"} open or active · ${security.sensors.length} total`
            : `All ${security.sensors.length} sensors closed and clear`
        }
        icon={<DoorClosed className="w-4 h-4" />}
        action={
          sensorCounts.active === 0 ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Secure
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-800 dark:text-amber-200 border border-amber-500/35">
              <AlertTriangle className="w-3.5 h-3.5" />
              {sensorCounts.active} Active
            </span>
          )
        }
      >
        {/* Filter Pills */}
        <div
          className="flex flex-wrap items-center gap-2 mb-4"
          role="tablist"
          aria-label="Filter sensors by type"
        >
          {SENSOR_FILTERS.map((f) => {
            const count = sensorCounts[f.id];
            if (f.id !== "all" && f.id !== "active" && count === 0) {
              return null;
            }
            const selected = sensorFilter === f.id;
            return (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setSensorFilter(f.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                  selected
                    ? "bg-indigo-600 text-white border-indigo-500 shadow-sm"
                    : "bg-slate-100/80 hover:bg-slate-200/80 dark:bg-white/[0.05] dark:hover:bg-white/[0.1] text-slate-700 dark:text-slate-300 border-slate-200/80 dark:border-white/[0.08]"
                }`}
              >
                <span>{f.label}</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-[10px] tabular-nums ${
                    selected
                      ? "bg-white/20 text-white"
                      : "bg-slate-200/90 dark:bg-white/[0.08] text-slate-600 dark:text-slate-400"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Sensor Cards Grid */}
        {filteredSensors.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
            No sensors match this filter.
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {filteredSensors.map((sensor) => {
              const badge = getSensorStateBadge(sensor.state);
              const alertActive = isSensorAlertState(sensor.state);
              const lowBattery =
                sensor.battery_pct !== null && sensor.battery_pct <= 20;

              return (
                <div
                  key={sensor.id}
                  className={`p-3.5 rounded-xl border transition-colors ${
                    sensor.state === "triggered"
                      ? "bg-rose-500/10 border-rose-500/35"
                      : alertActive
                        ? "bg-amber-500/8 border-amber-500/30"
                        : "bg-slate-50/80 dark:bg-white/[0.03] border-slate-200/70 dark:border-white/[0.06]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 border ${
                          alertActive
                            ? "bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30"
                            : "bg-white dark:bg-white/[0.05] text-slate-600 dark:text-slate-300 border-slate-200/80 dark:border-white/[0.07]"
                        }`}
                      >
                        {getSensorIcon(sensor)}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {sensor.name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 capitalize truncate">
                          {resolveRoomName(sensor.room_id)} ·{" "}
                          {formatSensorType(sensor.sensor_type)}
                        </div>
                      </div>
                    </div>

                    <span
                      className={`flex-shrink-0 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${badge.className}`}
                    >
                      {badge.label}
                    </span>
                  </div>

                  <div className="flex items-center justify-between gap-2 mt-3 pt-2 border-t border-slate-200/60 dark:border-white/[0.05] text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    <span
                      title={sensor.last_changed}
                      className="inline-flex items-center gap-1"
                    >
                      <Clock className="w-3 h-3" />
                      {formatRelativeTime(sensor.last_changed)}
                    </span>

                    {sensor.battery_pct !== null && (
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          lowBattery
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-slate-500 dark:text-slate-400"
                        }`}
                      >
                        {lowBattery ? (
                          <BatteryLow className="w-3.5 h-3.5" />
                        ) : (
                          <Battery className="w-3.5 h-3.5" />
                        )}
                        {Math.round(sensor.battery_pct)}%
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </GlassCard>

      {/* Ring Cameras & Ring Summarizer Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Ring Cameras */}
        <div className="lg:col-span-7">
          <GlassCard
            title="Ring Cameras"
            subtitle={`${security.cameras.filter((c) => c.status !== "offline").length} of ${security.cameras.length} online`}
            icon={<Camera className="w-4 h-4" />}
          >
            {security.cameras.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-6 text-center">
                No cameras configured.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {security.cameras.map((cam) => {
                  const statusBadge = getCameraStatusBadge(cam.status);
                  const lowBattery =
                    cam.battery_pct !== null && cam.battery_pct <= 20;

                  return (
                    <div
                      key={cam.id}
                      className="rounded-xl border border-slate-200/80 dark:border-white/[0.07] bg-slate-50/80 dark:bg-white/[0.03] overflow-hidden flex flex-col"
                    >
                      {/* Snapshot / Visual Header */}
                      <div className="relative h-28 bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-950 flex items-center justify-center">
                        {cam.snapshot_url ? (
                          <img
                            src={cam.snapshot_url}
                            alt={`${cam.name} latest snapshot`}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="flex flex-col items-center gap-1 text-slate-400">
                            {cam.status === "offline" ? (
                              <VideoOff className="w-6 h-6 opacity-60" />
                            ) : (
                              <Video className="w-6 h-6 opacity-70" />
                            )}
                            <span className="text-[10px] uppercase tracking-wider opacity-70">
                              {cam.status === "offline"
                                ? "Stream Offline"
                                : "Ring Live Feed"}
                            </span>
                          </div>
                        )}

                        <span
                          className={`absolute top-2.5 left-2.5 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-semibold border backdrop-blur-md ${statusBadge.pillClass}`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${statusBadge.dotClass}`}
                          />
                          {statusBadge.label}
                        </span>

                        {cam.battery_pct !== null && (
                          <span
                            className={`absolute top-2.5 right-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold tabular-nums backdrop-blur-md border ${
                              lowBattery
                                ? "bg-rose-500/80 text-white border-rose-400"
                                : "bg-slate-950/60 text-slate-100 border-white/15"
                            }`}
                          >
                            {lowBattery ? (
                              <BatteryLow className="w-3 h-3" />
                            ) : (
                              <Battery className="w-3 h-3" />
                            )}
                            {Math.round(cam.battery_pct)}%
                          </span>
                        )}
                      </div>

                      {/* Camera Details */}
                      <div className="p-3.5 flex-1 flex flex-col justify-between gap-2">
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {cam.name}
                            </h3>
                            <span className="text-[11px] text-slate-500 dark:text-slate-400 capitalize flex-shrink-0">
                              {resolveRoomName(cam.room_id)}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5 leading-relaxed">
                            {cam.last_event_summary ??
                              "No recent motion events summarized."}
                          </p>
                        </div>

                        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-200/60 dark:border-white/[0.06]">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            Last motion: {formatRelativeTime(cam.last_motion)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </GlassCard>
        </div>

        {/* Dedicated Ring Event Summaries Panel */}
        <div className="lg:col-span-5">
          <GlassCard
            title="Ring Event Summaries"
            subtitle="AI-generated motion & doorbell recaps"
            icon={<Sparkles className="w-4 h-4" />}
            action={
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                  security.ring_summarizer_connected
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                    : "bg-amber-500/15 text-amber-800 dark:text-amber-200 border-amber-500/30"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    security.ring_summarizer_connected
                      ? "bg-emerald-500"
                      : "bg-amber-500"
                  }`}
                />
                {security.ring_summarizer_connected
                  ? "Live ring-summarizer"
                  : "Simulated summaries"}
              </span>
            }
          >
            {security.ring_summaries.length === 0 ? (
              <div className="py-8 text-center space-y-1.5">
                <BellRing className="w-6 h-6 mx-auto text-slate-400 opacity-70" />
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No Ring event summaries yet.
                </p>
              </div>
            ) : (
              <ul className="space-y-3">
                {security.ring_summaries.map((item) => (
                  <li
                    key={item.id}
                    className="p-3 rounded-xl border border-slate-200/75 dark:border-white/[0.07] bg-slate-50/80 dark:bg-white/[0.03] space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {item.camera}
                      </span>
                      <div className="flex items-center gap-1.5 flex-shrink-0">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide border ${getSummarySeverityPill(
                            item.severity
                          )}`}
                        >
                          {item.severity}
                        </span>
                        <span className="text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                          {formatRelativeTime(item.timestamp)}
                        </span>
                      </div>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {item.summary}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </GlassCard>
        </div>
      </div>

      {/* Disarm Confirmation + PIN Modal */}
      <ConfirmModal
        open={disarmModalOpen}
        title="Disarm Ring Alarm"
        description={disarmDescription}
        confirmLabel="Disarm System"
        cancelLabel="Cancel"
        variant={security.state === "triggered" ? "danger" : "warning"}
        requirePin={security.pin_required_for_disarm}
        loading={disarmLoading}
        error={disarmError}
        onConfirm={handleConfirmDisarm}
        onCancel={() => {
          if (!disarmLoading) {
            setDisarmModalOpen(false);
            setDisarmError(null);
          }
        }}
      />
    </div>
  );
};
