import { useEffect, useRef, useState, type ReactNode } from "react";
import { LoaderCircle, type LucideIcon } from "lucide-react";
import type { DashboardActions } from "../../api/client";
import type { CommandResult, DashboardSnapshot } from "../../types/dashboard";
import { ConfirmModal } from "../ui/ConfirmModal";
import { GlassCard } from "../ui/GlassCard";
import "./detail.css";

export interface ViewProps {
  snapshot: DashboardSnapshot;
  actions: DashboardActions;
}

export function cameraName(camera: DashboardSnapshot["security"]["cameras"][number]) {
  return camera.snapshot_source === "ring_recording"
    ? camera.name.replace(/\s+live view$/i, "") || camera.name
    : camera.name;
}

export function cameraActivity(camera: DashboardSnapshot["security"]["cameras"][number]) {
  const date = when(camera.last_activity ?? camera.last_motion);
  if (!date) return null;
  const labels = {
    motion: "Last motion",
    ding: "Doorbell",
    on_demand: "Live view opened",
    activity: "Last activity",
  };
  return labels[camera.activity_kind ?? "motion"] + " · " + date;
}

export function roomName(snapshot: DashboardSnapshot, id: string) {
  return snapshot.rooms.find((room) => room.id === id)?.name ?? humanize(id);
}

export function humanize(value: string) {
  return value.replaceAll("_", " ").replace(/^./, (char) => char.toUpperCase());
}

export function when(iso: string | null) {
  if (!iso || !Number.isFinite(Date.parse(iso))) return null;
  const date = new Date(iso);
  return date
    .toLocaleString(undefined, {
      ...(date.toDateString() !== new Date().toDateString() && { month: "short", day: "numeric" }),
      hour: "numeric",
      minute: "2-digit",
    })
    .replace(/ (AM|PM)$/, " $1");
}

export function totalPower(items: { power_w: number | null }[]) {
  const metered = items.filter((item) => item.power_w != null);
  if (!metered.length) return null;
  const watts = metered.reduce((sum, item) => sum + (item.power_w ?? 0), 0);
  return `${Number(watts.toFixed(1))} W${metered.length === items.length ? "" : " metered"}`;
}

export function Summary({
  icon: Icon,
  title,
  children,
  action,
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="detail-row">
      <div className="flex items-center gap-3 min-w-0">
        <span className="detail-icon">
          <Icon size={22} aria-hidden />
        </span>
        <div>
          <h2>{title}</h2>
          {children && <p className="detail-note">{children}</p>}
        </div>
      </div>
      {action}
    </div>
  );
}

export function Empty({
  icon: Icon,
  title,
  children,
}: {
  icon: LucideIcon;
  title: string;
  children: ReactNode;
}) {
  return (
    <GlassCard className="text-center">
      <span className="detail-icon mx-auto mb-4">
        <Icon size={24} aria-hidden />
      </span>
      <h2>{title}</h2>
      <p className="detail-note mt-2 mx-auto max-w-sm">{children}</p>
    </GlassCard>
  );
}

// Lock a control synchronously, including repeated Enter/keyboard events.
export function useCommand() {
  const locked = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(command: () => Promise<CommandResult>) {
    if (locked.current) return false;
    locked.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await command();
      if (!result.ok) setError(result.message);
      return result.ok;
    } catch {
      setError("No response received. Check the device before trying again.");
      return false;
    } finally {
      setBusy(false);
      locked.current = false;
    }
  }
  return { busy, run, error, clearError: () => setError(null) };
}

export function CommandButton({
  children,
  disabled,
  label,
  className = "detail-button",
  guard,
  onRun,
}: {
  children: ReactNode;
  disabled?: boolean;
  label?: string;
  className?: string;
  guard?: { title: string; description: string; confirmLabel: string };
  onRun: (pin?: string, confirmed?: boolean) => Promise<CommandResult>;
}) {
  const [open, setOpen] = useState(false);
  const { busy, run, error, clearError } = useCommand();
  useEffect(() => {
    if (disabled || !guard?.title) setOpen(false);
  }, [disabled, guard?.title]);
  return (
    <>
      <button
        type="button"
        aria-label={label}
        aria-busy={busy}
        disabled={busy || disabled}
        className={className}
        onClick={() => {
          if (guard) {
            clearError();
            setOpen(true);
          } else void run(onRun);
        }}
      >
        {busy ? (
          <>
            <LoaderCircle className="animate-spin" size={16} aria-hidden />
            <span className="sr-only">Working</span>
          </>
        ) : (
          children
        )}
      </button>
      {open && guard && !disabled && (
        <ConfirmModal
          open
          requirePin
          {...guard}
          loading={busy}
          error={error}
          onCancel={() => setOpen(false)}
          onConfirm={async ({ pin, confirmed }) => {
            if (await run(() => onRun(pin, confirmed))) setOpen(false);
          }}
        />
      )}
    </>
  );
}
