import React, { useMemo, useState } from "react";
import {
  AlertTriangle,
  Battery,
  BatteryLow,
  Camera,
  CheckCircle2,
  Cpu,
  DoorClosed,
  DoorOpen,
  Lock,
  Plug,
  Power,
  Radar,
  Search,
  ShieldAlert,
  ToggleLeft,
  Unlock,
  UserCheck,
  WifiOff,
  Zap,
} from "lucide-react";
import type { DashboardActions } from "../../api/client";
import type { DashboardSnapshot, IoTDevice } from "../../types/dashboard";
import { ConfirmModal } from "../ui/ConfirmModal";
import { GlassCard } from "../ui/GlassCard";

export interface DevicesViewProps {
  snapshot: DashboardSnapshot;
  actions: DashboardActions;
}

type CategoryFilter =
  | "all"
  | "lock"
  | "cover"
  | "plug"
  | "switch"
  | "sensor"
  | "presence";

interface WatchdogItem {
  id: string;
  name: string;
  sourceLabel: "Device" | "Security Sensor" | "Camera";
  roomName: string;
  batteryPct: number | null;
  offline: boolean;
  lowBattery: boolean;
  reason: string;
}

interface PendingGuardrail {
  device: IoTDevice;
  action: "unlock" | "open";
  title: string;
  description: string;
  confirmLabel: string;
}

const CATEGORY_TABS: Array<{ id: CategoryFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "lock", label: "Locks" },
  { id: "cover", label: "Covers" },
  { id: "plug", label: "Plugs" },
  { id: "switch", label: "Switches" },
  { id: "sensor", label: "Sensors" },
  { id: "presence", label: "Presence" },
];

function formatRoomName(
  roomId: string,
  roomLookup: Map<string, string>
): string {
  const found = roomLookup.get(roomId);
  if (found) return found;
  return roomId
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function getCategoryIcon(category: IoTDevice["category"], state: string) {
  const normalized = state.toLowerCase();
  switch (category) {
    case "lock":
      return normalized === "locked" ? (
        <Lock className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
      ) : (
        <Unlock className="w-4 h-4 text-amber-500 dark:text-amber-400" />
      );
    case "cover":
      return normalized === "open" || normalized === "opening" ? (
        <DoorOpen className="w-4 h-4 text-amber-500 dark:text-amber-400" />
      ) : (
        <DoorClosed className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
      );
    case "plug":
      return (
        <Plug
          className={`w-4 h-4 ${
            normalized === "on"
              ? "text-indigo-500 dark:text-indigo-400"
              : "text-slate-400"
          }`}
        />
      );
    case "switch":
      return (
        <ToggleLeft
          className={`w-4 h-4 ${
            normalized === "on"
              ? "text-indigo-500 dark:text-indigo-400"
              : "text-slate-400"
          }`}
        />
      );
    case "presence":
      return (
        <UserCheck
          className={`w-4 h-4 ${
            normalized === "home"
              ? "text-emerald-500 dark:text-emerald-400"
              : "text-slate-400"
          }`}
        />
      );
    case "sensor":
    default:
      return <Radar className="w-4 h-4 text-sky-500 dark:text-sky-400" />;
  }
}

function getStateBadgeTone(device: IoTDevice): string {
  const s = device.state.toLowerCase();
  if (!device.online || s === "unavailable") {
    return "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/35";
  }
  if (
    s === "locked" ||
    s === "closed" ||
    s === "home" ||
    s === "clear" ||
    s === "ok"
  ) {
    return "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35";
  }
  if (s === "unlocked" || s === "open" || s === "opening" || s === "detected") {
    return "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35";
  }
  if (s === "on") {
    return "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/35";
  }
  return "bg-slate-200/70 dark:bg-white/[0.08] text-slate-600 dark:text-slate-300 border-slate-300/70 dark:border-white/[0.1]";
}

export const DevicesView: React.FC<DevicesViewProps> = ({
  snapshot,
  actions,
}) => {
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [busyDeviceId, setBusyDeviceId] = useState<string | null>(null);
  const [pendingGuardrail, setPendingGuardrail] =
    useState<PendingGuardrail | null>(null);
  const [modalLoading, setModalLoading] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const roomLookup = useMemo(() => {
    const map = new Map<string, string>();
    for (const room of snapshot.rooms) {
      map.set(room.id, room.name);
    }
    return map;
  }, [snapshot.rooms]);

  // Watchdog: surface all IoT devices, security sensors, and security cameras
  // with battery <= 20% OR offline / unavailable.
  const watchdogItems = useMemo<WatchdogItem[]>(() => {
    const flagged: WatchdogItem[] = [];

    for (const dev of snapshot.devices) {
      const lowBattery = dev.battery_pct !== null && dev.battery_pct <= 20;
      const offline = !dev.online || dev.state.toLowerCase() === "unavailable";
      if (lowBattery || offline) {
        const reasons: string[] = [];
        if (offline) reasons.push("Offline / Unavailable");
        if (lowBattery) reasons.push(`Low battery (${dev.battery_pct}%)`);
        flagged.push({
          id: `dev-${dev.id}`,
          name: dev.name,
          sourceLabel: "Device",
          roomName: formatRoomName(dev.room_id, roomLookup),
          batteryPct: dev.battery_pct,
          offline,
          lowBattery,
          reason: reasons.join(" · "),
        });
      }
    }

    for (const sensor of snapshot.security.sensors) {
      const lowBattery =
        sensor.battery_pct !== null && sensor.battery_pct <= 20;
      const offline = sensor.state === "unavailable";
      if (lowBattery || offline) {
        const reasons: string[] = [];
        if (offline) reasons.push("Unavailable");
        if (lowBattery) reasons.push(`Low battery (${sensor.battery_pct}%)`);
        flagged.push({
          id: `sec-sensor-${sensor.id}`,
          name: sensor.name,
          sourceLabel: "Security Sensor",
          roomName: formatRoomName(sensor.room_id, roomLookup),
          batteryPct: sensor.battery_pct,
          offline,
          lowBattery,
          reason: reasons.join(" · "),
        });
      }
    }

    for (const cam of snapshot.security.cameras) {
      const lowBattery = cam.battery_pct !== null && cam.battery_pct <= 20;
      const offline = cam.status === "offline";
      if (lowBattery || offline) {
        const reasons: string[] = [];
        if (offline) reasons.push("Camera Offline");
        if (lowBattery) reasons.push(`Low battery (${cam.battery_pct}%)`);
        flagged.push({
          id: `sec-cam-${cam.id}`,
          name: cam.name,
          sourceLabel: "Camera",
          roomName: formatRoomName(cam.room_id, roomLookup),
          batteryPct: cam.battery_pct,
          offline,
          lowBattery,
          reason: reasons.join(" · "),
        });
      }
    }

    return flagged;
  }, [
    snapshot.devices,
    snapshot.security.sensors,
    snapshot.security.cameras,
    roomLookup,
  ]);

  const categoryCounts = useMemo(() => {
    const counts: Record<CategoryFilter, number> = {
      all: snapshot.devices.length,
      lock: 0,
      cover: 0,
      plug: 0,
      switch: 0,
      sensor: 0,
      presence: 0,
    };
    for (const dev of snapshot.devices) {
      counts[dev.category] += 1;
    }
    return counts;
  }, [snapshot.devices]);

  const filteredDevices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return snapshot.devices.filter((dev) => {
      if (category !== "all" && dev.category !== category) return false;
      if (!q) return true;
      const roomName = formatRoomName(dev.room_id, roomLookup).toLowerCase();
      return (
        dev.name.toLowerCase().includes(q) ||
        roomName.includes(q) ||
        dev.category.toLowerCase().includes(q) ||
        dev.state.toLowerCase().includes(q)
      );
    });
  }, [snapshot.devices, category, searchQuery, roomLookup]);

  const runDirectAction = async (
    deviceId: string,
    action: "lock" | "close" | "turn_on" | "turn_off" | "toggle"
  ) => {
    setBusyDeviceId(deviceId);
    try {
      await actions.controlDevice(deviceId, { action });
    } finally {
      setBusyDeviceId(null);
    }
  };

  const handleGuardrailConfirm = async (payload: {
    pin?: string;
    confirmed: boolean;
  }) => {
    if (!pendingGuardrail) return;
    setModalLoading(true);
    setModalError(null);
    try {
      const result = await actions.controlDevice(pendingGuardrail.device.id, {
        action: pendingGuardrail.action,
        pin: payload.pin,
        confirmed: payload.confirmed,
      });
      if (result.ok) {
        setPendingGuardrail(null);
        setModalError(null);
      } else {
        setModalError(result.message || "Authorization failed. Try again.");
      }
    } finally {
      setModalLoading(false);
    }
  };

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Battery & Offline Watchdog Banner / Panel */}
      {watchdogItems.length > 0 ? (
        <GlassCard
          title="Battery & Offline Watchdog"
          subtitle={`${watchdogItems.length} ${
            watchdogItems.length === 1 ? "item requires" : "items require"
          } attention across devices, sensors & cameras`}
          icon={
            <AlertTriangle className="w-4 h-4 text-amber-500 dark:text-amber-400" />
          }
          highlight={
            watchdogItems.some((item) => item.offline) ? "rose" : "amber"
          }
          padding="md"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {watchdogItems.map((item) => (
              <div
                key={item.id}
                className={`flex items-center justify-between gap-3 p-3 rounded-xl border ${
                  item.offline
                    ? "bg-rose-500/10 border-rose-500/30"
                    : "bg-amber-500/10 border-amber-500/30"
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${
                      item.offline
                        ? "bg-rose-500/15 text-rose-600 dark:text-rose-300"
                        : "bg-amber-500/15 text-amber-600 dark:text-amber-300"
                    }`}
                  >
                    {item.offline ? (
                      <WifiOff className="w-4 h-4" />
                    ) : item.sourceLabel === "Camera" ? (
                      <Camera className="w-4 h-4" />
                    ) : item.sourceLabel === "Security Sensor" ? (
                      <ShieldAlert className="w-4 h-4" />
                    ) : (
                      <BatteryLow className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {item.name}
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-300 truncate">
                      {item.roomName} · {item.reason}
                    </div>
                  </div>
                </div>
                <span className="flex-shrink-0 text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md bg-white/70 dark:bg-white/[0.08] text-slate-600 dark:text-slate-300">
                  {item.sourceLabel}
                </span>
              </div>
            ))}
          </div>
        </GlassCard>
      ) : (
        <GlassCard highlight="emerald" padding="sm">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-500 dark:text-emerald-400 flex-shrink-0" />
              <div>
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Battery & Offline Watchdog Clear
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  All IoT devices, security sensors, and cameras are online with
                  healthy battery levels (&gt; 20%).
                </div>
              </div>
            </div>
            <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
              0 Alerts
            </span>
          </div>
        </GlassCard>
      )}

      {/* IoT Constellation Explorer Header + Filters */}
      <GlassCard
        title="IoT Constellation Explorer"
        subtitle={`${filteredDevices.length} of ${snapshot.devices.length} devices shown`}
        icon={<Cpu className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />}
        padding="md"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          {/* Category Filter Pills */}
          <div
            className="flex items-center gap-1.5 flex-wrap"
            role="tablist"
            aria-label="Filter devices by category"
          >
            {CATEGORY_TABS.map((tab) => {
              const active = category === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setCategory(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                    active
                      ? "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/35"
                      : "bg-slate-100/80 dark:bg-white/[0.04] text-slate-600 dark:text-slate-400 border-slate-200/80 dark:border-white/[0.07] hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-white/[0.08]"
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`text-[10px] tabular-nums px-1.5 py-0.2 rounded-full ${
                      active
                        ? "bg-indigo-500/20 text-indigo-700 dark:text-indigo-200"
                        : "bg-slate-200/80 dark:bg-white/[0.08] text-slate-500 dark:text-slate-400"
                    }`}
                  >
                    {categoryCounts[tab.id]}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Search Box */}
          <div className="relative w-full md:w-64 flex-shrink-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search devices or rooms..."
              aria-label="Search IoT devices"
              className="w-full pl-9 pr-3 py-2 rounded-xl text-xs sm:text-sm bg-slate-100/90 dark:bg-white/[0.05] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 border border-slate-200/80 dark:border-white/[0.08] focus:outline-none focus:ring-2 focus:ring-indigo-500/50"
            />
          </div>
        </div>
      </GlassCard>

      {/* Device Cards Grid */}
      {filteredDevices.length === 0 ? (
        <GlassCard padding="lg">
          <div className="text-center py-8">
            <Cpu className="w-8 h-8 text-slate-400 mx-auto mb-2.5" />
            <div className="text-sm font-medium text-slate-700 dark:text-slate-300">
              No matching devices found
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Try clearing your search or selecting a different category.
            </p>
          </div>
        </GlassCard>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredDevices.map((device) => {
            const roomName = formatRoomName(device.room_id, roomLookup);
            const stateLower = device.state.toLowerCase();
            const isOffline = !device.online || stateLower === "unavailable";
            const isLowBattery =
              device.battery_pct !== null && device.battery_pct <= 20;
            const isBusy = busyDeviceId === device.id;

            const isLocked = stateLower === "locked";
            const isOpen = stateLower === "open" || stateLower === "opening";
            const isOn = stateLower === "on";

            return (
              <GlassCard
                key={device.id}
                padding="md"
                highlight={
                  isOffline ? "rose" : isLowBattery ? "amber" : "none"
                }
                className="flex flex-col justify-between"
              >
                <div>
                  {/* Card Top Row */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-white/[0.06] border border-slate-200/80 dark:border-white/[0.07] flex items-center justify-center flex-shrink-0">
                        {getCategoryIcon(device.category, device.state)}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {device.name}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {roomName}
                        </p>
                      </div>
                    </div>

                    <span
                      className={`flex-shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-semibold capitalize border ${getStateBadgeTone(
                        device
                      )}`}
                    >
                      {device.state.replace(/_/g, " ")}
                    </span>
                  </div>

                  {/* Telemetry Metadata Strip */}
                  <div className="mt-4 flex items-center gap-3 flex-wrap text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          isOffline ? "bg-rose-500" : "bg-emerald-400"
                        }`}
                      />
                      <span>{isOffline ? "Offline" : "Online"}</span>
                    </span>

                    {device.battery_pct !== null && (
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          isLowBattery
                            ? "text-amber-600 dark:text-amber-400"
                            : "text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        {isLowBattery ? (
                          <BatteryLow className="w-3.5 h-3.5" />
                        ) : (
                          <Battery className="w-3.5 h-3.5" />
                        )}
                        {device.battery_pct}%
                      </span>
                    )}

                    {device.power_w !== null && (
                      <span className="inline-flex items-center gap-1 font-medium text-indigo-600 dark:text-indigo-300">
                        <Zap className="w-3.5 h-3.5" />
                        {device.power_w.toFixed(1)} W
                      </span>
                    )}
                  </div>
                </div>

                {/* Action Controls */}
                <div className="mt-4 pt-3.5 border-t border-slate-200/70 dark:border-white/[0.07]">
                  {device.category === "lock" && (
                    <div className="flex items-center gap-2">
                      {isLocked ? (
                        <button
                          type="button"
                          disabled={isOffline || isBusy}
                          onClick={() => {
                            setModalError(null);
                            setPendingGuardrail({
                              device,
                              action: "unlock",
                              title: `Unlock ${device.name}?`,
                              description: `Enter your security PIN to unlock ${device.name} (${roomName}).`,
                              confirmLabel: "Unlock",
                            });
                          }}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 border border-amber-500/35 transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                        >
                          <Unlock className="w-3.5 h-3.5" />
                          <span>Unlock (PIN)</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isOffline || isBusy}
                          onClick={() => void runDirectAction(device.id, "lock")}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                        >
                          <Lock className="w-3.5 h-3.5" />
                          <span>{isBusy ? "Locking..." : "Lock"}</span>
                        </button>
                      )}
                    </div>
                  )}

                  {device.category === "cover" && (
                    <div className="flex items-center gap-2">
                      {isOpen ? (
                        <button
                          type="button"
                          disabled={isOffline || isBusy}
                          onClick={() =>
                            void runDirectAction(device.id, "close")
                          }
                          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shadow-sm transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                        >
                          <DoorClosed className="w-3.5 h-3.5" />
                          <span>{isBusy ? "Closing..." : "Close"}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isOffline || isBusy}
                          onClick={() => {
                            setModalError(null);
                            setPendingGuardrail({
                              device,
                              action: "open",
                              title: `Open ${device.name}?`,
                              description: `Enter your security PIN to open ${device.name} (${roomName}).`,
                              confirmLabel: "Open",
                            });
                          }}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 border border-amber-500/35 transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
                        >
                          <DoorOpen className="w-3.5 h-3.5" />
                          <span>Open (PIN)</span>
                        </button>
                      )}
                    </div>
                  )}

                  {(device.category === "plug" ||
                    device.category === "switch") && (
                    <button
                      type="button"
                      disabled={isOffline || isBusy}
                      onClick={() =>
                        void runDirectAction(
                          device.id,
                          isOn ? "turn_off" : "turn_on"
                        )
                      }
                      className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                        isOn
                          ? "bg-indigo-600 hover:bg-indigo-500 text-white border-indigo-500 shadow-sm shadow-indigo-600/25"
                          : "bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.11] text-slate-700 dark:text-slate-200 border-slate-200/80 dark:border-white/[0.09]"
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>
                        {isBusy
                          ? "Updating..."
                          : isOn
                            ? "Turn Off"
                            : "Turn On"}
                      </span>
                    </button>
                  )}

                  {(device.category === "sensor" ||
                    device.category === "presence") && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between">
                      <span className="capitalize">{device.category} telemetry</span>
                      <span>Read-only</span>
                    </div>
                  )}
                </div>
              </GlassCard>
            );
          })}
        </div>
      )}

      {/* PIN-Guarded Confirmation Modal for Unlock / Open Cover */}
      <ConfirmModal
        open={Boolean(pendingGuardrail)}
        title={pendingGuardrail?.title ?? "Confirm Action"}
        description={pendingGuardrail?.description ?? ""}
        confirmLabel={pendingGuardrail?.confirmLabel ?? "Confirm"}
        variant="warning"
        requirePin
        loading={modalLoading}
        error={modalError}
        onConfirm={handleGuardrailConfirm}
        onCancel={() => {
          if (!modalLoading) {
            setPendingGuardrail(null);
            setModalError(null);
          }
        }}
      />
    </div>
  );
};
