import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  BellRing,
  Check,
  CheckCircle2,
  Clock,
  DoorClosed,
  DoorOpen,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  WashingMachine,
  Wind,
  Zap,
} from "lucide-react";
import type { ApplianceAction, DashboardActions } from "../../api/client";
import type {
  Appliance,
  ApplianceStatus,
  DashboardSnapshot,
} from "../../types/dashboard";
import { GlassCard, type GlassHighlight } from "../ui/GlassCard";

export interface AppliancesViewProps {
  snapshot: DashboardSnapshot;
  actions: DashboardActions;
}

const STATUS_LABELS: Record<ApplianceStatus, string> = {
  running: "Running",
  done: "Done",
  paused: "Paused",
  idle: "Idle",
  error: "Error",
};

const STATUS_BADGE_STYLES: Record<ApplianceStatus, string> = {
  running:
    "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30",
  done: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35",
  paused:
    "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
  idle: "bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-400/25",
  error: "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/35",
};

const STATUS_HIGHLIGHT: Record<ApplianceStatus, GlassHighlight> = {
  running: "indigo",
  done: "emerald",
  paused: "amber",
  idle: "none",
  error: "rose",
};

const RING_STROKE_CLASSES: Record<ApplianceStatus, string> = {
  running: "stroke-indigo-500 dark:stroke-indigo-400",
  done: "stroke-emerald-500 dark:stroke-emerald-400",
  paused: "stroke-amber-500 dark:stroke-amber-400",
  idle: "stroke-slate-400 dark:stroke-slate-600",
  error: "stroke-rose-500 dark:stroke-rose-400",
};

function formatRoomFallback(roomId: string): string {
  return roomId
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function formatPower(watts: number): string {
  if (watts >= 100) {
    return `${Math.round(watts)} W`;
  }
  return `${watts.toFixed(1)} W`;
}

function formatCompletedAgo(completedAt: string | null): string | null {
  if (!completedAt) return null;
  const ts = Date.parse(completedAt);
  if (Number.isNaN(ts)) return null;
  const diffMins = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (diffMins < 1) return "Just now";
  if (diffMins === 1) return "1 min ago";
  if (diffMins < 60) return `${diffMins} min ago`;
  const hrs = Math.floor(diffMins / 60);
  return `${hrs}h ${diffMins % 60}m ago`;
}

function getApplianceIcon(type: Appliance["appliance_type"]): React.ReactNode {
  switch (type) {
    case "dryer":
      return <Wind className="w-4 h-4 text-amber-500 dark:text-amber-400" />;
    case "dishwasher":
      return <Sparkles className="w-4 h-4 text-sky-500 dark:text-sky-400" />;
    case "washer":
    default:
      return (
        <WashingMachine className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
      );
  }
}

interface ProgressRingProps {
  progressPct: number;
  remainingMinutes: number;
  status: ApplianceStatus;
}

const ProgressRing: React.FC<ProgressRingProps> = ({
  progressPct,
  remainingMinutes,
  status,
}) => {
  const size = 148;
  const strokeWidth = 10;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const clampedPct = Math.min(100, Math.max(0, progressPct));
  const displayPct = status === "done" ? 100 : clampedPct;
  const offset = circumference - (displayPct / 100) * circumference;

  const subLabel =
    status === "done"
      ? "Done"
      : status === "idle"
        ? "Idle"
        : status === "error"
          ? "Attention"
          : status === "paused"
            ? `${remainingMinutes} min · Paused`
            : `${remainingMinutes} min left`;

  return (
    <div className="relative flex-shrink-0 w-[148px] h-[148px] flex items-center justify-center">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        role="img"
        aria-label={`Cycle progress ${Math.round(displayPct)} percent, ${subLabel}`}
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          className="stroke-slate-200/80 dark:stroke-white/[0.08]"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className={`${RING_STROKE_CLASSES[status]} transition-[stroke-dashoffset] duration-500 ease-out`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-3">
        <span className="text-2xl font-bold tracking-tight tabular-nums text-slate-900 dark:text-white">
          {Math.round(displayPct)}%
        </span>
        <span
          className={[
            "text-xs font-medium mt-0.5 tabular-nums",
            status === "done"
              ? "text-emerald-600 dark:text-emerald-400 font-semibold"
              : status === "error"
                ? "text-rose-600 dark:text-rose-400 font-semibold"
                : "text-slate-500 dark:text-slate-400",
          ].join(" ")}
        >
          {subLabel}
        </span>
      </div>
    </div>
  );
};

export const AppliancesView: React.FC<AppliancesViewProps> = ({
  snapshot,
  actions,
}) => {
  const appliances = snapshot.appliances;
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const roomMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const room of snapshot.rooms) {
      map.set(room.id, room.name);
    }
    return map;
  }, [snapshot.rooms]);

  const runningCount = appliances.filter((a) => a.status === "running").length;
  const doneCount = appliances.filter((a) => a.status === "done").length;
  const totalPowerW = appliances.reduce((sum, a) => sum + a.power_w, 0);

  const runApplianceAction = async (
    applianceId: string,
    action: ApplianceAction
  ) => {
    const key = `${applianceId}:${action}`;
    setBusyKey(key);
    try {
      await actions.controlAppliance(applianceId, action);
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header summary bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Laundry &amp; Smart Appliances
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {runningCount} running · {doneCount} ready to unload ·{" "}
            <span className="tabular-nums">{formatPower(totalPowerW)}</span>{" "}
            combined draw
          </p>
        </div>

        <div className="flex items-center gap-2">
          {doneCount > 0 && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
              <BellRing className="w-3.5 h-3.5" />
              {doneCount} Cycle{doneCount === 1 ? "" : "s"} Complete
            </span>
          )}
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-slate-200/70 dark:bg-white/[0.06] text-slate-700 dark:text-slate-200 border border-slate-300/70 dark:border-white/[0.08] tabular-nums">
            <Zap className="w-3.5 h-3.5 text-amber-500" />
            {formatPower(totalPowerW)}
          </span>
        </div>
      </div>

      {/* Appliances Command Grid */}
      {appliances.length === 0 ? (
        <GlassCard>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            No smart appliances are configured in this snapshot.
          </p>
        </GlassCard>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
          {appliances.map((appliance) => {
            const roomName =
              roomMap.get(appliance.room_id) ??
              formatRoomFallback(appliance.room_id);
            const isDone = appliance.status === "done";
            const isRunning = appliance.status === "running";
            const isPaused = appliance.status === "paused";
            const isIdle = appliance.status === "idle";
            const isError = appliance.status === "error";
            const completedAgo = formatCompletedAgo(appliance.completed_at);

            const activePhaseIdx = appliance.phase
              ? appliance.phases.findIndex(
                  (p) => p.toLowerCase() === appliance.phase?.toLowerCase()
                )
              : -1;

            const isApplianceBusy = busyKey?.startsWith(`${appliance.id}:`) ?? false;

            return (
              <GlassCard
                key={appliance.id}
                title={appliance.name}
                subtitle={`${roomName} · ${appliance.cycle_name ?? "No active cycle"}`}
                icon={getApplianceIcon(appliance.appliance_type)}
                highlight={STATUS_HIGHLIGHT[appliance.status]}
                action={
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${STATUS_BADGE_STYLES[appliance.status]}`}
                  >
                    {isRunning && (
                      <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-pulse" />
                    )}
                    {isDone && <CheckCircle2 className="w-3.5 h-3.5" />}
                    {isError && <AlertTriangle className="w-3.5 h-3.5" />}
                    {STATUS_LABELS[appliance.status]}
                  </span>
                }
              >
                <div className="space-y-5">
                  {/* Prominent Cycle Complete — Acknowledge Banner */}
                  {isDone && (
                    <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-emerald-500/15 dark:bg-emerald-500/20 border border-emerald-500/35">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex-shrink-0 w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 flex items-center justify-center">
                          <CheckCircle2 className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-emerald-900 dark:text-emerald-100">
                            Cycle Complete — Ready to Unload
                          </div>
                          <div className="text-xs text-emerald-800/80 dark:text-emerald-200/80">
                            {appliance.cycle_name ?? "Cycle"} finished
                            {completedAgo ? ` · ${completedAgo}` : ""}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={isApplianceBusy}
                        onClick={() =>
                          void runApplianceAction(appliance.id, "acknowledge")
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm transition-colors disabled:opacity-50"
                      >
                        <Check className="w-4 h-4" />
                        Cycle Complete — Acknowledge
                      </button>
                    </div>
                  )}

                  {/* Progress Ring + Live Telemetry */}
                  <div className="flex flex-col sm:flex-row items-center gap-5">
                    <ProgressRing
                      progressPct={appliance.progress_pct}
                      remainingMinutes={appliance.remaining_minutes}
                      status={appliance.status}
                    />

                    <div className="flex-1 w-full grid grid-cols-2 gap-2.5">
                      <div className="p-3 rounded-xl bg-slate-100/80 dark:bg-white/[0.04] border border-slate-200/70 dark:border-white/[0.06]">
                        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          Active Cycle
                        </div>
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate mt-0.5">
                          {appliance.cycle_name ?? "Standby"}
                        </div>
                      </div>

                      <div className="p-3 rounded-xl bg-slate-100/80 dark:bg-white/[0.04] border border-slate-200/70 dark:border-white/[0.06]">
                        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          Time Remaining
                        </div>
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                          {isDone
                            ? "Complete"
                            : isIdle
                              ? "—"
                              : `${appliance.remaining_minutes} min`}
                        </div>
                      </div>

                      <div className="p-3 rounded-xl bg-slate-100/80 dark:bg-white/[0.04] border border-slate-200/70 dark:border-white/[0.06]">
                        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1">
                          <Zap className="w-3 h-3 text-amber-500" />
                          Live Power Draw
                        </div>
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums mt-0.5">
                          {formatPower(appliance.power_w)}
                        </div>
                      </div>

                      <div
                        className={[
                          "p-3 rounded-xl border",
                          appliance.door_open
                            ? "bg-amber-500/12 border-amber-500/35"
                            : "bg-slate-100/80 dark:bg-white/[0.04] border-slate-200/70 dark:border-white/[0.06]",
                        ].join(" ")}
                      >
                        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 flex items-center gap-1">
                          {appliance.door_open ? (
                            <DoorOpen className="w-3 h-3 text-amber-500" />
                          ) : (
                            <DoorClosed className="w-3 h-3 text-emerald-500" />
                          )}
                          Door / Lid
                        </div>
                        <div
                          className={[
                            "text-sm font-semibold mt-0.5",
                            appliance.door_open
                              ? "text-amber-700 dark:text-amber-300"
                              : "text-slate-900 dark:text-slate-100",
                          ].join(" ")}
                        >
                          {appliance.door_open ? "Open" : "Closed"}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Cycle Phase Timeline Stepper */}
                  {appliance.phases.length > 0 && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        <span>Cycle Phase Timeline</span>
                        {appliance.phase && (
                          <span className="normal-case font-medium text-slate-700 dark:text-slate-300">
                            Current: {appliance.phase}
                          </span>
                        )}
                      </div>
                      <ol className="flex items-center w-full gap-1">
                        {appliance.phases.map((phaseName, idx) => {
                          const isCompletedPhase =
                            isDone ||
                            (activePhaseIdx > -1 && idx < activePhaseIdx);
                          const isCurrentPhase =
                            !isDone && !isIdle && idx === activePhaseIdx;

                          return (
                            <li
                              key={phaseName}
                              className="flex-1 flex flex-col items-center min-w-0"
                            >
                              <div className="flex items-center w-full">
                                <div
                                  className={[
                                    "h-0.5 flex-1 transition-colors",
                                    idx === 0
                                      ? "bg-transparent"
                                      : isCompletedPhase || isCurrentPhase
                                        ? isDone
                                          ? "bg-emerald-500"
                                          : "bg-indigo-500"
                                        : "bg-slate-200 dark:bg-white/10",
                                  ].join(" ")}
                                />
                                <div
                                  className={[
                                    "flex-shrink-0 w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold border transition-all",
                                    isCompletedPhase
                                      ? "bg-emerald-500 border-emerald-500 text-white"
                                      : isCurrentPhase
                                        ? isPaused
                                          ? "bg-amber-500 border-amber-400 text-white ring-4 ring-amber-500/20"
                                          : "bg-indigo-600 border-indigo-400 text-white ring-4 ring-indigo-500/20"
                                        : "bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-white/15 text-slate-500 dark:text-slate-400",
                                  ].join(" ")}
                                >
                                  {isCompletedPhase ? (
                                    <Check className="w-3.5 h-3.5" />
                                  ) : (
                                    idx + 1
                                  )}
                                </div>
                                <div
                                  className={[
                                    "h-0.5 flex-1 transition-colors",
                                    idx === appliance.phases.length - 1
                                      ? "bg-transparent"
                                      : isCompletedPhase
                                        ? isDone
                                          ? "bg-emerald-500"
                                          : "bg-indigo-500"
                                        : "bg-slate-200 dark:bg-white/10",
                                  ].join(" ")}
                                />
                              </div>
                              <span
                                className={[
                                  "mt-1.5 text-[11px] truncate max-w-full px-0.5",
                                  isCurrentPhase
                                    ? "font-semibold text-indigo-700 dark:text-indigo-300"
                                    : isCompletedPhase
                                      ? "font-medium text-emerald-700 dark:text-emerald-300"
                                      : "text-slate-500 dark:text-slate-400",
                                ].join(" ")}
                              >
                                {phaseName}
                              </span>
                            </li>
                          );
                        })}
                      </ol>
                    </div>
                  )}

                  {/* Practical Controls */}
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200/70 dark:border-white/[0.08]">
                    {(isIdle || isDone || isError) && (
                      <button
                        type="button"
                        disabled={isApplianceBusy || appliance.door_open}
                        onClick={() =>
                          void runApplianceAction(appliance.id, "start")
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Start Cycle
                      </button>
                    )}

                    {isRunning && (
                      <button
                        type="button"
                        disabled={isApplianceBusy}
                        onClick={() =>
                          void runApplianceAction(appliance.id, "pause")
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-sm transition-colors disabled:opacity-45"
                      >
                        <Pause className="w-3.5 h-3.5" />
                        Pause
                      </button>
                    )}

                    {isPaused && (
                      <button
                        type="button"
                        disabled={isApplianceBusy || appliance.door_open}
                        onClick={() =>
                          void runApplianceAction(appliance.id, "resume")
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-sm transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Resume
                      </button>
                    )}

                    {!isIdle && (
                      <button
                        type="button"
                        disabled={isApplianceBusy}
                        onClick={() =>
                          void runApplianceAction(appliance.id, "reset")
                        }
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-white/[0.08] transition-colors disabled:opacity-45"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reset
                      </button>
                    )}

                    {appliance.door_open && (isIdle || isPaused || isDone) && (
                      <span className="text-xs text-amber-600 dark:text-amber-400 ml-auto">
                        Close door to start or resume
                      </span>
                    )}
                  </div>
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}
    </div>
  );
};
