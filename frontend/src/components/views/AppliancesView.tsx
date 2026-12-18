import { Check, Pause, Play, RotateCcw, WashingMachine, type LucideIcon } from "lucide-react";
import type { ApplianceAction } from "../../api/client";
import type { Appliance } from "../../types/dashboard";
import { GlassCard } from "../ui/GlassCard";
import { CommandButton, humanize, roomName, Summary, totalPower, when, type ViewProps } from "./controls";

export type AppliancesViewProps = ViewProps;

function Cycle({ appliance }: { appliance: Appliance }) {
  const { phase, phases, cycle_name, progress_pct, remaining_minutes, status } = appliance;
  const active = status === "running" || status === "paused";
  const current = phase ? phases.indexOf(phase) : -1;
  const progress = status === "done" ? 100 : progress_pct;
  return (
    <>
      <div className="flex items-center gap-5 flex-wrap">
        {progress != null && (active || status === "done") && (
          <div
            role="progressbar"
            aria-label={`${appliance.name} cycle`}
            aria-valuenow={progress}
            className={`relative w-28 h-28 shrink-0 ${status === "done" ? "detail-good" : "detail-warm"}`}
          >
            <svg viewBox="0 0 100 100" className="w-full -rotate-90" aria-hidden>
              <circle
                cx="50"
                cy="50"
                r="44"
                fill="none"
                stroke="currentColor"
                strokeWidth="7"
                opacity=".15"
              />
              <circle
                cx="50"
                cy="50"
                r="44"
                fill="none"
                stroke="currentColor"
                strokeWidth="7"
                pathLength="100"
                strokeDasharray={`${progress} 100`}
                strokeLinecap="round"
              />
            </svg>
            <span className="absolute inset-0 grid place-items-center text-2xl font-medium tracking-tight">
              {progress}%
            </span>
          </div>
        )}
        <div className="flex-1 min-w-28">
          {active && remaining_minutes != null && (
            <p className="text-2xl font-semibold tracking-tight">{remaining_minutes} min left</p>
          )}
          {cycle_name && <p className="font-medium">{humanize(cycle_name)}</p>}
          {active && phase && <p className="detail-note">Current phase · {humanize(phase)}</p>}
          {status === "done" && (
            <div role="status">
              <p className="detail-good font-medium">Cycle complete · Ready to unload</p>
              {appliance.completed_at && (
                <p className="detail-note">Finished {when(appliance.completed_at)}</p>
              )}
            </div>
          )}
        </div>
      </div>
      {phases.length > 0 && active && (
        <ol className="flex gap-2 flex-wrap">
          {phases.map((step, index) => (
            <li
              key={step}
              aria-current={index === current ? "step" : undefined}
              className={`detail-phase ${
                index === current
                  ? "detail-warm"
                  : index < current
                    ? "detail-good"
                    : "detail-note opacity-80"
              }`}
            >
              {index < current && <Check className="inline mr-1" size={14} aria-label="Complete" />}
              {step}
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

const controls: { action: ApplianceAction; label: string; Icon: LucideIcon; states: string[] }[] = [
  { action: "start", label: "Start cycle", Icon: Play, states: ["idle", "done"] },
  { action: "resume", label: "Resume", Icon: Play, states: ["paused"] },
  { action: "pause", label: "Pause", Icon: Pause, states: ["running"] },
  { action: "acknowledge", label: "Acknowledge", Icon: Check, states: ["done"] },
  { action: "reset", label: "Reset", Icon: RotateCcw, states: ["running", "paused", "error", "done"] },
];

function LaundryCard({ snapshot, actions, appliance }: ViewProps & { appliance: Appliance }) {
  const { id, name, status, supported_actions, door_open, power_w } = appliance;
  const demo = snapshot.mode === "demo";
  const available = controls.filter(
    (control) => control.states.includes(status) && (demo || supported_actions?.includes(control.action)),
  );
  const unavailable = status === "unavailable";
  return (
    <GlassCard className="h-full" highlight={status === "error" ? "rose" : "none"}>
      <section className="flex flex-col gap-5 h-full" aria-label={name}>
        <div className="detail-row">
          <div>
            <h3>{name}</h3>
            <p className="detail-note">{roomName(snapshot, appliance.room_id)}</p>
          </div>
          <span
            className={
              status === "running"
                ? "detail-warm"
                : status === "done"
                  ? "detail-good"
                  : status === "error" || unavailable
                    ? "detail-alert"
                    : "detail-note"
            }
          >
            {appliance.powered_off ? "Power off" : humanize(status)}
          </span>
        </div>
        {unavailable ? (
          <p className="detail-note">
            No cycle state reported. Check the appliance connection in Home Assistant.
          </p>
        ) : status === "error" ? (
          <p role="alert" className="detail-alert">
            Check the appliance for an error before continuing.
          </p>
        ) : status !== "idle" || appliance.cycle_name ? (
          <Cycle appliance={appliance} />
        ) : null}
        {(power_w != null || door_open != null) && (
          <div className="detail-rule pt-4 detail-row detail-note mt-auto">
            {door_open != null && (
              <span className={door_open ? "detail-warm" : ""}>Door {door_open ? "open" : "closed"}</span>
            )}
            {power_w != null && <span>{power_w} W</span>}
          </div>
        )}
        {appliance.start_configured && !unavailable && (
          <div className="detail-rule pt-4">
            <div className="detail-row">
              <span className="font-medium">Remote Start</span>
              <span className={appliance.remote_start_enabled ? "detail-good" : "detail-note"}>
                {appliance.remote_start_enabled == null
                  ? "Unknown"
                  : appliance.remote_start_enabled
                    ? "Enabled"
                    : "Off"}
              </span>
            </div>
            {status === "idle" && !available.length && (
              <p className="detail-note mt-2">
                {appliance.remote_start_enabled
                  ? "Waiting for the machine to report ready."
                  : "Prepare the load and enable Remote Start at the machine to use Start here."}
              </p>
            )}
          </div>
        )}
        {available.length > 0 ? (
          <div className="flex gap-2 flex-wrap">
            {available.map(({ action, label, Icon }) => {
              const starts = action === "start" || action === "resume";
              const guarded = !demo && (starts || action === "reset");
              return (
                <CommandButton
                  key={action}
                  disabled={starts && door_open === true}
                  className={action === "reset" ? "detail-button" : "detail-button primary"}
                  label={action === "acknowledge" ? "Cycle Complete — Acknowledge" : undefined}
                  guard={
                    guarded
                      ? {
                          title: `${label} · ${name}`,
                          description: starts
                            ? "Check the load and door, then enter your security PIN to run this appliance."
                            : "Resetting can interrupt the cycle. Enter your security PIN to continue.",
                          confirmLabel: label,
                        }
                      : undefined
                  }
                  onRun={(pin, confirmed) =>
                    guarded
                      ? actions.controlAppliance(id, action, pin, confirmed)
                      : actions.controlAppliance(id, action)
                  }
                >
                  <Icon size={16} aria-hidden /> {label}
                </CommandButton>
              );
            })}
            {door_open && available.some(({ action }) => action === "start" || action === "resume") && (
              <p className="detail-note w-full">Close the door to start or resume.</p>
            )}
          </div>
        ) : (
          !unavailable &&
          !appliance.start_configured && (
            <p className="detail-note">Monitoring only · No remote controls available</p>
          )
        )}
      </section>
    </GlassCard>
  );
}

export function AppliancesView({ snapshot, actions }: ViewProps) {
  const { appliances } = snapshot;
  const running = appliances.filter((item) => item.status === "running").length;
  const done = appliances.filter((item) => item.status === "done").length;
  return (
    <div className="detail">
      <Summary
        icon={WashingMachine}
        title={running ? `${running} running` : done ? `${done} finished` : "Appliances"}
      >
        {[running && done && `${done} finished`, totalPower(appliances)].filter(Boolean).join(" · ")}
      </Summary>
      {!appliances.length && (
        <p className="detail-note">
          Add LG ThinQ in Home Assistant and map each appliance’s cycle sensors to see progress here.
        </p>
      )}
      <div className="detail-grid">
        {appliances.map((appliance) => (
          <LaundryCard key={appliance.id} appliance={appliance} snapshot={snapshot} actions={actions} />
        ))}
      </div>
    </div>
  );
}
