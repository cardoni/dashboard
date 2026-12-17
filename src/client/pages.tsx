import { useEffect, useState } from "react";
import { ClimateControls, DeviceControls, EntityRow, Link, NowPlaying, Toggle } from "./components";
import { useHome } from "./context";
import { alarmLabel, clockParts, entityStatus, formatRemaining, sensorSummary } from "./format";
import { openDevice, useLocation } from "./location";
import { LightFeature, hasFeature } from "../domain/features";
import {
  alarmPanel,
  areaName,
  brightnessPct,
  floorsWithAreas,
  humiditySensors,
  internet,
  laundry,
  lights,
  lightsOn,
  locks,
  networkDevices,
  roomTemperature,
  nowPlaying as currentTrack,
  scenes,
  securitySensors,
  speakers,
  temperatureSensors,
  thermostats,
} from "../domain/selectors";
import type { Area, EntityView, Floor } from "../domain/types";

export function OverviewPage() {
  const { snapshot } = useHome();
  if (!snapshot) return null;
  const config = snapshot.config;
  const alarm = alarmPanel(snapshot.entities);
  const sensors = securitySensors(snapshot.entities, config);
  const thermostat = thermostats(snapshot.entities)[0];
  const net = internet(snapshot.entities, config);
  const machines = laundry(snapshot.entities, config).filter((machine) => machine.phase !== "idle");
  const unavailable = snapshot.entities.filter((entity) => entity.unavailable);
  const on = lightsOn(snapshot.entities);
  return (
    <div className="stack page">
      <section className="hero">
        <article className={`card hero-alarm ${alarm?.state ?? "missing"}`}>
          <p className="eyebrow">Security</p>
          <h2 data-testid="alarm-state">{alarm ? alarmLabel(alarm.state) : "No alarm"}</h2>
          <p>{alarm ? sensorSummary(sensors) : "No alarm panel is reporting."}</p>
          <Link to="/security">Security</Link>
        </article>
        <article className="card">
          <p className="eyebrow">Thermostat</p>
          {thermostat ? (
            <>
              <p className="figure">
                {typeof thermostat.attributes.current_temperature === "number"
                  ? thermostat.attributes.current_temperature
                  : "–"}
                <span>°</span>
              </p>
              <p className="muted">
                Set to {String(thermostat.attributes.temperature ?? "–")}° · {thermostat.state}
              </p>
            </>
          ) : (
            <p>No thermostat is reporting.</p>
          )}
          <Link to="/climate">Climate</Link>
        </article>
        <article className="card">
          <p className="eyebrow">Internet</p>
          <h2 data-testid="internet-status">{net.up === null ? "Unknown" : net.up ? "Up" : "Down"}</h2>
          <p className="muted">{net.latency ?? "No latency sensor"}</p>
          <Link to="/network">Network</Link>
        </article>
      </section>
      <div className="chips">
        <Link to="/lights" className="chip">
          {on.length} {on.length === 1 ? "light" : "lights"} on
        </Link>
        {machines.map((machine) => (
          <Link key={machine.role} to="/laundry" className="chip">
            {machine.name} {machine.phase}
            {machine.remainingSeconds !== null && machine.phase === "running" ? ` · ${formatRemaining(machine.remainingSeconds)}` : ""}
          </Link>
        ))}
        {unavailable.length > 0 && <span className="chip warn">{unavailable.length} unavailable</span>}
      </div>
      <NowPlaying rich />
      <section className="room-grid">
        {orderedAreas(snapshot.areas, snapshot.floors).map((area) => {
          const temp = roomTemperature(area, snapshot.entities);
          const areaLights = lights(snapshot.entities).filter((entity) => entity.areaId === area.id && entity.state === "on");
          return (
            <Link key={area.id} to={`/rooms#${area.id}`} className="card room-card">
              <p className="eyebrow">{area.name}</p>
              <p className="room-temp">{temp ? `${temp.state}°` : "–"}</p>
              <p className="muted">{areaLights.length === 0 ? "Lights off" : `${areaLights.length} on`}</p>
            </Link>
          );
        })}
      </section>
      {unavailable.length > 0 && (
        <section className="card">
          <h2>Needs attention</h2>
          {unavailable.map((entity) => (
            <EntityRow key={entity.id} entity={entity} />
          ))}
        </section>
      )}
    </div>
  );
}

export function RoomsPage() {
  const { snapshot, send, pending } = useHome();
  const { hash } = useLocation();
  useEffect(() => {
    if (!hash) return;
    document.getElementById(hash.slice(1))?.scrollIntoView({ block: "start" });
  }, [hash, snapshot?.updatedAt]);
  if (!snapshot) return null;
  const groups = floorsWithAreas(snapshot.floors, snapshot.areas);
  const loose = snapshot.entities.filter((entity) => !entity.areaId);
  return (
    <div className="stack page">
      <p className="muted">Grouped from Home Assistant areas and floors.</p>
      {groups.map((group) => (
        <section key={group.floor?.id ?? "loose"} className="stack">
          <h2>{group.floor?.name ?? "Rooms"}</h2>
          {group.areas.map((area) => (
            <AreaBlock key={area.id} area={area} floor={group.floor} entities={snapshot.entities.filter((entity) => entity.areaId === area.id)} pending={pending} send={send} />
          ))}
        </section>
      ))}
      {loose.length > 0 && (
        <section className="card" id="unassigned">
          <h2>Unassigned</h2>
          {loose.map((entity) => (
            <EntityRow key={entity.id} entity={entity} />
          ))}
        </section>
      )}
    </div>
  );
}

function AreaBlock({
  area,
  entities,
  pending,
  send,
}: {
  area: Area;
  floor: Floor | null;
  entities: EntityView[];
  pending: boolean;
  send: (command: Parameters<ReturnType<typeof useHome>["send"]>[0]) => Promise<void>;
}) {
  const areaLights = entities.filter((entity) => entity.domain === "light");
  return (
    <section className="card" id={area.id}>
      <div className="split">
        <h3>{area.name}</h3>
        {areaLights.length > 0 && (
          <div className="row-actions">
            <button type="button" className="btn" disabled={pending} onClick={() => void send({ type: "area.lights", areaId: area.id, on: true })}>
              Lights on
            </button>
            <button type="button" className="btn" data-testid={`area-off-${area.id}`} disabled={pending} onClick={() => void send({ type: "area.lights", areaId: area.id, on: false })}>
              Lights off
            </button>
          </div>
        )}
      </div>
      {entities.map((entity) => (
        <EntityRow key={entity.id} entity={entity} />
      ))}
    </section>
  );
}

export function SecurityPage() {
  const { snapshot, send, pending } = useHome();
  const [prompt, setPrompt] = useState<null | "disarm" | "arm_home" | "arm_away">(null);
  if (!snapshot) return null;
  const config = snapshot.config;
  const alarm = alarmPanel(snapshot.entities);
  const sensors = securitySensors(snapshot.entities, config);
  const doorLocks = locks(snapshot.entities);
  const needsArmCode = alarm?.attributes.code_arm_required === true;
  const arm = (mode: "arm_home" | "arm_away", code?: string) => {
    if (!alarm) return;
    void send(
      mode === "arm_home"
        ? { type: "alarm.arm_home", entityId: alarm.id, ...(code ? { code } : {}) }
        : { type: "alarm.arm_away", entityId: alarm.id, ...(code ? { code } : {}) },
    );
  };
  return (
    <div className="stack page">
      <article className={`card alarm-panel ${alarm?.state ?? "missing"}`}>
        <p className="eyebrow">Ring Alarm</p>
        <p className="alarm-word" data-testid="alarm-state">{alarm ? alarmLabel(alarm.state) : "No alarm panel"}</p>
        <p>{alarm ? sensorSummary(sensors) : "Add an alarm control panel in Home Assistant."}</p>
        {alarm && (
          <div className="row-actions">
            <button
              type="button"
              className="btn primary"
              data-testid="arm-home"
              disabled={pending || alarm.state === "armed_home" || alarm.state === "arming"}
              onClick={() => (needsArmCode ? setPrompt("arm_home") : arm("arm_home"))}
            >
              Arm home
            </button>
            <button
              type="button"
              className="btn"
              data-testid="arm-away"
              disabled={pending || alarm.state === "armed_away" || alarm.state === "arming"}
              onClick={() => (needsArmCode ? setPrompt("arm_away") : arm("arm_away"))}
            >
              Arm away
            </button>
            <button type="button" className="btn danger" data-testid="disarm" disabled={pending || alarm.state === "disarmed"} onClick={() => setPrompt("disarm")}>
              Disarm
            </button>
          </div>
        )}
        {prompt && alarm && (
          <CodePrompt
            title={prompt === "disarm" ? "Disarm code" : "Alarm code"}
            confirm={prompt === "disarm" ? "Disarm" : "Arm"}
            onCancel={() => setPrompt(null)}
            onSubmit={(code) => {
              setPrompt(null);
              if (prompt === "disarm") void send({ type: "alarm.disarm", entityId: alarm.id, code });
              else arm(prompt, code);
            }}
          />
        )}
      </article>
      <section className="card">
        <h2>Sensors</h2>
        {sensors.length === 0 && <p className="muted">No contact or motion sensors are reporting.</p>}
        {groupByArea(sensors, snapshot.areas).map((group) => (
          <div key={group.name}>
            <h3>{group.name}</h3>
            {group.entities.map((entity) => (
              <EntityRow key={entity.id} entity={entity} />
            ))}
          </div>
        ))}
      </section>
      {doorLocks.length > 0 && (
        <section className="card">
          <h2>Locks</h2>
          {doorLocks.map((entity) => (
            <div key={entity.id} className="stack inset">
              <EntityRow entity={entity} />
              <DeviceControls entity={entity} />
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

export function ClimatePage() {
  const { snapshot } = useHome();
  if (!snapshot) return null;
  const units = thermostats(snapshot.entities);
  return (
    <div className="stack page">
      <p className="muted">Thermostats and the temperature sensors in each room.</p>
      {units.length === 0 && <p className="card">No thermostat is reporting.</p>}
      {units.map((entity) => (
        <article key={entity.id} className="card">
          <p className="eyebrow">{areaName(snapshot.areas, entity.areaId)}</p>
          <h2>{entity.name}</h2>
          <ClimateControls entity={entity} />
        </article>
      ))}
      <section className="card">
        <h2>Rooms</h2>
        {temperatureSensors(snapshot.entities).map((entity) => (
          <EntityRow key={entity.id} entity={entity} />
        ))}
        {humiditySensors(snapshot.entities).map((entity) => (
          <EntityRow key={entity.id} entity={entity} />
        ))}
      </section>
    </div>
  );
}

export function LightsPage() {
  const { snapshot, send, pending } = useHome();
  if (!snapshot) return null;
  const groups = floorsWithAreas(snapshot.floors, snapshot.areas);
  return (
    <div className="stack page">
      <p className="muted">Scenes, rooms, and brightness.</p>
      <section className="card">
        <h2>Scenes</h2>
        <div className="row-actions">
          {scenes(snapshot.entities).map((scene) => (
            <button
              key={scene.id}
              type="button"
              className="btn"
              data-testid={`scene-${scene.id}`}
              disabled={pending}
              onClick={() => void send({ type: "scene.activate", entityId: scene.id })}
            >
              {scene.name}
            </button>
          ))}
          {scenes(snapshot.entities).length === 0 && <p className="muted">No scenes are reporting.</p>}
        </div>
      </section>
      {groups.map((group) => (
        <section key={group.floor?.id ?? "loose"} className="stack">
          <div className="split">
            <h2>{group.floor?.name ?? "Rooms"}</h2>
            {group.floor && (
              <button type="button" className="btn" disabled={pending} onClick={() => void send({ type: "floor.lights", floorId: group.floor!.id, on: false })}>
                Turn {group.floor.name} lights off
              </button>
            )}
          </div>
          {group.areas.map((area) => {
            const areaLights = lights(snapshot.entities).filter((entity) => entity.areaId === area.id);
            if (areaLights.length === 0) return null;
            return (
              <article key={area.id} className="card">
                <div className="split">
                  <h3>{area.name}</h3>
                  <button type="button" className="btn" data-testid={`area-off-${area.id}`} disabled={pending} onClick={() => void send({ type: "area.lights", areaId: area.id, on: false })}>
                    All off
                  </button>
                </div>
                {areaLights.map((entity) => (
                  <LightRow key={entity.id} entity={entity} />
                ))}
              </article>
            );
          })}
        </section>
      ))}
    </div>
  );
}

function LightRow({ entity }: { entity: EntityView }) {
  const { send, pending } = useHome();
  const brightness = brightnessPct(entity);
  return (
    <div className="light-row">
      <div className="split">
        <button type="button" className="text-button" onClick={() => openDevice(entity.id)}>
          {entity.name}
        </button>
        <Toggle
          on={entity.state === "on"}
          label={entity.name}
          disabled={pending || entity.unavailable}
          testId={`power-${entity.id}`}
          onClick={() =>
            void send(
              entity.state === "on"
                ? { type: "light.turn_off", entityId: entity.id }
                : { type: "light.turn_on", entityId: entity.id },
            )
          }
        />
      </div>
      {entity.state === "on" && hasFeature(entity.features, LightFeature.BRIGHTNESS, false) && brightness !== null && (
        <input
          className="inline-range"
          type="range"
          min={1}
          max={100}
          aria-label={`${entity.name} brightness`}
          data-testid={`brightness-${entity.id}`}
          defaultValue={brightness}
          key={`${entity.id}-${brightness}`}
          onPointerUp={(event) =>
            void send({ type: "light.turn_on", entityId: entity.id, brightnessPct: Number(event.currentTarget.value) })
          }
          onKeyUp={(event) =>
            void send({ type: "light.turn_on", entityId: entity.id, brightnessPct: Number(event.currentTarget.value) })
          }
        />
      )}
    </div>
  );
}

export function LaundryPage() {
  const { snapshot } = useHome();
  if (!snapshot) return null;
  const machines = laundry(snapshot.entities, snapshot.config);
  return (
    <div className="stack page">
      <p className="muted">Status comes from the washer and dryer entities mapped in dashboard.yaml.</p>
      {machines.length === 0 && <p className="card">Washer and dryer are not mapped yet.</p>}
      <div className="pair">
        {machines.map((machine) => {
          const progress =
            machine.durationSeconds && machine.remainingSeconds !== null && machine.durationSeconds > 0
              ? Math.min(1, Math.max(0, 1 - machine.remainingSeconds / machine.durationSeconds))
              : null;
          return (
            <article key={machine.role} className={`card laundry ${machine.phase}`}>
              <p className="eyebrow">{machine.role}</p>
              <h2 data-testid={`${machine.role}-phase`}>{phaseLabel(machine.phase)}</h2>
              {machine.phase === "running" && machine.remainingSeconds !== null && (
                <p className="figure small">{formatRemaining(machine.remainingSeconds)}</p>
              )}
              {progress !== null && machine.phase === "running" && (
                <div className="progress" aria-hidden="true">
                  <span style={{ width: `${Math.round(progress * 100)}%` }} />
                </div>
              )}
              <dl>
                {machine.power && (
                  <>
                    <dt>Power</dt>
                    <dd>{machine.power}</dd>
                  </>
                )}
                {machine.door && (
                  <>
                    <dt>Door</dt>
                    <dd>{machine.door}</dd>
                  </>
                )}
                {machine.runtime && (
                  <>
                    <dt>Elapsed</dt>
                    <dd>{formatElapsed(machine.runtime)}</dd>
                  </>
                )}
                {machine.finishedAt && (
                  <>
                    <dt>Finished</dt>
                    <dd>{formatFinished(machine.finishedAt)}</dd>
                  </>
                )}
              </dl>
            </article>
          );
        })}
      </div>
    </div>
  );
}

export function MusicPage() {
  const { snapshot } = useHome();
  if (!snapshot) return null;
  const players = speakers(snapshot.entities, snapshot.config);
  return (
    <div className="stack page">
      <p className="muted">Room speakers and groups from Home Assistant media players.</p>
      <NowPlaying rich />
      {players.length === 0 && <p className="card">No speakers are reporting.</p>}
      {players.map((entity) => (
        <article key={entity.id} className="card">
          <div className="split">
            <div>
              <p className="eyebrow">{areaName(snapshot.areas, entity.areaId)}</p>
              <h2>{entity.name}</h2>
            </div>
            <p className="muted">{entityStatus(entity)}</p>
          </div>
          <DeviceControls entity={entity} />
        </article>
      ))}
    </div>
  );
}

export function NetworkPage() {
  const { snapshot, send, pending } = useHome();
  if (!snapshot) return null;
  const config = snapshot.config;
  const net = internet(snapshot.entities, config);
  const devices = networkDevices(snapshot.entities, config);
  return (
    <div className="stack page">
      <article className={`card net-hero ${net.up === false ? "down" : "up"}`}>
        <p className="eyebrow">Internet</p>
        <p className="status-word" data-testid="internet-status">{net.up === null ? "Unknown" : net.up ? "Up" : "Down"}</p>
        <p className="muted">{net.up === false ? "The reachability sensor is down." : "Reachability comes from the mapped ping sensor."}</p>
        {net.refreshable && (
          <button type="button" className="btn primary" data-testid="speedtest" disabled={pending} onClick={() => void send({ type: "network.refresh_speedtest" })}>
            {pending ? "Running…" : "Run speed test"}
          </button>
        )}
      </article>
      <dl className="metrics">
        <Metric label="Latency" value={net.latency} />
        <Metric label="Jitter" value={net.jitter} />
        <Metric label="Packet loss" value={net.packetLoss} />
        <Metric label="Download" value={net.download} />
        <Metric label="Upload" value={net.upload} />
        <Metric label="Speed test ping" value={net.ping} />
      </dl>
      <section className="card">
        <h2>Devices</h2>
        {devices.length === 0 && <p className="muted">No connectivity sensors besides the internet check.</p>}
        {devices.map((entity) => (
          <EntityRow key={entity.id} entity={entity} />
        ))}
      </section>
    </div>
  );
}

export function KioskPage() {
  const { snapshot } = useHome();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  if (!snapshot) return <main className="kiosk">Loading</main>;
  const config = snapshot.config;
  const alarm = alarmPanel(snapshot.entities);
  const net = internet(snapshot.entities, config);
  const playing = currentTrack(snapshot.entities);
  const clock = clockParts(now);
  return (
    <main className={`kiosk ${alarm?.state ?? ""}`}>
      {snapshot.mode === "demo" && <p className="eyebrow">Demo</p>}
      <p className="kiosk-time">{clock.time}</p>
      <p className="kiosk-date">{clock.date}</p>
      <p className={`kiosk-alarm ${alarm?.state ?? ""}`} data-testid="alarm-state">
        {alarm ? alarmLabel(alarm.state) : "No alarm"}
      </p>
      <div className="kiosk-temps">
        {orderedAreas(snapshot.areas, snapshot.floors).map((area) => {
          const temp = roomTemperature(area, snapshot.entities);
          return (
            <p key={area.id}>
              <span>{temp ? `${temp.state}°` : "–"}</span>
              {area.name}
            </p>
          );
        })}
      </div>
      {playing && (
        <p className="kiosk-media" data-testid="now-playing-title">
          {String(playing.attributes.media_title ?? "Playing")}
          {typeof playing.attributes.media_artist === "string" ? ` · ${playing.attributes.media_artist}` : ""}
        </p>
      )}
      <p data-testid="internet-status">Internet {net.up === null ? "unknown" : net.up ? "up" : "down"}{net.latency ? ` · ${net.latency}` : ""}</p>
      <Link to="/" className="kiosk-exit">
        Open controls
      </Link>
    </main>
  );
}

function Metric({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="metric">
      <dt>{label}</dt>
      <dd>{value ?? "–"}</dd>
    </div>
  );
}

function CodePrompt({
  title,
  confirm,
  onSubmit,
  onCancel,
}: {
  title: string;
  confirm: string;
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
      }}
    >
      <label>
        {title}
        <input
          value={code}
          autoFocus
          inputMode="numeric"
          autoComplete="off"
          data-testid="alarm-code"
          onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 12))}
        />
      </label>
      <div className="row-actions">
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="btn primary" data-testid="confirm-code" disabled={code.length < 4}>
          {confirm}
        </button>
      </div>
    </form>
  );
}

function groupByArea(entities: EntityView[], areas: Area[]): Array<{ name: string; entities: EntityView[] }> {
  const names = new Map<string, EntityView[]>();
  for (const entity of entities) {
    const name = areaName(areas, entity.areaId);
    names.set(name, [...(names.get(name) ?? []), entity]);
  }
  return [...names.entries()].map(([name, group]) => ({ name, entities: group }));
}

function orderedAreas(areas: Area[], floors: Floor[]): Area[] {
  return [...areas].sort(
    (a, b) => floorLevel(floors, a.floorId) - floorLevel(floors, b.floorId) || a.name.localeCompare(b.name),
  );
}

function floorLevel(floors: Floor[], floorId: string | null): number {
  return floors.find((floor) => floor.id === floorId)?.level ?? 99;
}

function phaseLabel(phase: string): string {
  if (phase === "running") return "Running";
  if (phase === "finished") return "Finished";
  if (phase === "idle") return "Idle";
  return "Unknown";
}

function formatFinished(value: string): string {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return value;
  return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(time));
}

function formatElapsed(value: string): string {
  const seconds = Number(value);
  if (!Number.isFinite(seconds)) return value;
  return formatRemaining(seconds);
}
