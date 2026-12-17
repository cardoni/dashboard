import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  CommandResult,
  DashboardSnapshot,
  HvacMode,
} from "../types/dashboard";

export type AlarmAction = "disarm" | "arm_home" | "arm_away";

export interface AlarmCommandOptions {
  pin?: string;
  confirmed?: boolean;
}

export interface ThermostatCommandPayload {
  target_temp_f?: number;
  hvac_mode?: HvacMode;
  preset_mode?: "home" | "away" | "sleep" | "eco";
  fan_mode?: "auto" | "on" | "circulate";
}

export interface LightCommandPayload {
  is_on?: boolean;
  brightness_pct?: number;
  color_temp_k?: number;
}

export interface MediaCommandPayload {
  action:
    | "play"
    | "pause"
    | "toggle"
    | "next"
    | "previous"
    | "set_volume"
    | "mute"
    | "unmute"
    | "select_source";
  volume_pct?: number;
  source?: string;
}

export interface DeviceCommandPayload {
  action: "toggle" | "turn_on" | "turn_off" | "lock" | "unlock" | "open" | "close";
  pin?: string;
  confirmed?: boolean;
}

export type ApplianceAction = "start" | "pause" | "resume" | "cancel" | "acknowledge" | string;

export interface DashboardToast {
  id: number;
  ok: boolean;
  message: string;
}

const API_BASE = "";

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${url}`, {
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const detail =
      parsed && typeof parsed === "object" && "detail" in parsed
        ? String((parsed as { detail: unknown }).detail)
        : parsed && typeof parsed === "object" && "message" in parsed
          ? String((parsed as { message: unknown }).message)
          : `Request failed (${response.status})`;
    throw new Error(detail);
  }

  return parsed as T;
}

export const api = {
  getSnapshot(): Promise<DashboardSnapshot> {
    return requestJson<DashboardSnapshot>("/api/snapshot", { method: "GET" });
  },

  controlAlarm(
    action: AlarmAction,
    opts?: AlarmCommandOptions
  ): Promise<CommandResult> {
    return requestJson<CommandResult>("/api/security/alarm", {
      method: "POST",
      body: JSON.stringify({
        action,
        pin: opts?.pin ?? null,
        confirmed: opts?.confirmed ?? false,
      }),
    });
  },

  controlThermostat(
    id: string,
    cmd: ThermostatCommandPayload
  ): Promise<CommandResult> {
    return requestJson<CommandResult>(
      `/api/climate/thermostats/${encodeURIComponent(id)}`,
      {
        method: "POST",
        body: JSON.stringify(cmd),
      }
    );
  },

  controlLight(id: string, cmd: LightCommandPayload): Promise<CommandResult> {
    return requestJson<CommandResult>(`/api/lights/${encodeURIComponent(id)}`, {
      method: "POST",
      body: JSON.stringify(cmd),
    });
  },

  controlRoomLights(
    roomId: string,
    isOn: boolean,
    brightnessPct?: number
  ): Promise<CommandResult> {
    return requestJson<CommandResult>(
      `/api/rooms/${encodeURIComponent(roomId)}/lights`,
      {
        method: "POST",
        body: JSON.stringify({
          is_on: isOn,
          ...(brightnessPct !== undefined ? { brightness_pct: brightnessPct } : {}),
        }),
      }
    );
  },

  allLightsOff(): Promise<CommandResult> {
    return requestJson<CommandResult>("/api/lights/all-off", {
      method: "POST",
    });
  },

  activateScene(sceneId: string): Promise<CommandResult> {
    return requestJson<CommandResult>(
      `/api/scenes/${encodeURIComponent(sceneId)}/activate`,
      {
        method: "POST",
      }
    );
  },

  controlMedia(
    playerId: string,
    cmd: MediaCommandPayload
  ): Promise<CommandResult> {
    return requestJson<CommandResult>(
      `/api/media/${encodeURIComponent(playerId)}`,
      {
        method: "POST",
        body: JSON.stringify(cmd),
      }
    );
  },

  setMediaGroup(
    leaderId: string,
    memberIds: string[]
  ): Promise<CommandResult> {
    return requestJson<CommandResult>("/api/media/group", {
      method: "POST",
      body: JSON.stringify({
        leader_id: leaderId,
        member_ids: memberIds,
      }),
    });
  },

  controlAppliance(
    applianceId: string,
    action: ApplianceAction
  ): Promise<CommandResult> {
    return requestJson<CommandResult>(
      `/api/appliances/${encodeURIComponent(applianceId)}/${encodeURIComponent(action)}`,
      {
        method: "POST",
      }
    );
  },

  controlDevice(
    deviceId: string,
    cmd: DeviceCommandPayload
  ): Promise<CommandResult> {
    return requestJson<CommandResult>(
      `/api/devices/${encodeURIComponent(deviceId)}`,
      {
        method: "POST",
        body: JSON.stringify({
          action: cmd.action,
          pin: cmd.pin ?? null,
          confirmed: cmd.confirmed ?? false,
        }),
      }
    );
  },

  runSpeedtest(): Promise<CommandResult> {
    return requestJson<CommandResult>("/api/network/speedtest", {
      method: "POST",
    });
  },
};

export interface DashboardActions {
  controlAlarm: (
    action: AlarmAction,
    opts?: AlarmCommandOptions
  ) => Promise<CommandResult>;
  controlThermostat: (
    id: string,
    cmd: ThermostatCommandPayload
  ) => Promise<CommandResult>;
  controlLight: (
    id: string,
    cmd: LightCommandPayload
  ) => Promise<CommandResult>;
  controlRoomLights: (
    roomId: string,
    isOn: boolean,
    brightnessPct?: number
  ) => Promise<CommandResult>;
  allLightsOff: () => Promise<CommandResult>;
  activateScene: (sceneId: string) => Promise<CommandResult>;
  controlMedia: (
    playerId: string,
    cmd: MediaCommandPayload
  ) => Promise<CommandResult>;
  setMediaGroup: (
    leaderId: string,
    memberIds: string[]
  ) => Promise<CommandResult>;
  controlAppliance: (
    applianceId: string,
    action: ApplianceAction
  ) => Promise<CommandResult>;
  controlDevice: (
    deviceId: string,
    cmd: DeviceCommandPayload
  ) => Promise<CommandResult>;
  runSpeedtest: () => Promise<CommandResult>;
}

export interface UseDashboardReturn {
  snapshot: DashboardSnapshot | null;
  connected: boolean;
  loading: boolean;
  error: string | null;
  lastToast: DashboardToast | null;
  clearToast: () => void;
  refresh: () => Promise<void>;
  actions: DashboardActions;
}

function isSnapshotPayload(payload: unknown): payload is DashboardSnapshot {
  return (
    Boolean(payload) &&
    typeof payload === "object" &&
    "generated_at" in (payload as Record<string, unknown>) &&
    "security" in (payload as Record<string, unknown>) &&
    "climate" in (payload as Record<string, unknown>)
  );
}

function extractSnapshot(raw: unknown): DashboardSnapshot | null {
  if (isSnapshotPayload(raw)) {
    return raw;
  }
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    if ("data" in obj && isSnapshotPayload(obj.data)) {
      return obj.data;
    }
    if ("snapshot" in obj && isSnapshotPayload(obj.snapshot)) {
      return obj.snapshot;
    }
  }
  return null;
}

export function useDashboard(): UseDashboardReturn {
  const [snapshot, setSnapshot] = useState<DashboardSnapshot | null>(null);
  const [connected, setConnected] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [lastToast, setLastToast] = useState<DashboardToast | null>(null);

  const toastCounter = useRef(0);
  const toastTimer = useRef<number | null>(null);
  const connectedRef = useRef(false);

  const clearToast = useCallback(() => {
    if (toastTimer.current !== null) {
      window.clearTimeout(toastTimer.current);
      toastTimer.current = null;
    }
    setLastToast(null);
  }, []);

  const pushToast = useCallback((ok: boolean, message: string) => {
    if (toastTimer.current !== null) {
      window.clearTimeout(toastTimer.current);
    }
    toastCounter.current += 1;
    setLastToast({ id: toastCounter.current, ok, message });
    toastTimer.current = window.setTimeout(() => {
      setLastToast(null);
      toastTimer.current = null;
    }, 4000);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const data = await api.getSnapshot();
      setSnapshot(data);
      setError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to load dashboard state";
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: number | null = null;
    let attempt = 0;
    let unmounted = false;

    const connect = () => {
      if (unmounted || typeof window === "undefined" || typeof WebSocket === "undefined") {
        return;
      }

      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const wsUrl = `${protocol}//${window.location.host}/ws`;

      try {
        ws = new WebSocket(wsUrl);
      } catch {
        scheduleReconnect();
        return;
      }

      ws.onopen = () => {
        if (unmounted) return;
        attempt = 0;
        connectedRef.current = true;
        setConnected(true);
        setError(null);
      };

      ws.onmessage = (event) => {
        if (unmounted) return;
        try {
          const parsed = JSON.parse(String(event.data));
          const nextSnapshot = extractSnapshot(parsed);
          if (nextSnapshot) {
            setSnapshot(nextSnapshot);
            setLoading(false);
            setError(null);
          }
        } catch {
          // Ignore non-JSON keepalive pings
        }
      };

      ws.onerror = () => {
        // onclose handles reconnect backoff
      };

      ws.onclose = () => {
        if (unmounted) return;
        connectedRef.current = false;
        setConnected(false);
        scheduleReconnect();
      };
    };

    const scheduleReconnect = () => {
      if (unmounted) return;
      const delayMs = Math.min(1000 * 2 ** attempt, 15000);
      attempt += 1;
      reconnectTimer = window.setTimeout(connect, delayMs);
    };

    connect();

    return () => {
      unmounted = true;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      if (toastTimer.current !== null) {
        window.clearTimeout(toastTimer.current);
      }
      if (ws) {
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        ws.close();
      }
    };
  }, []);

  const runAction = useCallback(
    async (fn: () => Promise<CommandResult>): Promise<CommandResult> => {
      try {
        const result = await fn();
        if (result.message) {
          pushToast(result.ok, result.message);
        }
        if (!connectedRef.current) {
          void refresh();
        }
        return result;
      } catch (err) {
        const message = err instanceof Error ? err.message : "Command failed";
        pushToast(false, message);
        return { ok: false, message };
      }
    },
    [pushToast, refresh]
  );

  const actions = useMemo<DashboardActions>(
    () => ({
      controlAlarm: (action, opts) =>
        runAction(() => api.controlAlarm(action, opts)),
      controlThermostat: (id, cmd) =>
        runAction(() => api.controlThermostat(id, cmd)),
      controlLight: (id, cmd) => runAction(() => api.controlLight(id, cmd)),
      controlRoomLights: (roomId, isOn, brightnessPct) =>
        runAction(() => api.controlRoomLights(roomId, isOn, brightnessPct)),
      allLightsOff: () => runAction(() => api.allLightsOff()),
      activateScene: (sceneId) => runAction(() => api.activateScene(sceneId)),
      controlMedia: (playerId, cmd) =>
        runAction(() => api.controlMedia(playerId, cmd)),
      setMediaGroup: (leaderId, memberIds) =>
        runAction(() => api.setMediaGroup(leaderId, memberIds)),
      controlAppliance: (applianceId, action) =>
        runAction(() => api.controlAppliance(applianceId, action)),
      controlDevice: (deviceId, cmd) =>
        runAction(() => api.controlDevice(deviceId, cmd)),
      runSpeedtest: () => runAction(() => api.runSpeedtest()),
    }),
    [runAction]
  );

  return {
    snapshot,
    connected,
    loading,
    error,
    lastToast,
    clearToast,
    refresh,
    actions,
  };
}
