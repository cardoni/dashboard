import React from "react";
import {
  Cloud,
  CloudRain,
  CloudSun,
  Droplets,
  Fan,
  Flame,
  Home,
  Minus,
  Moon,
  Plus,
  Power,
  Snowflake,
  Sparkles,
  Sun,
  Thermometer,
  Wind,
} from "lucide-react";
import type { DashboardActions } from "../../api/client";
import type {
  DashboardSnapshot,
  HvacAction,
  HvacMode,
  Thermostat,
} from "../../types/dashboard";
import { BubbleSlider, type BubbleAccent } from "../ui/BubbleSlider";
import { GlassCard, type GlassHighlight } from "../ui/GlassCard";
import { Sparkline } from "../ui/Sparkline";

export interface ClimateViewProps {
  snapshot: DashboardSnapshot;
  actions: DashboardActions;
}

const HVAC_MODES: { value: Exclude<HvacMode, "fan_only">; label: string }[] = [
  { value: "off", label: "Off" },
  { value: "heat", label: "Heat" },
  { value: "cool", label: "Cool" },
  { value: "heat_cool", label: "Heat/Cool" },
  { value: "auto", label: "Auto" },
];

const PRESET_MODES: {
  value: Thermostat["preset_mode"];
  label: string;
}[] = [
  { value: "home", label: "Home" },
  { value: "away", label: "Away" },
  { value: "sleep", label: "Sleep" },
  { value: "eco", label: "Eco" },
];

const FAN_MODES: {
  value: Thermostat["fan_mode"];
  label: string;
}[] = [
  { value: "auto", label: "Auto" },
  { value: "on", label: "On" },
  { value: "circulate", label: "Circulate" },
];

function getWeatherIcon(condition: string | null): React.ReactNode {
  const normalized = (condition ?? "").toLowerCase();
  if (normalized.includes("rain") || normalized.includes("shower") || normalized.includes("storm")) {
    return <CloudRain className="w-4 h-4 text-sky-500 dark:text-sky-400" />;
  }
  if (normalized.includes("sun") || normalized.includes("clear")) {
    return <Sun className="w-4 h-4 text-amber-500 dark:text-amber-400" />;
  }
  if (normalized.includes("partly") || normalized.includes("mostly")) {
    return <CloudSun className="w-4 h-4 text-amber-500 dark:text-amber-400" />;
  }
  return <Cloud className="w-4 h-4 text-slate-500 dark:text-slate-400" />;
}

function getActionBadge(action: HvacAction): {
  label: string;
  classes: string;
  icon: React.ReactNode;
} {
  switch (action) {
    case "heating":
      return {
        label: "Heating",
        classes:
          "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
        icon: <Flame className="w-3.5 h-3.5" />,
      };
    case "cooling":
      return {
        label: "Cooling",
        classes:
          "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30",
        icon: <Snowflake className="w-3.5 h-3.5" />,
      };
    case "fan":
      return {
        label: "Fan",
        classes:
          "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
        icon: <Wind className="w-3.5 h-3.5" />,
      };
    case "off":
      return {
        label: "Off",
        classes:
          "bg-slate-200/80 dark:bg-white/[0.06] text-slate-600 dark:text-slate-400 border-slate-300/70 dark:border-white/[0.08]",
        icon: <Power className="w-3.5 h-3.5" />,
      };
    case "idle":
    default:
      return {
        label: "Idle",
        classes:
          "bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/25",
        icon: <Sparkles className="w-3.5 h-3.5" />,
      };
  }
}

function getThermostatHighlight(action: HvacAction): GlassHighlight {
  if (action === "heating") return "amber";
  if (action === "cooling") return "indigo";
  if (action === "fan") return "emerald";
  return "none";
}

function getThermostatAccent(thermostat: Thermostat): BubbleAccent {
  if (thermostat.hvac_action === "heating" || thermostat.hvac_mode === "heat") {
    return "amber";
  }
  if (thermostat.hvac_action === "cooling" || thermostat.hvac_mode === "cool") {
    return "sky";
  }
  return "indigo";
}

function getPresetIcon(preset: Thermostat["preset_mode"]): React.ReactNode {
  switch (preset) {
    case "home":
      return <Home className="w-3.5 h-3.5" />;
    case "sleep":
      return <Moon className="w-3.5 h-3.5" />;
    case "eco":
      return <Sparkles className="w-3.5 h-3.5" />;
    case "away":
    default:
      return <Power className="w-3.5 h-3.5" />;
  }
}

export const ClimateView: React.FC<ClimateViewProps> = ({
  snapshot,
  actions,
}) => {
  const { climate } = snapshot;
  const { thermostats, room_sensors: roomSensors, outdoor_temp_f, outdoor_condition } = climate;

  const indoorTemps =
    roomSensors.length > 0
      ? roomSensors.map((s) => s.temperature_f)
      : thermostats.map((t) => t.current_temp_f);

  const avgIndoorTemp =
    indoorTemps.length > 0
      ? indoorTemps.reduce((sum, val) => sum + val, 0) / indoorTemps.length
      : null;

  const primaryTargetTemp = thermostats[0]?.target_temp_f ?? null;

  const handleStepTemp = (thermostat: Thermostat, delta: number) => {
    const nextTemp = Math.min(
      thermostat.max_temp_f,
      Math.max(thermostat.min_temp_f, Math.round(thermostat.target_temp_f + delta))
    );
    if (nextTemp !== thermostat.target_temp_f) {
      void actions.controlThermostat(thermostat.id, { target_temp_f: nextTemp });
    }
  };

  return (
    <div className="space-y-6">
      {/* Outdoor Weather & Indoor Average Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            Climate Control
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Thermostats, modes, and per-room comfort sensors
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Outdoor weather pill */}
          <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-white/80 dark:bg-slate-900/70 backdrop-blur-xl border border-slate-200/80 dark:border-white/[0.08] shadow-sm">
            {getWeatherIcon(outdoor_condition)}
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Outdoor
            </span>
            <span className="text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {outdoor_temp_f !== null ? `${Math.round(outdoor_temp_f)}°F` : "—"}
            </span>
            {outdoor_condition && (
              <>
                <span className="text-slate-300 dark:text-slate-600">•</span>
                <span className="text-xs text-slate-600 dark:text-slate-300">
                  {outdoor_condition}
                </span>
              </>
            )}
          </div>

          {/* Average indoor temp pill */}
          <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full bg-white/80 dark:bg-slate-900/70 backdrop-blur-xl border border-slate-200/80 dark:border-white/[0.08] shadow-sm">
            <Thermometer className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Avg Indoor
            </span>
            <span className="text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {avgIndoorTemp !== null ? `${avgIndoorTemp.toFixed(1)}°F` : "—"}
            </span>
          </div>
        </div>
      </div>

      {/* Thermostat Control Cards */}
      <section className="space-y-3">
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {thermostats.map((thermostat) => {
            const actionBadge = getActionBadge(thermostat.hvac_action);
            const accent = getThermostatAccent(thermostat);
            const isOff = thermostat.hvac_mode === "off";
            const canDecrease = !isOff && thermostat.target_temp_f > thermostat.min_temp_f;
            const canIncrease = !isOff && thermostat.target_temp_f < thermostat.max_temp_f;

            return (
              <GlassCard
                key={thermostat.id}
                title={thermostat.name}
                subtitle={`Range ${thermostat.min_temp_f}°F – ${thermostat.max_temp_f}°F`}
                icon={<Thermometer className="w-4 h-4" />}
                highlight={getThermostatHighlight(thermostat.hvac_action)}
                action={
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${actionBadge.classes}`}
                  >
                    {actionBadge.icon}
                    {actionBadge.label}
                  </span>
                }
              >
                <div className="space-y-5">
                  {/* Prominent Current Temp, Humidity, and Target Stepper */}
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-baseline gap-4">
                      <div>
                        <div className="text-[11px] uppercase tracking-wider font-medium text-slate-500 dark:text-slate-400">
                          Current
                        </div>
                        <div className="text-4xl font-bold tracking-tight tabular-nums text-slate-900 dark:text-white">
                          {thermostat.current_temp_f.toFixed(1)}
                          <span className="text-xl font-medium text-slate-400 dark:text-slate-500 ml-0.5">
                            °F
                          </span>
                        </div>
                      </div>

                      {thermostat.humidity_pct !== null && (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-slate-100/90 dark:bg-white/[0.05] border border-slate-200/70 dark:border-white/[0.07] text-xs font-medium text-slate-700 dark:text-slate-300 tabular-nums">
                          <Droplets className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400" />
                          {Math.round(thermostat.humidity_pct)}%
                        </div>
                      )}
                    </div>

                    {/* - / + 1°F Step Buttons */}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-label={`Decrease ${thermostat.name} target temperature`}
                        disabled={!canDecrease}
                        onClick={() => handleStepTemp(thermostat, -1)}
                        className="w-10 h-10 rounded-full flex items-center justify-center bg-slate-100 dark:bg-white/[0.07] hover:bg-slate-200 dark:hover:bg-white/[0.13] border border-slate-200/80 dark:border-white/[0.1] text-slate-800 dark:text-slate-100 transition active:scale-95 disabled:opacity-40 disabled:pointer-events-none"
                      >
                        <Minus className="w-4 h-4" />
                      </button>

                      <div className="min-w-[68px] text-center">
                        <div className="text-[10px] uppercase tracking-wider font-medium text-slate-500 dark:text-slate-400">
                          Target
                        </div>
                        <div className="text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {isOff ? "Off" : `${Math.round(thermostat.target_temp_f)}°F`}
                        </div>
                      </div>

                      <button
                        type="button"
                        aria-label={`Increase ${thermostat.name} target temperature`}
                        disabled={!canIncrease}
                        onClick={() => handleStepTemp(thermostat, 1)}
                        className="w-10 h-10 rounded-full flex items-center justify-center bg-slate-100 dark:bg-white/[0.07] hover:bg-slate-200 dark:hover:bg-white/[0.13] border border-slate-200/80 dark:border-white/[0.1] text-slate-800 dark:text-slate-100 transition active:scale-95 disabled:opacity-40 disabled:pointer-events-none"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  {/* Tactile BubbleSlider */}
                  <BubbleSlider
                    value={thermostat.target_temp_f}
                    min={thermostat.min_temp_f}
                    max={thermostat.max_temp_f}
                    step={1}
                    unit="°F"
                    label="Target Temperature"
                    icon={<Thermometer className="w-4 h-4" />}
                    accent={accent}
                    disabled={isOff}
                    onCommit={(val) => {
                      void actions.controlThermostat(thermostat.id, {
                        target_temp_f: val,
                      });
                    }}
                  />

                  {/* HVAC Mode Segmented Selector */}
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      HVAC Mode
                    </div>
                    <div className="grid grid-cols-5 gap-1 p-1 rounded-xl bg-slate-100/90 dark:bg-white/[0.05] border border-slate-200/70 dark:border-white/[0.07]">
                      {HVAC_MODES.map((mode) => {
                        const active = thermostat.hvac_mode === mode.value;
                        return (
                          <button
                            key={mode.value}
                            type="button"
                            onClick={() => {
                              void actions.controlThermostat(thermostat.id, {
                                hvac_mode: mode.value,
                              });
                            }}
                            className={[
                              "px-2 py-1.5 rounded-lg text-xs font-medium transition-all",
                              active
                                ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm ring-1 ring-slate-200/80 dark:ring-white/15"
                                : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200",
                            ].join(" ")}
                          >
                            {mode.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Preset Mode & Fan Mode Pills */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Preset
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {PRESET_MODES.map((preset) => {
                          const active = thermostat.preset_mode === preset.value;
                          return (
                            <button
                              key={preset.value}
                              type="button"
                              onClick={() => {
                                void actions.controlThermostat(thermostat.id, {
                                  preset_mode: preset.value,
                                });
                              }}
                              className={[
                                "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition-colors",
                                active
                                  ? "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/40"
                                  : "bg-slate-100/80 dark:bg-white/[0.04] text-slate-600 dark:text-slate-400 border-slate-200/70 dark:border-white/[0.08] hover:text-slate-900 dark:hover:text-slate-200",
                              ].join(" ")}
                            >
                              {getPresetIcon(preset.value)}
                              {preset.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Fan
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {FAN_MODES.map((fan) => {
                          const active = thermostat.fan_mode === fan.value;
                          return (
                            <button
                              key={fan.value}
                              type="button"
                              onClick={() => {
                                void actions.controlThermostat(thermostat.id, {
                                  fan_mode: fan.value,
                                });
                              }}
                              className={[
                                "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition-colors",
                                active
                                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40"
                                  : "bg-slate-100/80 dark:bg-white/[0.04] text-slate-600 dark:text-slate-400 border-slate-200/70 dark:border-white/[0.08] hover:text-slate-900 dark:hover:text-slate-200",
                              ].join(" ")}
                            >
                              <Fan className="w-3.5 h-3.5" />
                              {fan.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* 24-Hour Temperature Sparkline */}
                  <div className="pt-2 border-t border-slate-200/70 dark:border-white/[0.07]">
                    <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
                      24-Hour Temperature
                    </div>
                    <Sparkline
                      points={thermostat.history_24h}
                      color={accent}
                      height={54}
                      unit="°F"
                      showMinMax
                    />
                  </div>
                </div>
              </GlassCard>
            );
          })}
        </div>
      </section>

      {/* Per-Room Climate Sensor Grid */}
      {roomSensors.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Room Climate Sensors
            </h3>
            {primaryTargetTemp !== null && (
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Delta vs. {Math.round(primaryTargetTemp)}°F primary target
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {roomSensors.map((sensor) => {
              const delta =
                primaryTargetTemp !== null
                  ? sensor.temperature_f - primaryTargetTemp
                  : null;

              let deltaLabel = "—";
              let deltaClasses =
                "bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-slate-400";
              let sparkColor = "indigo";

              if (delta !== null) {
                if (Math.abs(delta) < 0.3) {
                  deltaLabel = "On target";
                  deltaClasses =
                    "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300";
                  sparkColor = "emerald";
                } else if (delta > 0) {
                  deltaLabel = `+${delta.toFixed(1)}°F`;
                  deltaClasses =
                    "bg-amber-500/15 text-amber-700 dark:text-amber-300";
                  sparkColor = "amber";
                } else {
                  deltaLabel = `${delta.toFixed(1)}°F`;
                  deltaClasses = "bg-sky-500/15 text-sky-700 dark:text-sky-300";
                  sparkColor = "sky";
                }
              }

              return (
                <GlassCard key={sensor.id} padding="sm">
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <div className="min-w-0">
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {sensor.room_name}
                      </h4>
                      <div className="flex items-center gap-2.5 mt-1">
                        <span className="text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                          {sensor.temperature_f.toFixed(1)}°F
                        </span>
                        {sensor.humidity_pct !== null && (
                          <span className="inline-flex items-center gap-1 text-xs font-medium tabular-nums text-slate-500 dark:text-slate-400">
                            <Droplets className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400" />
                            {Math.round(sensor.humidity_pct)}%
                          </span>
                        )}
                      </div>
                    </div>

                    <span
                      className={`flex-shrink-0 px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums ${deltaClasses}`}
                    >
                      {deltaLabel}
                    </span>
                  </div>

                  <Sparkline
                    points={sensor.history_24h}
                    color={sparkColor}
                    height={44}
                    unit="°F"
                    showMinMax
                  />
                </GlassCard>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
};
