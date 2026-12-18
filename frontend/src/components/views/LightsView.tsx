import { useState } from "react";
import {
  Bed,
  Check,
  ChevronLeft,
  ChevronRight,
  Coffee,
  Film,
  Flame,
  Home,
  Lamp,
  Lightbulb,
  Moon,
  Palette,
  Power,
  Sparkles,
  Sun,
  Sunrise,
  Sunset,
  Utensils,
} from "lucide-react";
import type { LightEntity } from "../../types/dashboard";
import { BubbleSlider } from "../ui/BubbleSlider";
import { GlassCard } from "../ui/GlassCard";
import { CommandButton, roomName, Summary, totalPower, useCommand, type ViewProps } from "./controls";

export interface LightsViewProps extends ViewProps {
  initialRoomId?: string;
}

const pageSize = 4;
type Rgb = [number, number, number];
const colors: [string, Rgb][] = [
  ["Coral", [255, 86, 67]],
  ["Amber", [255, 175, 45]],
  ["Mint", [51, 232, 159]],
  ["Ocean", [56, 163, 255]],
  ["Violet", [192, 108, 255]],
];

function rgbToHex(color: Rgb) {
  return "#" + color.map((channel) => channel.toString(16).padStart(2, "0")).join("");
}

function LightColors({
  light,
  disabled,
  submit,
}: {
  light: LightEntity;
  disabled: boolean;
  submit: (color: Rgb) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const selected = light.rgb_color && rgbToHex(light.rgb_color);
  // A native color picker can emit dozens of changes while dragging. Apply only on confirmation.
  function apply(color: Rgb) {
    setDraft(null);
    submit(color);
  }
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="sr-only">{light.name} color</legend>
      <div className="grid grid-cols-6 gap-1">
        {colors.map(([name, channels]) => {
          const checked = selected === rgbToHex(channels);
          return (
            <button
              key={name}
              type="button"
              className="detail-swatch"
              aria-label={`${light.name} · ${name}`}
              title={name}
              aria-pressed={checked}
              onClick={() => apply(channels)}
            >
              <span style={{ backgroundColor: rgbToHex(channels) }}>
                {checked && <Check size={16} aria-hidden />}
              </span>
            </button>
          );
        })}
        <label className="detail-swatch relative">
          <span style={{ backgroundColor: draft ?? selected ?? undefined }}>
            <Palette size={17} aria-hidden />
          </span>
          <input
            type="color"
            value={draft ?? selected ?? "#ffaf2d"}
            aria-label={`${light.name} custom color`}
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            onChange={(event) => setDraft(event.target.value)}
          />
        </label>
      </div>
      {draft && (
        <div className="flex gap-2 justify-end flex-wrap">
          <button type="button" className="detail-button" onClick={() => setDraft(null)}>
            Cancel
          </button>
          <button
            type="button"
            className="detail-button primary"
            onClick={() => {
              const rgb = parseInt(draft.slice(1), 16);
              apply([rgb >> 16, (rgb >> 8) & 255, rgb & 255]);
            }}
          >
            Apply color
          </button>
        </div>
      )}
    </fieldset>
  );
}

function sceneIcon(icon: string) {
  const icons = [
    [/movie|film|cinema|tv/i, Film],
    [/moon|night|sleep/i, Moon],
    [/bed/i, Bed],
    [/sunrise|morning/i, Sunrise],
    [/sunset|evening|relax/i, Sunset],
    [/sun|bright|day/i, Sun],
    [/coffee|work|focus/i, Coffee],
    [/dinner|utensil|kitchen/i, Utensils],
    [/flame|cozy|warm/i, Flame],
    [/lamp|light/i, Lamp],
    [/home/i, Home],
  ] as const;
  return icons.find(([pattern]) => pattern.test(icon))?.[1] ?? Sparkles;
}

function WhiteBalance({
  light,
  disabled,
  submit,
}: {
  light: LightEntity;
  disabled: boolean;
  submit: (value: number) => void;
}) {
  const { min_kelvin: min, max_kelvin: max, color_temp_k: value } = light;
  const [draft, setDraft] = useState<number | null>(null);
  const current = draft ?? value;
  const commit = () => {
    if (draft != null && draft !== value && !disabled) submit(draft);
    setDraft(null);
  };
  return (
    <label className="block">
      <span className="detail-row detail-note">
        <span>White balance</span>
        <span>{current != null ? `${current} K` : "Set temperature"}</span>
      </span>
      <input
        type="range"
        className="detail-white-balance"
        disabled={disabled}
        aria-label={`${light.name} color temperature`}
        min={min}
        max={max}
        step={1}
        value={current ?? Math.round((max + min) / 2)}
        aria-valuetext={current != null ? `${current} kelvin` : "No reading"}
        onChange={(event) => setDraft(Number(event.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={() => setDraft(null)}
        onPointerCancel={() => setDraft(null)}
      />
    </label>
  );
}

function Fixture({ light, actions }: Pick<ViewProps, "actions"> & { light: LightEntity }) {
  const { busy, run } = useCommand();
  const { id, name, is_on, power_w } = light;
  if (light.online === false) {
    return (
      <li className="detail-row">
        {name}
        <span className="detail-note">Unavailable</span>
      </li>
    );
  }
  return (
    <li className="space-y-3" aria-label={name}>
      <button
        type="button"
        disabled={busy}
        role="switch"
        aria-checked={is_on}
        aria-label={name}
        className="flex items-center gap-3 w-full text-left min-h-11"
        onClick={() => void run(() => actions.controlLight(id, { is_on: !is_on }))}
      >
        <Lightbulb
          size={20}
          className={`shrink-0 ${is_on ? "detail-warm" : "detail-note"}`}
          aria-hidden
          fill={is_on && light.rgb_color ? rgbToHex(light.rgb_color) : "none"}
        />
        <span className="flex-1 text-sm font-medium">
          {name}
          {power_w != null && <span className="detail-note block">{power_w} W</span>}
        </span>
        <span className="detail-toggle" aria-hidden />
      </button>
      {light.supports_dimming && (
        <BubbleSlider
          value={is_on ? light.brightness_pct : 0}
          disabled={busy}
          label="Brightness"
          icon={<Sun size={16} />}
          unit="%"
          accent="amber"
          onCommit={(value) =>
            void run(() =>
              actions.controlLight(
                id,
                value > 0 ? { is_on: true, brightness_pct: value } : { is_on: false },
              ),
            )
          }
        />
      )}
      {is_on && light.supports_color_temp && light.max_kelvin > light.min_kelvin && (
        <WhiteBalance
          light={light}
          disabled={busy}
          submit={(value) => void run(() => actions.controlLight(id, { color_temp_k: value }))}
        />
      )}
      {is_on && light.supports_color && (
        <LightColors
          light={light}
          disabled={busy}
          submit={(rgb_color) => void run(() => actions.controlLight(id, { is_on: true, rgb_color }))}
        />
      )}
    </li>
  );
}

function RoomLights({
  snapshot,
  actions,
  lights,
  id,
  partial,
}: ViewProps & {
  lights: LightEntity[];
  id: string;
  partial: boolean;
}) {
  const { busy, run } = useCommand();
  const online = lights.filter((light) => light.online !== false);
  const on = online.filter((light) => light.is_on).length;
  const name = roomName(snapshot, id);
  const floor = snapshot.rooms.find((room) => room.id === id)?.floor;
  return (
    <GlassCard>
      <div className="detail-row">
        <div>
          <h3>{name}</h3>
          <p className="detail-note">
            {[
              floor,
              partial
                ? `${lights.length} matching`
                : online.length
                  ? `${on}/${online.length} on`
                  : "Unavailable",
              totalPower(online),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        {online.length > 0 && !partial && (
          <div role="group" className="flex gap-1" aria-label={`${name} lights`}>
            {[true, false].map((value) => {
              const selected = value ? on === online.length : !on;
              return (
                <button
                  key={String(value)}
                  type="button"
                  className="detail-choice"
                  aria-label={`Turn ${name} lights ${value ? "on" : "off"}`}
                  aria-pressed={selected}
                  disabled={busy || selected}
                  onClick={() => void run(() => actions.controlRoomLights(id, value))}
                >
                  {value ? "On" : "Off"}
                </button>
              );
            })}
          </div>
        )}
      </div>
      <ul className="detail-list mt-4">
        {lights.map((light) => (
          <Fixture key={light.id} light={light} actions={actions} />
        ))}
      </ul>
    </GlassCard>
  );
}

export function LightsView({ snapshot, actions, initialRoomId }: LightsViewProps) {
  const [query, setQuery] = useState("");
  const [room, setRoom] = useState(initialRoomId ?? "");
  const [page, setPage] = useState(0);
  const search = query.trim().toLowerCase();
  const zones = snapshot.light_zones ?? [];
  const zone = zones.find((item) => item.id === room);
  const matching = ({ room_id, name, id }: { room_id: string | null; name: string; id: string }) =>
    (!room || (zone ? zone.light_ids.includes(id) : room === room_id)) &&
    (!search ||
      name.toLowerCase().includes(search) ||
      (room_id && roomName(snapshot, room_id).toLowerCase().includes(search)));
  const rooms = new Set(snapshot.lights.map((light) => light.room_id));
  snapshot.scenes.forEach((scene) => {
    if (scene.room_id) rooms.add(scene.room_id);
  });
  const filtered = Boolean(search || room);
  const lights = snapshot.lights.filter(matching);
  const scenes = snapshot.scenes.filter(matching);
  const pages = Math.ceil(scenes.length / pageSize);
  const current = Math.max(0, Math.min(page, pages - 1));
  const online = lights.filter((light) => light.online !== false);
  const offline = lights.length - online.length;
  const count = online.filter((light) => light.is_on).length;
  const groups = new Map<string, LightEntity[]>();
  for (const light of lights) {
    if (!groups.has(light.room_id)) groups.set(light.room_id, []);
    groups.get(light.room_id)?.push(light);
  }
  return (
    <div className="detail">
      <Summary
        icon={Lightbulb}
        title={
          online.length
            ? `${count} of ${online.length} ${online.length === 1 ? "light" : "lights"} on`
            : "Lighting"
        }
        action={
          online.length > 0 &&
          !filtered && (
            <CommandButton disabled={!count} onRun={() => actions.allLightsOff()}>
              <Power size={16} aria-hidden /> All lights off
            </CommandButton>
          )
        }
      >
        {[zone?.name, offline > 0 && `${offline} unavailable`, totalPower(online)]
          .filter(Boolean)
          .join(" · ")}
      </Summary>
      {rooms.size > 0 && (
        <div className="flex flex-wrap gap-2">
          <input
            type="search"
            className="detail-field flex-1 min-w-48"
            aria-label="Search lights and scenes"
            placeholder="Find a light, room or scene"
            value={query}
            onChange={(event) => {
              setPage(0);
              setQuery(event.target.value);
            }}
          />
          <select
            aria-label="Filter by room"
            value={room}
            className="detail-field flex-1 min-w-40"
            onChange={(event) => {
              setPage(0);
              setRoom(event.target.value);
            }}
          >
            <option value="">All rooms</option>
            {zones.length > 0 && (
              <optgroup label="Hue zones">
                {zones.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name} · {item.light_ids.length} lights
                  </option>
                ))}
              </optgroup>
            )}
            {Array.from(rooms)
              .sort((a, b) => roomName(snapshot, a).localeCompare(roomName(snapshot, b)))
              .map((id) => (
                <option key={id} value={id}>
                  {roomName(snapshot, id)}
                </option>
              ))}
          </select>
          {filtered && (
            <button
              type="button"
              className="detail-button"
              onClick={() => {
                setQuery("");
                setRoom("");
                setPage(0);
              }}
            >
              Clear filters
            </button>
          )}
        </div>
      )}
      {zone && !search && online.length > 0 && (
        <div role="group" aria-label={zone.name + " zone"} className="flex flex-wrap items-center gap-2">
          <h2 className="mr-auto">{zone.name}</h2>
          {[true, false].map((isOn) => (
            <CommandButton
              key={String(isOn)}
              disabled={isOn ? count === online.length : count === 0}
              onRun={() => actions.controlRoomLights(zone.id, isOn)}
            >
              {isOn ? "Zone on" : "Zone off"}
            </CommandButton>
          ))}
        </div>
      )}
      {scenes.length > 0 && (
        <section className="space-y-3">
          <div className="detail-row">
            <h2>Scenes · {scenes.length}</h2>
            {pages > 1 && (
              <div className="flex gap-3 items-center">
                <button
                  type="button"
                  aria-label="Previous scenes"
                  className="detail-button"
                  disabled={current === 0}
                  onClick={() => setPage(current - 1)}
                >
                  <ChevronLeft size={17} aria-hidden />
                </button>
                <span className="detail-note" aria-live="polite">
                  {current + 1} / {pages}
                </span>
                <button
                  type="button"
                  aria-label="Next scenes"
                  className="detail-button"
                  disabled={current + 1 === pages}
                  onClick={() => setPage(current + 1)}
                >
                  <ChevronRight size={17} aria-hidden />
                </button>
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
            {scenes.slice(current * pageSize, (current + 1) * pageSize).map((scene) => {
              const Icon = sceneIcon(scene.icon);
              const live = snapshot.mode !== "demo";
              const target = scene.room_id ? roomName(snapshot, scene.room_id) : "";
              return (
                <CommandButton
                  key={scene.id}
                  className="detail-scene"
                  disabled={scene.online === false}
                  guard={
                    live
                      ? {
                          title: `Activate ${scene.name}${target ? " in " + target : ""}?`,
                          description:
                            "This scene may change several devices. Enter your security PIN to continue.",
                          confirmLabel: "Activate scene",
                        }
                      : undefined
                  }
                  onRun={(pin, confirmed) =>
                    live ? actions.activateScene(scene.id, pin, confirmed) : actions.activateScene(scene.id)
                  }
                >
                  <span className="flex items-center gap-2">
                    <Icon size={19} className="detail-warm shrink-0" aria-hidden />
                    {scene.name}
                  </span>
                  <span className="detail-note font-normal">
                    {scene.online === false ? "Unavailable" : scene.description || target}
                  </span>
                </CommandButton>
              );
            })}
          </div>
        </section>
      )}
      {!snapshot.lights.length && !filtered && (
        <p className="detail-note">Add Philips Hue in Home Assistant and map your lights to rooms.</p>
      )}
      {!groups.size && !scenes.length && filtered && (
        <p className="detail-note" role="status">
          No lights or scenes match these filters.
        </p>
      )}
      <section className="detail-grid" aria-label="Rooms">
        {Array.from(groups, ([id, lights]) => (
          <RoomLights
            key={id}
            id={id}
            lights={lights}
            snapshot={snapshot}
            actions={actions}
            partial={
              Boolean(zone || search) &&
              snapshot.lights.filter((light) => light.room_id === id).length !== lights.length
            }
          />
        ))}
      </section>
    </div>
  );
}
