import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  CloudSun,
  Minimize2,
  Music,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Thermometer,
  WashingMachine,
} from "lucide-react";
import type { DashboardSnapshot, NavSection } from "../../types/dashboard";

export interface KioskOverlayProps {
  open: boolean;
  snapshot: DashboardSnapshot | null;
  onExit: () => void;
  onNavigate?: (section: NavSection) => void;
}

export const KioskOverlay: React.FC<KioskOverlayProps> = ({
  open,
  snapshot,
  onExit,
  onNavigate,
}) => {
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    if (!open) return;
    setNow(new Date());
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onExit();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onExit]);

  if (!open) return null;

  const timeStr = now.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
  const dateStr = now.toLocaleDateString([], {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  const temps = snapshot
    ? [
        ...snapshot.climate.thermostats.map((t) => t.current_temp_f),
        ...snapshot.climate.room_sensors.map((s) => s.temperature_f),
      ]
    : [];
  const indoorAvg =
    temps.length > 0
      ? Math.round(temps.reduce((a, b) => a + b, 0) / temps.length)
      : null;

  const outdoorTemp = snapshot?.climate.outdoor_temp_f ?? null;
  const outdoorCondition = snapshot?.climate.outdoor_condition ?? null;

  const alarmState = snapshot?.security.state ?? "disarmed";
  const alarmLabel = alarmState.replace(/_/g, " ").toUpperCase();

  const activeAppliance =
    snapshot?.appliances.find((a) => a.status === "running") ??
    snapshot?.appliances.find((a) => a.status === "done") ??
    null;

  const nowPlaying =
    snapshot?.media_players.find((p) => p.state === "playing") ??
    snapshot?.media_players.find((p) => p.state === "paused" && p.media_title) ??
    null;

  const criticalAlerts =
    snapshot?.alerts.filter(
      (a) => a.severity === "critical" || a.severity === "warning"
    ) ?? [];

  const jump = (section: NavSection) => {
    onExit();
    onNavigate?.(section);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#050810] text-slate-100 flex flex-col justify-between p-6 sm:p-10 md:p-14 select-none animate-fade-in overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Kiosk ambient display"
    >
      {/* Top Bar */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="text-xs font-semibold uppercase tracking-[0.22em] text-indigo-400/90">
            {snapshot?.home_name ?? "Cardoni Home"} · Ambient Display
          </div>
          <div className="mt-2 flex items-center gap-3 flex-wrap">
            <button
              type="button"
              onClick={() => jump("security")}
              className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-semibold tracking-wide border transition-colors ${
                alarmState === "triggered"
                  ? "bg-rose-500/20 border-rose-500/50 text-rose-300 animate-pulse"
                  : alarmState === "disarmed"
                    ? "bg-white/[0.06] border-white/10 text-slate-300"
                    : "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
              }`}
            >
              {alarmState === "triggered" ? (
                <ShieldAlert className="w-4 h-4" />
              ) : alarmState === "disarmed" ? (
                <Shield className="w-4 h-4" />
              ) : (
                <ShieldCheck className="w-4 h-4" />
              )}
              <span>Ring Alarm · {alarmLabel}</span>
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-xs font-medium bg-white/[0.07] hover:bg-white/[0.14] text-slate-200 border border-white/10 transition-colors"
        >
          <Minimize2 className="w-3.5 h-3.5" />
          <span>Exit Kiosk</span>
        </button>
      </div>

      {/* Center Clock + Climate */}
      <div className="my-auto py-8 flex flex-col md:flex-row md:items-end justify-between gap-8">
        <div>
          <div className="text-6xl sm:text-8xl md:text-9xl font-semibold tracking-tight tabular-nums leading-none text-white">
            {timeStr}
          </div>
          <div className="mt-3 text-lg sm:text-2xl font-normal text-slate-400">
            {dateStr}
          </div>
        </div>

        <div className="flex items-center gap-6 sm:gap-10">
          {outdoorTemp !== null && (
            <div className="text-left md:text-right">
              <div className="flex items-center md:justify-end gap-2 text-slate-400 text-xs uppercase tracking-wider">
                <CloudSun className="w-4 h-4 text-amber-400" />
                <span>Outdoor</span>
              </div>
              <div className="text-4xl sm:text-5xl font-semibold tabular-nums mt-1">
                {Math.round(outdoorTemp)}°
              </div>
              {outdoorCondition && (
                <div className="text-sm text-slate-400 mt-0.5">
                  {outdoorCondition}
                </div>
              )}
            </div>
          )}

          {indoorAvg !== null && (
            <div className="text-left md:text-right">
              <div className="flex items-center md:justify-end gap-2 text-slate-400 text-xs uppercase tracking-wider">
                <Thermometer className="w-4 h-4 text-indigo-400" />
                <span>Indoor Avg</span>
              </div>
              <div className="text-4xl sm:text-5xl font-semibold tabular-nums mt-1">
                {indoorAvg}°
              </div>
              <div className="text-sm text-slate-400 mt-0.5">
                {snapshot?.climate.thermostats[0]?.hvac_action === "heating"
                  ? "Heating"
                  : snapshot?.climate.thermostats[0]?.hvac_action === "cooling"
                    ? "Cooling"
                    : "Comfortable"}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Ambient Strip: Alerts, Appliances, Now Playing */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-6 border-t border-white/[0.08]">
        {/* Active Appliance */}
        <button
          type="button"
          onClick={() => jump("appliances")}
          className="text-left p-4 rounded-2xl bg-white/[0.04] hover:bg-white/[0.07] border border-white/[0.07] transition-colors"
        >
          <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
            <WashingMachine className="w-4 h-4 text-indigo-400" />
            <span>Appliances</span>
          </div>
          {activeAppliance ? (
            <div className="mt-2">
              <div className="text-base font-medium text-white">
                {activeAppliance.name} ·{" "}
                <span className="text-indigo-300">
                  {activeAppliance.status === "running"
                    ? `${activeAppliance.remaining_minutes} min left`
                    : "Cycle Complete"}
                </span>
              </div>
              <div className="text-xs text-slate-400 mt-0.5">
                {activeAppliance.cycle_name ?? activeAppliance.phase ?? activeAppliance.status}
              </div>
            </div>
          ) : (
            <div className="mt-2 text-sm text-slate-400">
              All appliances idle
            </div>
          )}
        </button>

        {/* Now Playing */}
        <button
          type="button"
          onClick={() => jump("media")}
          className="text-left p-4 rounded-2xl bg-white/[0.04] hover:bg-white/[0.07] border border-white/[0.07] transition-colors"
        >
          <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
            <Music className="w-4 h-4 text-emerald-400" />
            <span>Now Playing</span>
          </div>
          {nowPlaying && nowPlaying.media_title ? (
            <div className="mt-2 min-w-0">
              <div className="text-base font-medium text-white truncate">
                {nowPlaying.media_title}
              </div>
              <div className="text-xs text-slate-400 truncate mt-0.5">
                {nowPlaying.media_artist ?? nowPlaying.source ?? "Audio"} ·{" "}
                {nowPlaying.name}
              </div>
            </div>
          ) : (
            <div className="mt-2 text-sm text-slate-400">
              Nothing playing
            </div>
          )}
        </button>

        {/* Critical Alerts */}
        <button
          type="button"
          onClick={() => jump("overview")}
          className={`text-left p-4 rounded-2xl border transition-colors ${
            criticalAlerts.length > 0
              ? "bg-rose-500/10 hover:bg-rose-500/15 border-rose-500/35"
              : "bg-white/[0.04] hover:bg-white/[0.07] border-white/[0.07]"
          }`}
        >
          <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-slate-400">
            <AlertTriangle
              className={`w-4 h-4 ${
                criticalAlerts.length > 0 ? "text-rose-400" : "text-slate-500"
              }`}
            />
            <span>Alerts</span>
          </div>
          {criticalAlerts.length > 0 ? (
            <div className="mt-2">
              <div className="text-base font-medium text-rose-200 truncate">
                {criticalAlerts[0].title}
              </div>
              <div className="text-xs text-rose-300/80 truncate mt-0.5">
                {criticalAlerts[0].message}
                {criticalAlerts.length > 1
                  ? ` (+${criticalAlerts.length - 1} more)`
                  : ""}
              </div>
            </div>
          ) : (
            <div className="mt-2 text-sm text-emerald-300/90">
              All home systems nominal
            </div>
          )}
        </button>
      </div>
    </div>
  );
};
