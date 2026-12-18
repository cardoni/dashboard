import { useEffect, useState } from "react";
import {
  Battery,
  Camera,
  ExternalLink,
  EyeOff,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldOff,
} from "lucide-react";
import type { SecurityCamera, SecuritySensor } from "../../types/dashboard";
import { localHomeAssistant } from "../ui/Connections";
import { GlassCard } from "../ui/GlassCard";
import {
  cameraActivity,
  cameraName,
  CommandButton,
  humanize,
  roomName,
  Summary,
  useCommand,
  when,
  type ViewProps,
} from "./controls";

export type SecurityViewProps = ViewProps & { initialCameraId?: string };

function Alarm({ snapshot, actions }: ViewProps) {
  const { state, changed_by, last_changed, delay_seconds_remaining } = snapshot.security;
  const { busy, run } = useCommand();
  const alert = state === "triggered" || state === "pending";
  const transitioning = alert || state === "arming";
  const unavailable = state === "unavailable";
  const time = when(last_changed);
  const description = [
    time && `Updated ${time}`,
    changed_by,
    delay_seconds_remaining > 0 && `${delay_seconds_remaining}s remaining`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <GlassCard highlight={alert ? "rose" : "none"}>
      <Summary
        icon={alert ? ShieldAlert : state === "disarmed" ? ShieldOff : Shield}
        title={`Alarm · ${humanize(state)}`}
        action={
          !unavailable && (
            <div className="flex flex-wrap gap-2">
              {(["home", "away"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className="detail-choice"
                  aria-pressed={state === `armed_${mode}`}
                  disabled={busy || transitioning || state === `armed_${mode}`}
                  onClick={() => void run(() => actions.controlAlarm(`arm_${mode}`))}
                >
                  Arm {humanize(mode)}
                </button>
              ))}
              {state !== "disarmed" && (
                <CommandButton
                  disabled={busy}
                  guard={{
                    title:
                      snapshot.mode === "demo" || snapshot.security.alarm_entity_id.includes("ring")
                        ? "Disarm Ring Alarm"
                        : "Disarm alarm",
                    description:
                      snapshot.mode === "demo"
                        ? "Enter the demo PIN to disarm the simulated alarm."
                        : "Enter your security PIN to disarm the alarm.",
                    confirmLabel: "Disarm System",
                  }}
                  onRun={(pin, confirmed) => actions.controlAlarm("disarm", { pin, confirmed })}
                >
                  Disarm
                </CommandButton>
              )}
            </div>
          )
        }
      >
        {unavailable ? "Check the alarm panel for its current state." : description}
      </Summary>
    </GlassCard>
  );
}

// Only mount the preview while the exact same-origin capability is present.
// Unmounting discards consent and the displayed frame if access changes.
function canPreview(camera: SecurityCamera) {
  return (
    camera.status !== "offline" &&
    camera.snapshot_url === `/api/cameras/${encodeURIComponent(camera.id)}/snapshot`
  );
}

function LiveView({ camera, snapshot }: Pick<ViewProps, "snapshot"> & { camera: SecurityCamera }) {
  const origin = localHomeAssistant(snapshot);
  if (
    !origin ||
    camera.live_view_available !== true ||
    camera.status === "offline" ||
    camera.snapshot_source !== "ring_recording" ||
    !/^camera\.[a-z0-9_]+$/.test(camera.id) ||
    camera.id.endsWith("_last_recording")
  )
    return null;

  const url = new URL(origin);
  url.searchParams.set("more-info-entity-id", camera.id);
  return (
    <a
      href={url.href}
      className="detail-button"
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Open Live View in Home Assistant for ${cameraName(camera)} (new tab)`}
    >
      Live View in Home Assistant <ExternalLink size={16} aria-hidden />
    </a>
  );
}

function CameraPreview({ camera }: { camera: SecurityCamera }) {
  const recorded = camera.snapshot_source === "ring_recording";
  const [request, setRequest] = useState<number | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    if (request == null) return;
    const hide = () => setRequest(null);
    const onVisibility = () => {
      if (document.hidden) hide();
    };
    const timeout = window.setTimeout(hide, 60000);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", hide);
    return () => {
      window.clearTimeout(timeout);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", hide);
    };
  }, [request]);

  const show = () => {
    setStatus("loading");
    setRequest(Date.now());
  };
  return (
    <div className="space-y-3">
      {request != null && (
        <figure>
          {status === "loading" && (
            <p role="status" className="detail-note">
              {recorded ? "Loading recorded frame…" : "Loading snapshot…"}
            </p>
          )}
          {status === "error" ? (
            <p role="alert" className="detail-alert text-sm">
              {recorded
                ? "Couldn’t load a frame from the latest Ring recording."
                : "Snapshot unavailable. Check the camera connection and try again."}
            </p>
          ) : (
            <img
              key={request}
              src={`${camera.snapshot_url}?t=${request}`}
              alt={`${cameraName(camera)} ${recorded ? "recorded frame" : "snapshot"}`}
              referrerPolicy="no-referrer"
              className={status === "ready" ? "w-full rounded-xl object-contain" : "hidden"}
              onLoad={() => setStatus("ready")}
              onError={() => setStatus("error")}
            />
          )}
          {status === "ready" && (
            <figcaption className="detail-note mt-2">
              {recorded ? (
                "Still frame from the latest available Ring recording"
              ) : (
                <>Requested {when(new Date(request).toISOString())} · Image may be older</>
              )}
            </figcaption>
          )}
        </figure>
      )}
      <div className="flex gap-2 flex-wrap">
        <button
          type="button"
          className="detail-button"
          onClick={show}
          disabled={request != null && status === "loading"}
        >
          {request == null ? (
            <>
              <Camera size={17} aria-hidden />
              {recorded ? "View recorded frame" : "View snapshot"}
            </>
          ) : (
            <>
              <RefreshCw size={17} aria-hidden />
              {status === "error" ? "Retry" : "Refresh"}
            </>
          )}
        </button>
        {request != null && (
          <button type="button" className="detail-button" onClick={() => setRequest(null)}>
            <EyeOff size={17} aria-hidden /> Hide
          </button>
        )}
      </div>
    </div>
  );
}

function BatteryLevel({ value }: { value: number | null }) {
  if (value == null) return null;
  return (
    <span
      className={`inline-flex items-center gap-1 text-sm ${value <= 20 ? "detail-alert" : "detail-note"}`}
    >
      <Battery size={18} aria-hidden />
      <span className="sr-only">Battery</span>
      {value}%
    </span>
  );
}

function active(sensor: SecuritySensor) {
  return ["open", "detected", "triggered"].includes(sensor.state);
}

function Sensors({ snapshot }: Pick<ViewProps, "snapshot">) {
  const { sensors } = snapshot.security;
  const [filter, setFilter] = useState("all");
  const groups = [
    { id: "all", items: sensors },
    { id: "active", items: sensors.filter(active) },
    { id: "unavailable", items: sensors.filter((s) => s.state === "unavailable") },
    ...Array.from(new Set(sensors.map((s) => s.sensor_type)), (id) => ({
      id,
      items: sensors.filter((s) => s.sensor_type === id),
    })),
  ];
  const selected = groups.find((group) => group.id === filter && group.items.length) ?? groups[0];
  const sorted = [...selected.items].sort((a, b) => Number(active(b)) - Number(active(a)));
  return (
    <GlassCard>
      <h2>Sensors</h2>
      <div className="flex flex-wrap gap-2 mt-3 mb-5" role="group" aria-label="Filter sensors">
        {groups
          .filter((group) => group.items.length)
          .map(({ id, items }) => (
            <button
              key={id}
              type="button"
              className="detail-choice"
              aria-pressed={selected.id === id}
              onClick={() => setFilter(id)}
            >
              {humanize(id)} · {items.length}
            </button>
          ))}
      </div>
      <ul className="detail-small-grid">
        {sorted.map((sensor) => (
          <li key={sensor.id} className="detail-rule pt-3">
            <div className="detail-row">
              <strong className="font-medium">{sensor.name}</strong>
              <BatteryLevel value={sensor.battery_pct} />
            </div>
            <p className="detail-note">
              <span
                className={
                  active(sensor)
                    ? "detail-alert"
                    : sensor.state === "unavailable"
                      ? "detail-warm"
                      : "detail-good"
                }
              >
                {humanize(sensor.state)}
              </span>
              {" · "}
              {roomName(snapshot, sensor.room_id)}
              {sensor.last_changed && ` · ${when(sensor.last_changed)}`}
            </p>
          </li>
        ))}
      </ul>
    </GlassCard>
  );
}

export function SecurityView({ snapshot, actions, initialCameraId }: SecurityViewProps) {
  const { cameras, sensors, ring_summaries, ring_summarizer_connected } = snapshot.security;
  const [focus, setFocus] = useState(initialCameraId);
  const [query, setQuery] = useState("");
  const search = query.trim().toLowerCase();
  const target = cameras.find((c) => c.id === focus);
  const visible = target
    ? [target]
    : cameras.filter(
        (camera) =>
          !search ||
          [cameraName(camera), camera.status, roomName(snapshot, camera.room_id)].some((text) =>
            text.toLowerCase().includes(search),
          ),
      );
  const count = cameras.filter((camera) => camera.status !== "offline").length;
  const delayed = cameras.filter((camera) => camera.motion_feed_available === false).length;
  return (
    <div className="detail">
      {snapshot.security.alarm_entity_id && <Alarm snapshot={snapshot} actions={actions} />}
      <section aria-label="Cameras" className="space-y-3">
        <div className="detail-row">
          <h2>Cameras</h2>
          {cameras.length > 0 && (
            <span className="detail-note">
              {count} of {cameras.length} online
            </span>
          )}
        </div>
        {!!delayed && snapshot.host.ha_connected && (
          <p className="detail-note" role="status">
            Motion alerts are unavailable on {delayed} {delayed === 1 ? "camera" : "cameras"}. Activity from
            Ring history may be delayed.
          </p>
        )}
        {!cameras.length && (
          <p className="detail-note">
            No cameras configured. Add the Ring integration in Home Assistant and map the camera entities.
          </p>
        )}
        {(target || cameras.length > 4) && (
          <div className="flex gap-2 flex-wrap">
            {!target && (
              <input
                type="search"
                className="detail-field flex-1 min-w-40"
                aria-label="Search cameras"
                value={query}
                placeholder="Find a camera, room or status"
                onChange={(e) => setQuery(e.target.value)}
              />
            )}
            {(target || query) && (
              <button
                className="detail-button"
                onClick={() => {
                  setQuery("");
                  setFocus(undefined);
                }}
              >
                Show all cameras
              </button>
            )}
          </div>
        )}
        {!!cameras.length && !visible.length && (
          <p className="detail-note" role="status">
            No matching cameras.
          </p>
        )}
        <div className={target ? "max-w-3xl" : "detail-small-grid"}>
          {visible.map((camera) => (
            <GlassCard key={camera.id} className="h-full">
              <section className="space-y-4" aria-label={cameraName(camera)}>
                <div className="detail-row">
                  <div>
                    <h3>{cameraName(camera)}</h3>
                    <p className="detail-note">
                      <span className={camera.status === "offline" ? "detail-alert" : "detail-good"}>
                        {humanize(camera.status)}
                      </span>
                      {camera.room_id &&
                        camera.room_id !== "unassigned" &&
                        " · " + roomName(snapshot, camera.room_id)}
                    </p>
                  </div>
                  <BatteryLevel value={camera.battery_pct} />
                </div>
                <LiveView camera={camera} snapshot={snapshot} />
                {snapshot.mode !== "demo" && canPreview(camera) && (
                  <CameraPreview key={camera.snapshot_source} camera={camera} />
                )}
                {snapshot.mode !== "demo" &&
                  camera.status !== "offline" &&
                  camera.snapshot_source === "ring_recording" &&
                  !camera.snapshot_url && (
                    <p className="detail-note">
                      Ring previews require a recording plan and an available recording.
                    </p>
                  )}
                {cameraActivity(camera) && <p className="detail-note">{cameraActivity(camera)}</p>}
                {camera.last_event_summary && <p className="text-sm">{camera.last_event_summary}</p>}
              </section>
            </GlassCard>
          ))}
        </div>
      </section>
      {sensors.length > 0 && <Sensors snapshot={snapshot} />}
      {(snapshot.mode === "demo" || ring_summarizer_connected || ring_summaries.length > 0) && (
        <GlassCard>
          <div className="detail-row">
            <h2>Ring event summaries</h2>
            <span className="detail-note">
              {snapshot.mode === "demo" ? "Demo" : ring_summarizer_connected ? "Connected" : "Disconnected"}
            </span>
          </div>
          {!ring_summaries.length && <p className="detail-note mt-2">No recent summaries.</p>}
          <ol className="detail-list mt-4">
            {ring_summaries.map((item) => (
              <li key={item.id}>
                <div className="detail-row">
                  <span className="font-medium">{item.camera}</span>
                  <span className="detail-note">
                    {item.severity !== "info" && (
                      <span className="detail-alert">{humanize(item.severity)} · </span>
                    )}
                    {when(item.timestamp)}
                  </span>
                </div>
                <p className="text-sm mt-1">{item.summary}</p>
              </li>
            ))}
          </ol>
        </GlassCard>
      )}
    </div>
  );
}
