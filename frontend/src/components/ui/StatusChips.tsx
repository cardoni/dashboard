import React from "react";
import {
  AlertTriangle,
  Bell,
  Lightbulb,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Thermometer,
  WashingMachine,
  Wifi,
  WifiOff,
} from "lucide-react";
import type { AlarmState, DashboardSnapshot, NavSection } from "../../types/dashboard";

export interface StatusChipsProps {
  snapshot: DashboardSnapshot;
  activeSection?: NavSection;
  onNavigate: (section: NavSection) => void;
  className?: string;
}

type ChipTone = "emerald" | "amber" | "rose" | "indigo" | "neutral";

const TONE_CLASSES: Record<ChipTone, string> = {
  emerald:
    "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/20",
  amber:
    "bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/35 hover:bg-amber-500/25",
  rose:
    "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/40 hover:bg-rose-500/25",
  indigo:
    "bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border-indigo-500/30 hover:bg-indigo-500/20",
  neutral:
    "bg-white/70 dark:bg-white/[0.06] text-slate-700 dark:text-slate-200 border-slate-200/80 dark:border-white/[0.09] hover:bg-slate-100 dark:hover:bg-white/[0.11]",
};

function formatAlarmChip(state: AlarmState): { label: string; tone: ChipTone } {
  switch (state) {
    case "armed_home":
      return { label: "Armed Home", tone: "emerald" };
    case "armed_away":
      return { label: "Armed Away", tone: "indigo" };
    case "arming":
      return { label: "Arming...", tone: "amber" };
    case "pending":
      return { label: "Entry Delay", tone: "amber" };
    case "triggered":
      return { label: "ALARM TRIGGERED", tone: "rose" };
    case "disarmed":
    default:
      return { label: "Disarmed", tone: "neutral" };
  }
}

export const StatusChips: React.FC<StatusChipsProps> = ({
  snapshot,
  activeSection,
  onNavigate,
  className = "",
}) => {
  const alarmInfo = formatAlarmChip(snapshot.security.state);

  // Average indoor temperature across thermostats + room sensors
  const temps: number[] = [
    ...snapshot.climate.thermostats.map((t) => t.current_temp_f),
    ...snapshot.climate.room_sensors.map((s) => s.temperature_f),
  ];
  const avgTemp =
    temps.length > 0
      ? Math.round(temps.reduce((acc, v) => acc + v, 0) / temps.length)
      : null;

  const lightsOn = snapshot.lights.filter((l) => l.is_on).length;
  const lightsTotal = snapshot.lights.length;

  const activeAppliances = snapshot.appliances.filter(
    (a) => a.status === "running" || a.status === "done" || a.status === "error"
  );
  const runningAppliances = snapshot.appliances.filter((a) => a.status === "running");

  const wanOnline = snapshot.network.wan_online;
  const latency = Math.round(snapshot.network.latency_ms);

  const offlineDevices = snapshot.devices.filter((d) => !d.online).length;
  const alertCount = snapshot.alerts.length + offlineDevices;
  const hasCriticalAlert =
    snapshot.alerts.some((a) => a.severity === "critical") ||
    snapshot.security.state === "triggered";

  const chips: Array<{
    id: string;
    section: NavSection;
    icon: React.ReactNode;
    label: string;
    tone: ChipTone;
    pulse?: boolean;
  }> = [
    {
      id: "alarm",
      section: "security",
      icon:
        snapshot.security.state === "triggered" ? (
          <ShieldAlert className="w-3.5 h-3.5" />
        ) : snapshot.security.state === "disarmed" ? (
          <Shield className="w-3.5 h-3.5" />
        ) : (
          <ShieldCheck className="w-3.5 h-3.5" />
        ),
      label: alarmInfo.label,
      tone: alarmInfo.tone,
      pulse: snapshot.security.state === "triggered" || snapshot.security.state === "pending",
    },
    {
      id: "climate",
      section: "climate",
      icon: <Thermometer className="w-3.5 h-3.5" />,
      label: avgTemp !== null ? `${avgTemp}°F Avg` : "Climate",
      tone: "neutral",
    },
    {
      id: "lights",
      section: "lights",
      icon: <Lightbulb className="w-3.5 h-3.5" />,
      label: `${lightsOn}/${lightsTotal} Lights`,
      tone: lightsOn > 0 ? "amber" : "neutral",
    },
    {
      id: "appliances",
      section: "appliances",
      icon: <WashingMachine className="w-3.5 h-3.5" />,
      label:
        runningAppliances.length > 0
          ? `${runningAppliances.length} Running (${Math.min(...runningAppliances.map((a) => a.remaining_minutes))}m)`
          : activeAppliances.length > 0
            ? `${activeAppliances.length} Done`
            : "Appliances Idle",
      tone:
        runningAppliances.length > 0
          ? "indigo"
          : activeAppliances.length > 0
            ? "emerald"
            : "neutral",
    },
    {
      id: "network",
      section: "network",
      icon: wanOnline ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />,
      label: wanOnline ? `WAN ${latency}ms` : "WAN Offline",
      tone: !wanOnline ? "rose" : latency > 60 ? "amber" : "emerald",
    },
    {
      id: "alerts",
      section: alertCount > 0 && offlineDevices > 0 ? "devices" : "overview",
      icon: hasCriticalAlert ? (
        <AlertTriangle className="w-3.5 h-3.5" />
      ) : (
        <Bell className="w-3.5 h-3.5" />
      ),
      label:
        alertCount > 0
          ? `${alertCount} Alert${alertCount === 1 ? "" : "s"}`
          : "All Nominal",
      tone: hasCriticalAlert ? "rose" : alertCount > 0 ? "amber" : "neutral",
      pulse: hasCriticalAlert,
    },
  ];

  return (
    <div
      className={`flex items-center gap-2 overflow-x-auto no-scrollbar py-1 ${className}`}
      role="navigation"
      aria-label="Quick home status"
    >
      {chips.map((chip) => {
        const isActive = activeSection === chip.section;
        return (
          <button
            key={chip.id}
            type="button"
            onClick={() => onNavigate(chip.section)}
            className={[
              "flex-shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border backdrop-blur-md transition-all cursor-pointer",
              TONE_CLASSES[chip.tone],
              isActive ? "ring-2 ring-indigo-500/50 dark:ring-indigo-400/50" : "",
              chip.pulse ? "animate-pulse" : "",
            ]
              .filter(Boolean)
              .join(" ")}
          >
            {chip.icon}
            <span className="whitespace-nowrap">{chip.label}</span>
          </button>
        );
      })}
    </div>
  );
};
