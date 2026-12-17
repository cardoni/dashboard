import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Bed,
  Coffee,
  Film,
  Flame,
  Home,
  Lamp,
  Lightbulb,
  Moon,
  Power,
  Sparkles,
  Sun,
  Sunrise,
  Sunset,
  Utensils,
  Zap,
} from "lucide-react";
import type { DashboardActions } from "../../api/client";
import type {
  DashboardSnapshot,
  LightEntity,
  RoomSummary,
} from "../../types/dashboard";
import { BubbleSlider } from "../ui/BubbleSlider";
import { GlassCard } from "../ui/GlassCard";

export interface LightsViewProps {
  snapshot: DashboardSnapshot;
  actions: DashboardActions;
}

function getSceneIcon(iconName: string): React.ReactNode {
  const key = iconName.toLowerCase();
  if (key.includes("movie") || key.includes("film") || key.includes("cinema") || key.includes("tv")) {
    return <Film className="w-4 h-4" />;
  }
  if (key.includes("moon") || key.includes("night") || key.includes("sleep")) {
    return <Moon className="w-4 h-4" />;
  }
  if (key.includes("bed")) {
    return <Bed className="w-4 h-4" />;
  }
  if (key.includes("sunrise") || key.includes("morning")) {
    return <Sunrise className="w-4 h-4" />;
  }
  if (key.includes("sunset") || key.includes("evening") || key.includes("relax")) {
    return <Sunset className="w-4 h-4" />;
  }
  if (key.includes("sun") || key.includes("bright") || key.includes("day")) {
    return <Sun className="w-4 h-4" />;
  }
  if (key.includes("coffee") || key.includes("focus") || key.includes("work")) {
    return <Coffee className="w-4 h-4" />;
  }
  if (key.includes("dinner") || key.includes("utensil") || key.includes("kitchen")) {
    return <Utensils className="w-4 h-4" />;
  }
  if (key.includes("flame") || key.includes("cozy") || key.includes("warm")) {
    return <Flame className="w-4 h-4" />;
  }
  if (key.includes("lamp") || key.includes("light")) {
    return <Lamp className="w-4 h-4" />;
  }
  if (key.includes("home")) {
    return <Home className="w-4 h-4" />;
  }
  return <Sparkles className="w-4 h-4" />;
}

interface ColorTempSliderProps {
  value: number;
  min: number;
  max: number;
  label: string;
  onCommit: (kelvin: number) => void;
}

const ColorTempSlider: React.FC<ColorTempSliderProps> = ({
  value,
  min,
  max,
  label,
  onCommit,
}) => {
  const [draft, setDraft] = useState<number>(value);
  const draggingRef = useRef(false);

  useEffect(() => {
    if (!draggingRef.current) {
      setDraft(value);
    }
  }, [value]);

  const span = Math.max(max - min, 1);
  const clamped = Math.min(max, Math.max(min, draft));
  const pct = ((clamped - min) / span) * 100;

  const commitValue = (nextVal: number) => {
    draggingRef.current = false;
    onCommit(nextVal);
  };

  const toneLabel =
    clamped <= 2900 ? "Warm" : clamped <= 4500 ? "Neutral" : "Daylight";

  return (
    <div className="space-y-1">
      <div className="relative h-10 w-full rounded-full overflow-hidden select-none border border-slate-300/80 dark:border-white/[0.1] bg-gradient-to-r from-amber-400/45 via-amber-100/50 to-sky-400/45 dark:from-amber-500/40 dark:via-slate-200/15 dark:to-sky-400/40">
        {/* Marker thumb indicator */}
        <div
          aria-hidden="true"
          className="absolute top-1.5 bottom-1.5 w-1.5 -ml-0.5 rounded-full bg-slate-900/80 dark:bg-white shadow-sm pointer-events-none transition-[left] duration-75"
          style={{ left: `calc(${pct}% )` }}
        />

        {/* Labels */}
        <div className="relative z-10 h-full px-3 flex items-center justify-between gap-2 pointer-events-none">
          <span className="text-[11px] font-medium text-slate-800 dark:text-slate-100">
            Color Temp • {toneLabel}
          </span>
          <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums bg-white/85 dark:bg-slate-950/65 text-slate-900 dark:text-slate-100 border border-slate-200/70 dark:border-white/[0.08]">
            {Math.round(clamped)}K
          </span>
        </div>

        <input
          type="range"
          aria-label={label}
          min={min}
          max={max}
          step={100}
          value={clamped}
          onPointerDown={() => {
            draggingRef.current = true;
          }}
          onChange={(e) => {
            setDraft(Number(e.target.value));
          }}
          onPointerUp={(e) => {
            commitValue(Number((e.target as HTMLInputElement).value));
          }}
          onTouchEnd={(e) => {
            commitValue(Number((e.target as HTMLInputElement).value));
          }}
          onKeyUp={(e) => {
            if (
              e.key === "ArrowLeft" ||
              e.key === "ArrowRight" ||
              e.key === "ArrowUp" ||
              e.key === "ArrowDown" ||
              e.key === "Home" ||
              e.key === "End"
            ) {
              commitValue(Number((e.target as HTMLInputElement).value));
            }
          }}
          className="bubble-range absolute inset-0 z-20 w-full h-full opacity-0 cursor-pointer"
        />
      </div>

      <div className="flex items-center justify-between px-1.5 text-[10px] font-medium tabular-nums text-slate-500 dark:text-slate-400">
        <span>Warm {min}K</span>
        <span>Daylight {max}K</span>
      </div>
    </div>
  );
};

export const LightsView: React.FC<LightsViewProps> = ({
  snapshot,
  actions,
}) => {
  const [activatingSceneId, setActivatingSceneId] = useState<string | null>(
    null
  );

  const totalLights = snapshot.lights.length;
  const lightsOnCount = snapshot.lights.filter((light) => light.is_on).length;
  const totalPowerW = snapshot.lights.reduce(
    (sum, light) => sum + (light.is_on && light.power_w !== null ? light.power_w : 0),
    0
  );

  const roomGroups = useMemo(() => {
    const lightsByRoom = new Map<string, LightEntity[]>();
    for (const light of snapshot.lights) {
      const existing = lightsByRoom.get(light.room_id) ?? [];
      existing.push(light);
      lightsByRoom.set(light.room_id, existing);
    }

    const groups: { room: RoomSummary; lights: LightEntity[] }[] = [];
    const seenRoomIds = new Set<string>();

    for (const room of snapshot.rooms) {
      const roomLights = lightsByRoom.get(room.id);
      if (roomLights && roomLights.length > 0) {
        groups.push({ room, lights: roomLights });
        seenRoomIds.add(room.id);
      }
    }

    for (const [roomId, roomLights] of lightsByRoom.entries()) {
      if (!seenRoomIds.has(roomId) && roomLights.length > 0) {
        groups.push({
          room: {
            id: roomId,
            name: roomId.replace(/[_-]/g, " "),
            floor: "",
            icon: "lamp",
            temperature_f: null,
            humidity_pct: null,
            lights_on: roomLights.filter((l) => l.is_on).length,
            lights_total: roomLights.length,
            occupancy: false,
            media_playing: false,
          },
          lights: roomLights,
        });
      }
    }

    return groups;
  }, [snapshot.lights, snapshot.rooms]);

  const handleActivateScene = async (sceneId: string) => {
    setActivatingSceneId(sceneId);
    try {
      await actions.activateScene(sceneId);
    } finally {
      setActivatingSceneId((current) => (current === sceneId ? null : current));
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Lighting Master Bar */}
      <GlassCard
        highlight={lightsOnCount > 0 ? "amber" : "none"}
        padding="md"
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-3">
              <div
                className={[
                  "w-11 h-11 rounded-2xl flex items-center justify-center border transition-colors",
                  lightsOnCount > 0
                    ? "bg-amber-500/15 text-amber-600 dark:text-amber-300 border-amber-500/30"
                    : "bg-slate-100 dark:bg-white/[0.06] text-slate-500 dark:text-slate-400 border-slate-200/80 dark:border-white/[0.08]",
                ].join(" ")}
              >
                <Lightbulb className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold tracking-tight text-slate-900 dark:text-slate-100">
                  Lighting Control
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {lightsOnCount} of {totalLights}{" "}
                  {totalLights === 1 ? "light" : "lights"} on
                </p>
              </div>
            </div>

            <div className="h-8 w-px bg-slate-200 dark:bg-white/[0.08] hidden sm:block" />

            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-100/90 dark:bg-white/[0.05] border border-slate-200/70 dark:border-white/[0.08]">
              <Zap className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Lighting Draw
              </span>
              <span className="text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {Math.round(totalPowerW)} W
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={lightsOnCount === 0}
            onClick={() => {
              void actions.allLightsOff();
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-rose-500 hover:bg-rose-600 text-white shadow-sm transition active:scale-[0.98] disabled:opacity-40 disabled:pointer-events-none"
          >
            <Power className="w-4 h-4" />
            All Lights Off
          </button>
        </div>
      </GlassCard>

      {/* One-Tap Scenes Strip */}
      {snapshot.scenes.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100">
            One-Tap Scenes
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {snapshot.scenes.map((scene) => {
              const isActivating = activatingSceneId === scene.id;
              return (
                <GlassCard
                  key={scene.id}
                  padding="sm"
                  highlight={isActivating ? "indigo" : "none"}
                  onClick={() => {
                    void handleActivateScene(scene.id);
                  }}
                >
                  <div className="flex items-start gap-3">
                    <div className="flex-shrink-0 w-9 h-9 rounded-xl flex items-center justify-center bg-indigo-500/12 text-indigo-600 dark:text-indigo-300 border border-indigo-500/20">
                      {getSceneIcon(scene.icon)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {scene.name}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5">
                        {scene.description}
                      </p>
                    </div>
                  </div>
                </GlassCard>
              );
            })}
          </div>
        </section>
      )}

      {/* Room-Grouped Lights Grid */}
      <section className="space-y-3">
        <h3 className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100">
          Rooms
        </h3>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {roomGroups.map(({ room, lights }) => {
            const roomOnCount = lights.filter((l) => l.is_on).length;
            const anyOn = roomOnCount > 0;
            const allOn = roomOnCount === lights.length;
            const roomPowerW = lights.reduce(
              (sum, l) => sum + (l.is_on && l.power_w !== null ? l.power_w : 0),
              0
            );

            return (
              <GlassCard
                key={room.id}
                title={room.name}
                subtitle={[
                  room.floor || null,
                  `${roomOnCount}/${lights.length} on`,
                  roomPowerW > 0 ? `${Math.round(roomPowerW)} W` : null,
                ]
                  .filter(Boolean)
                  .join(" • ")}
                icon={
                  <Lightbulb
                    className={`w-4 h-4 ${
                      anyOn
                        ? "text-amber-500 dark:text-amber-400"
                        : "text-slate-500 dark:text-slate-400"
                    }`}
                  />
                }
                highlight={anyOn ? "amber" : "none"}
                action={
                  <div className="inline-flex items-center p-0.5 rounded-full bg-slate-100 dark:bg-white/[0.06] border border-slate-200/80 dark:border-white/[0.09]">
                    <button
                      type="button"
                      onClick={() => {
                        void actions.controlRoomLights(room.id, true);
                      }}
                      className={[
                        "px-2.5 py-1 rounded-full text-xs font-semibold transition-colors",
                        allOn
                          ? "bg-amber-500 text-white shadow-sm"
                          : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white",
                      ].join(" ")}
                    >
                      On
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void actions.controlRoomLights(room.id, false);
                      }}
                      className={[
                        "px-2.5 py-1 rounded-full text-xs font-semibold transition-colors",
                        !anyOn
                          ? "bg-slate-800 dark:bg-slate-700 text-white shadow-sm"
                          : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white",
                      ].join(" ")}
                    >
                      Off
                    </button>
                  </div>
                }
              >
                <div className="space-y-3">
                  {lights.map((light) => {
                    const effectiveKelvin =
                      light.color_temp_k ??
                      Math.round((light.min_kelvin + light.max_kelvin) / 2);

                    return (
                      <div
                        key={light.id}
                        className={[
                          "p-3 rounded-2xl border transition-colors space-y-2.5",
                          light.is_on
                            ? "bg-amber-500/[0.06] dark:bg-amber-400/[0.06] border-amber-500/25 dark:border-amber-400/25"
                            : "bg-slate-100/60 dark:bg-white/[0.03] border-slate-200/70 dark:border-white/[0.06]",
                        ].join(" ")}
                      >
                        {/* Tactile Toggle Pill + Power Draw Badge */}
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              void actions.controlLight(light.id, {
                                is_on: !light.is_on,
                              });
                            }}
                            className="flex items-center gap-2.5 min-w-0 text-left group"
                          >
                            <span
                              className={[
                                "flex-shrink-0 w-8 h-8 rounded-full flex items-center justify-center border transition-all group-active:scale-95",
                                light.is_on
                                  ? "bg-amber-500 text-white border-amber-400 shadow-sm"
                                  : "bg-white dark:bg-slate-800 text-slate-400 dark:text-slate-500 border-slate-200 dark:border-white/10",
                              ].join(" ")}
                            >
                              <Lightbulb className="w-4 h-4" />
                            </span>
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                                {light.name}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {light.is_on
                                  ? light.supports_dimming
                                    ? `On • ${Math.round(light.brightness_pct)}%`
                                    : "On"
                                  : "Off"}
                              </div>
                            </div>
                          </button>

                          <div className="flex items-center gap-2 flex-shrink-0">
                            {light.power_w !== null && (
                              <span
                                className={[
                                  "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold tabular-nums border",
                                  light.is_on
                                    ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25"
                                    : "bg-slate-200/70 dark:bg-white/[0.05] text-slate-500 dark:text-slate-400 border-slate-300/60 dark:border-white/[0.08]",
                                ].join(" ")}
                              >
                                <Zap className="w-3 h-3" />
                                {light.is_on ? `${Math.round(light.power_w)}W` : "0W"}
                              </span>
                            )}

                            <button
                              type="button"
                              role="switch"
                              aria-checked={light.is_on}
                              aria-label={`Toggle ${light.name}`}
                              onClick={() => {
                                void actions.controlLight(light.id, {
                                  is_on: !light.is_on,
                                });
                              }}
                              className={[
                                "relative inline-flex h-6 w-11 items-center rounded-full transition-colors border",
                                light.is_on
                                  ? "bg-amber-500 border-amber-400"
                                  : "bg-slate-300 dark:bg-slate-700 border-slate-300 dark:border-white/10",
                              ].join(" ")}
                            >
                              <span
                                className={[
                                  "inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform",
                                  light.is_on ? "translate-x-5" : "translate-x-1",
                                ].join(" ")}
                              />
                            </button>
                          </div>
                        </div>

                        {/* Inline Brightness Slider */}
                        {light.supports_dimming && (
                          <BubbleSlider
                            value={light.is_on ? light.brightness_pct : 0}
                            min={0}
                            max={100}
                            step={1}
                            unit="%"
                            label="Brightness"
                            icon={<Sun className="w-4 h-4" />}
                            accent="amber"
                            onCommit={(val) => {
                              void actions.controlLight(light.id, {
                                is_on: val > 0,
                                brightness_pct: val,
                              });
                            }}
                          />
                        )}

                        {/* Inline Color Temperature Slider */}
                        {light.supports_color_temp && light.is_on && (
                          <ColorTempSlider
                            value={effectiveKelvin}
                            min={light.min_kelvin}
                            max={light.max_kelvin}
                            label={`${light.name} color temperature`}
                            onCommit={(kelvin) => {
                              void actions.controlLight(light.id, {
                                color_temp_k: kelvin,
                              });
                            }}
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </GlassCard>
            );
          })}
        </div>
      </section>
    </div>
  );
};
