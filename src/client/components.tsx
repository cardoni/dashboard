import { useEffect, useState, type ReactNode } from "react";
import { closeDevice, navigate, openDevice, useLocation } from "./location";
import { useHome } from "./context";
import { entityStatus, formatNumber } from "./format";
import {
  CoverFeature,
  FanFeature,
  LightFeature,
  MediaFeature,
  hasFeature,
} from "../domain/features";
import { areaName, brightnessPct, groupMembers } from "../domain/selectors";
import type { Command, EntityView } from "../domain/types";

export function Link({
  to,
  className,
  children,
  testId,
  current,
}: {
  to: string;
  className?: string;
  children: ReactNode;
  testId?: string;
  current?: boolean;
}) {
  return (
    <a
      href={to}
      className={className}
      data-testid={testId}
      aria-current={current ? "page" : undefined}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
}

export function Toggle({
  on,
  label,
  disabled,
  onClick,
  testId,
}: {
  on: boolean;
  label: string;
  disabled?: boolean;
  onClick: () => void;
  testId?: string;
}) {
  return (
    <button
      type="button"
      className={on ? "switch on" : "switch"}
      aria-pressed={on}
      aria-label={label}
      disabled={disabled}
      data-testid={testId}
      onClick={onClick}
    >
      <span />
    </button>
  );
}

export function Slider({
  label,
  min,
  max,
  step,
  value,
  suffix,
  onCommit,
  testId,
}: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  suffix?: string;
  onCommit: (value: number) => void;
  testId?: string;
}) {
  const [local, setLocal] = useState(value);
  useEffect(() => setLocal(value), [value]);
  const commit = (next: number) => {
    if (next !== value) onCommit(next);
  };
  return (
    <label className="slider">
      <span>{label}</span>
      <span className="slider-value">
        {Math.round(local)}
        {suffix ?? ""}
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={local}
        aria-label={label}
        data-testid={testId}
        onChange={(event) => setLocal(Number(event.target.value))}
        onPointerUp={(event) => commit(Number(event.currentTarget.value))}
        onKeyUp={(event) => commit(Number(event.currentTarget.value))}
        onBlur={(event) => commit(Number(event.currentTarget.value))}
      />
    </label>
  );
}

export function CodeForm({
  title,
  confirmLabel,
  onSubmit,
  onCancel,
}: {
  title: string;
  confirmLabel: string;
  onSubmit: (code: string) => void;
  onCancel: () => void;
}) {
  const [code, setCode] = useState("");
  return (
    <form
      className="code-form"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(code);
        setCode("");
      }}
    >
      <label>
        {title}
        <input
          value={code}
          onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 12))}
          inputMode="numeric"
          autoComplete="off"
          autoFocus
          data-testid="alarm-code"
        />
      </label>
      <div className="row-actions">
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn primary" data-testid="confirm-code" disabled={code.length < 4}>
          {confirmLabel}
        </button>
      </div>
    </form>
  );
}

export function DeviceControls({ entity }: { entity: EntityView }) {
  const { send, pending } = useHome();
  const features = entity.features;
  if (entity.domain === "light") {
    const brightness = brightnessPct(entity);
    return (
      <div className="stack">
        <div className="split">
          <span>{entity.state === "on" ? "On" : "Off"}</span>
          <Toggle
            on={entity.state === "on"}
            label={`${entity.name} power`}
            disabled={pending || entity.unavailable}
            onClick={() =>
              void send(
                entity.state === "on"
                  ? { type: "light.turn_off", entityId: entity.id }
                  : { type: "light.turn_on", entityId: entity.id },
              )
            }
          />
        </div>
        {hasFeature(features, LightFeature.BRIGHTNESS, false) && brightness !== null && (
          <Slider
            label="Brightness"
            min={1}
            max={100}
            step={1}
            value={brightness}
            suffix="%"
            testId={`brightness-${entity.id}`}
            onCommit={(value) => void send({ type: "light.turn_on", entityId: entity.id, brightnessPct: value })}
          />
        )}
        {hasFeature(features, LightFeature.COLOR_TEMP, false) && (
          <Slider
            label="Color temperature"
            min={numberAttr(entity, "min_color_temp_kelvin") ?? 2200}
            max={numberAttr(entity, "max_color_temp_kelvin") ?? 6500}
            step={50}
            value={numberAttr(entity, "color_temp_kelvin") ?? 3000}
            suffix="K"
            onCommit={(value) => void send({ type: "light.turn_on", entityId: entity.id, colorTempKelvin: value })}
          />
        )}
      </div>
    );
  }
  if (entity.domain === "switch") {
    return (
      <div className="split">
        <span>{entity.state === "on" ? "On" : "Off"}</span>
        <Toggle
          on={entity.state === "on"}
          label={entity.name}
          disabled={pending || entity.unavailable}
          onClick={() =>
            void send(
              entity.state === "on"
                ? { type: "switch.turn_off", entityId: entity.id }
                : { type: "switch.turn_on", entityId: entity.id },
            )
          }
        />
      </div>
    );
  }
  if (entity.domain === "fan") {
    const speed = numberAttr(entity, "percentage") ?? 0;
    return (
      <div className="stack">
        <div className="split">
          <span>{entity.state === "on" ? "On" : "Off"}</span>
          <Toggle
            on={entity.state === "on"}
            label={entity.name}
            disabled={pending}
            onClick={() =>
              void send(
                entity.state === "on"
                  ? { type: "fan.turn_off", entityId: entity.id }
                  : { type: "fan.turn_on", entityId: entity.id, percentage: speed || 40 },
              )
            }
          />
        </div>
        {hasFeature(features, FanFeature.SET_SPEED, true) && (
          <Slider
            label="Speed"
            min={0}
            max={100}
            step={1}
            value={speed}
            suffix="%"
            onCommit={(value) => void send({ type: "fan.set_percentage", entityId: entity.id, percentage: value })}
          />
        )}
      </div>
    );
  }
  if (entity.domain === "cover") {
    const position = numberAttr(entity, "current_position") ?? 0;
    return (
      <div className="stack">
        <div className="row-actions">
          {hasFeature(features, CoverFeature.OPEN, true) && (
            <button type="button" className="btn" disabled={pending} onClick={() => void send({ type: "cover.open", entityId: entity.id })}>
              Open
            </button>
          )}
          {hasFeature(features, CoverFeature.STOP, true) && (
            <button type="button" className="btn" disabled={pending} onClick={() => void send({ type: "cover.stop", entityId: entity.id })}>
              Stop
            </button>
          )}
          {hasFeature(features, CoverFeature.CLOSE, true) && (
            <button type="button" className="btn" disabled={pending} onClick={() => void send({ type: "cover.close", entityId: entity.id })}>
              Close
            </button>
          )}
        </div>
        {hasFeature(features, CoverFeature.SET_POSITION, true) && (
          <Slider
            label="Position"
            min={0}
            max={100}
            step={1}
            value={position}
            suffix="%"
            onCommit={(value) => void send({ type: "cover.set_position", entityId: entity.id, position: value })}
          />
        )}
      </div>
    );
  }
  if (entity.domain === "media_player") return <MediaControls entity={entity} />;
  if (entity.domain === "climate") return <ClimateControls entity={entity} />;
  if (entity.domain === "lock") return <LockControls entity={entity} />;
  if (entity.domain === "scene") {
    return (
      <button type="button" className="btn primary" disabled={pending} onClick={() => void send({ type: "scene.activate", entityId: entity.id })}>
        Activate
      </button>
    );
  }
  if (entity.domain === "button") {
    return (
      <button type="button" className="btn primary" disabled={pending} onClick={() => void send({ type: "button.press", entityId: entity.id })}>
        Press
      </button>
    );
  }
  if (entity.domain === "alarm_control_panel") {
    return <p className="muted">Arm and disarm from the security page.</p>;
  }
  return <p className="muted">{entityStatus(entity)}</p>;
}

function MediaControls({ entity }: { entity: EntityView }) {
  const { send, pending, snapshot } = useHome();
  const features = entity.features;
  const volume = Math.round((numberAttr(entity, "volume_level") ?? 0) * 100);
  const others = (snapshot?.entities ?? []).filter(
    (item) => item.domain === "media_player" && item.id !== entity.id && hasFeature(item.features, MediaFeature.GROUPING, false),
  );
  const members = groupMembers(entity);
  const [picked, setPicked] = useState<string[]>(members);
  useEffect(() => setPicked(members), [entity.id, members.join("|")]);
  const command = (next: Command) => void send(next);
  return (
    <div className="stack">
      <div className="row-actions">
        {hasFeature(features, MediaFeature.PREVIOUS_TRACK, true) && (
          <button type="button" className="btn" disabled={pending} onClick={() => command({ type: "media.previous", entityId: entity.id })}>
            Previous
          </button>
        )}
        {entity.state === "playing" && hasFeature(features, MediaFeature.PAUSE, true) ? (
          <button type="button" className="btn primary" disabled={pending} onClick={() => command({ type: "media.pause", entityId: entity.id })}>
            Pause
          </button>
        ) : (
          hasFeature(features, MediaFeature.PLAY, true) && (
            <button type="button" className="btn primary" disabled={pending} onClick={() => command({ type: "media.play", entityId: entity.id })}>
              Play
            </button>
          )
        )}
        {hasFeature(features, MediaFeature.NEXT_TRACK, true) && (
          <button type="button" className="btn" data-testid={`next-${entity.id}`} disabled={pending} onClick={() => command({ type: "media.next", entityId: entity.id })}>
            Next
          </button>
        )}
      </div>
      {hasFeature(features, MediaFeature.VOLUME_SET, true) && (
        <Slider
          label="Volume"
          min={0}
          max={100}
          step={1}
          value={volume}
          suffix="%"
          testId={`volume-${entity.id}`}
          onCommit={(value) => command({ type: "media.volume", entityId: entity.id, volume: value / 100 })}
        />
      )}
      {hasFeature(features, MediaFeature.GROUPING, false) && others.length > 0 && (
        <fieldset className="group-box">
          <legend>Play together</legend>
          {others.map((speaker) => (
            <label key={speaker.id} className="check">
              <input
                type="checkbox"
                data-testid={`group-member-${speaker.id}`}
                checked={picked.includes(speaker.id)}
                onChange={() =>
                  setPicked((current) =>
                    current.includes(speaker.id) ? current.filter((id) => id !== speaker.id) : [...current, speaker.id],
                  )
                }
              />
              {speaker.name}
            </label>
          ))}
          <div className="row-actions">
            <button
              type="button"
              className="btn primary"
              data-testid={`join-${entity.id}`}
              disabled={pending || picked.length === 0}
              onClick={() => command({ type: "media.join", entityId: entity.id, members: picked })}
            >
              Join
            </button>
            {members.length > 0 && (
              <button type="button" className="btn" disabled={pending} onClick={() => command({ type: "media.unjoin", entityId: entity.id })}>
                Separate
              </button>
            )}
          </div>
        </fieldset>
      )}
    </div>
  );
}

export function ClimateControls({ entity }: { entity: EntityView }) {
  const { send, pending } = useHome();
  const target = numberAttr(entity, "temperature");
  const min = numberAttr(entity, "min_temp") ?? 50;
  const max = numberAttr(entity, "max_temp") ?? 90;
  const modes = stringList(entity, "hvac_modes");
  const presets = stringList(entity, "preset_modes");
  const current = numberAttr(entity, "current_temperature");
  const unit = typeof entity.attributes.temperature_unit === "string" ? entity.attributes.temperature_unit : "°";
  return (
    <div className="stack">
      {current !== null && (
        <p className="figure" data-testid="thermostat-current">
          {formatNumber(current)}
          <span>°</span>
        </p>
      )}
      {target !== null && (
        <div className="setpoint">
          <button
            type="button"
            className="btn"
            data-testid="setpoint-down"
            disabled={pending || target <= min}
            onClick={() => void send({ type: "climate.set_temperature", entityId: entity.id, temperature: roundSetpoint(target - 1, min, max) })}
          >
            −
          </button>
          <p>
            Set {formatNumber(target)}
            {unit}
          </p>
          <button
            type="button"
            className="btn"
            data-testid="setpoint-up"
            disabled={pending || target >= max}
            onClick={() => void send({ type: "climate.set_temperature", entityId: entity.id, temperature: roundSetpoint(target + 1, min, max) })}
          >
            +
          </button>
        </div>
      )}
      {target !== null && (
        <Slider
          label="Setpoint"
          min={min}
          max={max}
          step={1}
          value={target}
          suffix="°"
          onCommit={(value) => void send({ type: "climate.set_temperature", entityId: entity.id, temperature: value })}
        />
      )}
      {modes.length > 0 && (
        <div className="row-actions" role="group" aria-label="Mode">
          {modes.map((mode) => (
            <button
              key={mode}
              type="button"
              className={entity.state === mode ? "btn primary" : "btn"}
              disabled={pending}
              onClick={() => void send({ type: "climate.set_hvac_mode", entityId: entity.id, hvacMode: mode })}
            >
              {mode}
            </button>
          ))}
        </div>
      )}
      {presets.length > 0 && (
        <div className="row-actions" role="group" aria-label="Preset">
          {presets.map((preset) => (
            <button
              key={preset}
              type="button"
              className={entity.attributes.preset_mode === preset ? "btn primary" : "btn"}
              disabled={pending}
              onClick={() => void send({ type: "climate.set_preset_mode", entityId: entity.id, presetMode: preset })}
            >
              {preset}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function LockControls({ entity }: { entity: EntityView }) {
  const { send, pending } = useHome();
  const [asking, setAsking] = useState(false);
  const needsCode = typeof entity.attributes.code_format === "string";
  return (
    <div className="stack">
      <p>{entity.state === "locked" ? "Locked" : "Unlocked"}</p>
      <div className="row-actions">
        <button type="button" className="btn" disabled={pending || entity.state === "locked"} onClick={() => void send({ type: "lock.lock", entityId: entity.id })}>
          Lock
        </button>
        <button type="button" className="btn" disabled={pending || entity.state === "unlocked"} onClick={() => (needsCode ? setAsking(true) : void send({ type: "lock.unlock", entityId: entity.id }))}>
          Unlock
        </button>
      </div>
      {asking && (
        <CodeForm
          title="Lock code"
          confirmLabel="Unlock"
          onCancel={() => setAsking(false)}
          onSubmit={(code) => {
            setAsking(false);
            void send({ type: "lock.unlock", entityId: entity.id, code });
          }}
        />
      )}
    </div>
  );
}

export function DeviceSheet() {
  const location = useLocation();
  const { snapshot } = useHome();
  const entity = snapshot?.entities.find((item) => item.id === location.device) ?? null;
  useEffect(() => {
    if (!location.device) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeDevice();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [location.device]);
  if (!location.device || location.path === "/kiosk") return null;
  return (
    <div className="sheet-root">
      <button type="button" className="sheet-backdrop" aria-label="Close device" onClick={closeDevice} />
      <aside className="sheet" role="dialog" aria-modal="true" aria-label={entity?.name ?? "Device"}>
        <div className="split">
          <div>
            <p className="eyebrow">{entity ? areaName(snapshot?.areas ?? [], entity.areaId) : "Device"}</p>
            <h2>{entity?.name ?? "Not reporting"}</h2>
          </div>
          <button type="button" className="btn" onClick={closeDevice} autoFocus>
            Close
          </button>
        </div>
        {entity ? <DeviceControls entity={entity} /> : <p className="muted">That device is not reporting.</p>}
      </aside>
    </div>
  );
}

export function EntityRow({ entity }: { entity: EntityView }) {
  return (
    <button type="button" className="entity-row" onClick={() => openDevice(entity.id)} data-testid={`device-${entity.id}`}>
      <span>{entity.name}</span>
      <span className={entity.unavailable ? "unavailable" : "muted"}>{entityStatus(entity)}</span>
    </button>
  );
}

export function NowPlaying({ rich }: { rich?: boolean }) {
  const { snapshot } = useHome();
  if (!snapshot) return null;
  const leader = pickPlaying(snapshot.entities);
  if (!leader) return null;
  const title = String(leader.attributes.media_title ?? "Playing");
  const artist = typeof leader.attributes.media_artist === "string" ? leader.attributes.media_artist : "";
  const room = areaName(snapshot.areas, leader.areaId);
  const picture = typeof leader.attributes.entity_picture === "string" ? leader.attributes.entity_picture : "";
  return (
    <article className={rich ? "now-playing rich" : "now-playing"}>
      {picture ? <img src={`${picture}?title=${encodeURIComponent(title)}`} alt="" /> : <div className="art-fallback" aria-hidden="true" />}
      <div>
        <p className="eyebrow">Now playing · {room}</p>
        <h2 data-testid="now-playing-title">{title}</h2>
        {artist && <p className="muted">{artist}</p>}
      </div>
      {rich && <MediaTransport entity={leader} />}
    </article>
  );
}

function MediaTransport({ entity }: { entity: EntityView }) {
  const { send, pending } = useHome();
  return (
    <div className="row-actions">
      <button type="button" className="btn" disabled={pending} onClick={() => void send({ type: "media.previous", entityId: entity.id })}>
        Previous
      </button>
      <button type="button" className="btn primary" disabled={pending} onClick={() => void send({ type: "media.pause", entityId: entity.id })}>
        Pause
      </button>
      <button type="button" className="btn" data-testid="media-next" disabled={pending} onClick={() => void send({ type: "media.next", entityId: entity.id })}>
        Next
      </button>
    </div>
  );
}

function pickPlaying(entities: EntityView[]): EntityView | null {
  const playing = entities.filter((entity) => entity.domain === "media_player" && entity.state === "playing");
  const members = new Set(playing.flatMap((entity) => groupMembers(entity)));
  return playing.find((entity) => !members.has(entity.id)) ?? playing[0] ?? null;
}

function numberAttr(entity: EntityView, key: string): number | null {
  const value = entity.attributes[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function stringList(entity: EntityView, key: string): string[] {
  const value = entity.attributes[key];
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function roundSetpoint(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}
