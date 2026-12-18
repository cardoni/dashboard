import { Cloud, Minus, Plus, Snowflake, Sun, Thermometer } from "lucide-react";
import type { ThermostatCommandPayload } from "../../api/client";
import type { HistoryPoint, HvacMode, Thermostat } from "../../types/dashboard";
import { BubbleSlider } from "../ui/BubbleSlider";
import { GlassCard } from "../ui/GlassCard";
import { Sparkline } from "../ui/Sparkline";
import { humanize, roomName, Summary, useCommand, type ViewProps } from "./controls";

export type ClimateViewProps = ViewProps;

const modes: HvacMode[] = ["off", "heat", "cool", "heat_cool", "auto", "fan_only"];
const presets: NonNullable<Thermostat["preset_mode"]>[] = ["home", "away", "sleep", "eco"];
const fans: NonNullable<Thermostat["fan_mode"]>[] = ["auto", "on", "circulate"];

function Choices<T extends string>({
  label,
  selected,
  options,
  disabled,
  submit,
}: {
  label: string;
  selected: T | null;
  options: T[];
  disabled: boolean;
  submit: (value: T) => void;
}) {
  if (!options.length) return null;
  return (
    <fieldset className="min-w-0" disabled={disabled}>
      <legend className="detail-note mb-2">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map((value) => (
          <button
            type="button"
            className="detail-choice"
            key={value}
            aria-pressed={value === selected}
            onClick={() => {
              if (value !== selected) submit(value);
            }}
          >
            {value === "heat_cool" ? "Heat / cool" : humanize(value)}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function TemperatureControl({
  label,
  value,
  min,
  max,
  disabled,
  submit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  disabled: boolean;
  submit: (value: number) => void;
}) {
  if (min >= max)
    return (
      <p className="detail-note">
        {label} · {value}°F
      </p>
    );
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        className="detail-button"
        disabled={disabled || value <= min}
        aria-label={`Decrease ${label}`}
        onClick={() => submit(Math.max(min, value - 1))}
      >
        <Minus size={17} aria-hidden />
      </button>
      <BubbleSlider
        value={value}
        min={min}
        max={max}
        label={label}
        disabled={disabled}
        unit="°F"
        step={0.5}
        onCommit={submit}
        accent="amber"
      />
      <button
        type="button"
        className="detail-button"
        disabled={disabled || value >= max}
        aria-label={`Increase ${label}`}
        onClick={() => submit(Math.min(max, value + 1))}
      >
        <Plus size={17} aria-hidden />
      </button>
    </div>
  );
}

function Trend({ points }: { points: HistoryPoint[] }) {
  return points.length > 0 ? (
    <div className="space-y-2">
      <p className="detail-note">Temperature · Last 24 hours</p>
      <Sparkline points={points} color="amber" height={56} unit="°F" showMinMax />
    </div>
  ) : null;
}

function Zone({ snapshot, actions, thermostat: zone }: ViewProps & { thermostat: Thermostat }) {
  const { busy, run } = useCommand();
  const change = (command: ThermostatCommandPayload) => {
    void run(() => actions.controlThermostat(zone.id, command));
  };
  const { target_temp_low_f: low, target_temp_high_f: high, target_temp_f: target } = zone;
  const demo = snapshot.mode === "demo";
  const disabled = busy || zone.hvac_mode === "off";
  const action = zone.hvac_action ? humanize(zone.hvac_action) : humanize(zone.hvac_mode);
  return (
    <GlassCard>
      <section className="space-y-5" aria-label={zone.name}>
        <div className="detail-row">
          <div>
            <h3>{zone.name}</h3>
            <p className="detail-note">
              {roomName(snapshot, zone.room_id)} · {action}
            </p>
          </div>
          <div className="text-right">
            <p className="text-3xl tracking-tight font-medium">{zone.current_temp_f}°F</p>
            {zone.humidity_pct != null && <p className="detail-note">{zone.humidity_pct}% humidity</p>}
          </div>
        </div>
        {target != null ? (
          <TemperatureControl
            label="Target"
            value={target}
            min={zone.min_temp_f}
            max={zone.max_temp_f}
            disabled={disabled}
            submit={(value) => change({ target_temp_f: value })}
          />
        ) : (
          low != null &&
          high != null && (
            <div className="space-y-2">
              <TemperatureControl
                label="Heat to"
                value={low}
                min={zone.min_temp_f}
                max={high - 0.5}
                disabled={disabled}
                submit={(value) => change({ target_temp_low_f: value, target_temp_high_f: high })}
              />
              <TemperatureControl
                label="Cool to"
                value={high}
                min={low + 0.5}
                max={zone.max_temp_f}
                disabled={disabled}
                submit={(value) => change({ target_temp_low_f: low, target_temp_high_f: value })}
              />
            </div>
          )
        )}
        <Choices
          label="Mode"
          selected={zone.hvac_mode}
          options={zone.hvac_modes ?? (demo ? modes : [])}
          disabled={busy}
          submit={(value) => change({ hvac_mode: value })}
        />
        <Choices
          label="Preset"
          selected={zone.preset_mode}
          options={zone.preset_modes ?? (demo ? presets : [])}
          disabled={busy}
          submit={(value) => change({ preset_mode: value })}
        />
        <Choices
          label="Fan"
          selected={zone.fan_mode}
          options={zone.fan_modes ?? (demo ? fans : [])}
          disabled={busy}
          submit={(value) => change({ fan_mode: value })}
        />
        <Trend points={zone.history_24h} />
      </section>
    </GlassCard>
  );
}

export function ClimateView({ snapshot, actions }: ViewProps) {
  const { thermostats, room_sensors, outdoor_temp_f, outdoor_condition } = snapshot.climate;
  const temperatures = room_sensors.length
    ? room_sensors.map((s) => s.temperature_f)
    : thermostats.map((t) => t.current_temp_f);
  const indoor = temperatures.length ? temperatures.reduce((a, b) => a + b, 0) / temperatures.length : null;
  const target = thermostats[0]?.target_temp_f;
  const weather = [
    outdoor_temp_f != null && `${outdoor_temp_f}°F outside`,
    outdoor_condition && humanize(outdoor_condition),
  ]
    .filter(Boolean)
    .join(" · ");
  const Icon = /sun|clear/i.test(weather)
    ? Sun
    : /snow/i.test(weather)
      ? Snowflake
      : weather
        ? Cloud
        : Thermometer;
  return (
    <div className="detail">
      <Summary icon={Icon} title={indoor != null ? `${indoor.toFixed(1)}°F indoors` : "Climate"}>
        {weather}
      </Summary>
      <div className="detail-grid">
        {thermostats.map((zone) => (
          <Zone key={zone.id} thermostat={zone} snapshot={snapshot} actions={actions} />
        ))}
      </div>
      {indoor == null && (
        <p className="detail-note">
          No indoor readings. Check the thermostat and temperature sensors in Home Assistant.
        </p>
      )}
      {room_sensors.length > 0 && (
        <section className="space-y-3">
          <div className="detail-row">
            <h2>Rooms</h2>
            {target != null && (
              <span className="detail-note">
                Compared with {thermostats[0].name} · {target}°F
              </span>
            )}
          </div>
          <div className="detail-small-grid">
            {room_sensors.map((sensor) => {
              const delta = target != null ? sensor.temperature_f - target : null;
              return (
                <GlassCard key={sensor.id}>
                  <div className="space-y-3">
                    <h3>{sensor.room_name}</h3>
                    <div className="detail-row">
                      <div>
                        <span className="text-xl">{sensor.temperature_f}°F</span>
                        {sensor.humidity_pct != null && (
                          <p className="detail-note">{sensor.humidity_pct}% humidity</p>
                        )}
                      </div>
                      {delta != null && (
                        <span className="detail-note">
                          {Math.abs(delta) < 0.3
                            ? "On target"
                            : `${delta > 0 ? "+" : ""}${delta.toFixed(1)}°F`}
                        </span>
                      )}
                    </div>
                    <Trend points={sensor.history_24h} />
                  </div>
                </GlassCard>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
