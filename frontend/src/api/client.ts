import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CommandResult, DashboardSnapshot, HvacMode } from "../types/dashboard";

export type AlarmAction = "disarm" | "arm_home" | "arm_away";

export interface AlarmCommandOptions {
  pin?: string;
  confirmed?: boolean;
}

export interface ThermostatCommandPayload {
  target_temp_f?: number;
  target_temp_low_f?: number;
  target_temp_high_f?: number;
  hvac_mode?: HvacMode;
  preset_mode?: string;
  fan_mode?: string;
}

export interface LightCommandPayload {
  is_on?: boolean;
  brightness_pct?: number;
  color_temp_k?: number;
  rgb_color?: [number, number, number];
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

export type ApplianceAction = "start" | "pause" | "resume" | "reset" | "acknowledge";

export interface DashboardToast {
  id: number;
  ok: boolean;
  message: string;
}

export const publicPreview = import.meta.env.MODE === "showcase";

class SignInRequired extends Error {}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  if (publicPreview) {
    const { previewRequest } = await import("./preview");
    return (await previewRequest(url, init)) as T;
  }
  const response = await fetch(url, {
    ...init,
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(
      url.endsWith("/speedtest") ? 95000 : url.startsWith("/api/connections/") ? 50000 : 15000,
    ),
    headers: {
      "Content-Type": "application/json",
      "X-Dashboard": "1",
    },
  });
  if (response.status === 401 && url !== "/api/session") throw new SignInRequired();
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

  if (!parsed) throw new Error("Invalid dashboard response.");
  return parsed as T;
}

export interface Review {
  names: string[];
  revision: string;
}

export const api = {
  getSnapshot(): Promise<DashboardSnapshot> {
    return requestJson<DashboardSnapshot>("/api/snapshot", { method: "GET" });
  },

  controlAlarm(action: AlarmAction, opts?: AlarmCommandOptions): Promise<CommandResult> {
    return requestJson<CommandResult>("/api/security/alarm", {
      method: "POST",
      body: JSON.stringify({
        action,
        pin: opts?.pin ?? null,
        confirmed: opts?.confirmed ?? false,
      }),
    });
  },

  controlThermostat(id: string, cmd: ThermostatCommandPayload): Promise<CommandResult> {
    return requestJson<CommandResult>(`/api/climate/thermostats/${encodeURIComponent(id)}`, {
      method: "POST",
      body: JSON.stringify(cmd),
    });
  },

  controlLight(id: string, cmd: LightCommandPayload): Promise<CommandResult> {
    return requestJson<CommandResult>(`/api/lights/${encodeURIComponent(id)}`, {
      method: "POST",
      body: JSON.stringify(cmd),
    });
  },

  controlRoomLights(roomId: string, isOn: boolean, brightnessPct?: number): Promise<CommandResult> {
    return requestJson<CommandResult>(`/api/rooms/${encodeURIComponent(roomId)}/lights`, {
      method: "POST",
      body: JSON.stringify({
        is_on: isOn,
        ...(brightnessPct !== undefined ? { brightness_pct: brightnessPct } : {}),
      }),
    });
  },

  allLightsOff(): Promise<CommandResult> {
    return requestJson<CommandResult>("/api/lights/all-off", {
      method: "POST",
    });
  },

  activateScene(sceneId: string, pin?: string, confirmed?: boolean): Promise<CommandResult> {
    return requestJson<CommandResult>(`/api/scenes/${encodeURIComponent(sceneId)}/activate`, {
      method: "POST",
      body: JSON.stringify({ pin, confirmed }),
    });
  },

  controlMedia(playerId: string, cmd: MediaCommandPayload): Promise<CommandResult> {
    return requestJson<CommandResult>(`/api/media/${encodeURIComponent(playerId)}/control`, {
      method: "POST",
      body: JSON.stringify(cmd),
    });
  },

  setMediaGroup(leaderId: string, memberIds: string[]): Promise<CommandResult> {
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
    action: ApplianceAction,
    pin?: string,
    confirmed?: boolean,
  ): Promise<CommandResult> {
    return requestJson<CommandResult>(`/api/appliances/${encodeURIComponent(applianceId)}/action`, {
      method: "POST",
      body: JSON.stringify({ action, pin, confirmed }),
    });
  },

  controlDevice(deviceId: string, cmd: DeviceCommandPayload): Promise<CommandResult> {
    return requestJson<CommandResult>(`/api/devices/${encodeURIComponent(deviceId)}/control`, {
      method: "POST",
      body: JSON.stringify({
        action: cmd.action,
        pin: cmd.pin ?? null,
        confirmed: cmd.confirmed ?? false,
      }),
    });
  },

  checkConnections(): Promise<Review> {
    return requestJson("/api/connections/check", { method: "POST" });
  },

  importConnections(revision: string, pin?: string, confirmed?: boolean): Promise<CommandResult> {
    return requestJson("/api/connections/import", {
      method: "POST",
      body: JSON.stringify({ revision, pin, confirmed }),
    });
  },

  probeNetwork(): Promise<CommandResult> {
    return requestJson("/api/network/probe", { method: "POST" });
  },

  runSpeedtest(provider?: "macos" | "home_assistant"): Promise<CommandResult> {
    return requestJson<CommandResult>("/api/network/speedtest", {
      method: "POST",
      body: provider ? JSON.stringify({ provider, confirmed: true }) : undefined,
    });
  },
};

export interface DashboardActions {
  controlAlarm: (action: AlarmAction, opts?: AlarmCommandOptions) => Promise<CommandResult>;
  controlThermostat: (id: string, cmd: ThermostatCommandPayload) => Promise<CommandResult>;
  controlLight: (id: string, cmd: LightCommandPayload) => Promise<CommandResult>;
  controlRoomLights: (roomId: string, isOn: boolean, brightnessPct?: number) => Promise<CommandResult>;
  allLightsOff: () => Promise<CommandResult>;
  activateScene: (sceneId: string, pin?: string, confirmed?: boolean) => Promise<CommandResult>;
  controlMedia: (playerId: string, cmd: MediaCommandPayload) => Promise<CommandResult>;
  setMediaGroup: (leaderId: string, memberIds: string[]) => Promise<CommandResult>;
  controlAppliance: (
    applianceId: string,
    action: ApplianceAction,
    pin?: string,
    confirmed?: boolean,
  ) => Promise<CommandResult>;
  controlDevice: (deviceId: string, cmd: DeviceCommandPayload) => Promise<CommandResult>;
  runSpeedtest: (provider?: "macos" | "home_assistant") => Promise<CommandResult>;
  probeNetwork?: () => Promise<CommandResult>;
  checkConnections?: () => Promise<Review>;
  importConnections?: typeof api.importConnections;
}

export interface UseDashboardReturn {
  snapshot: DashboardSnapshot | null;
  connected: boolean;
  loading: boolean;
  error: string | null;
  lastToast: DashboardToast | null;
  clearToast: () => void;
  refresh: () => Promise<void>;
  locked: boolean;
  login: (password: string) => Promise<void>;
  logout: () => Promise<void>;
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

  const [locked, setLocked] = useState(false);
  const epoch = useRef(0);
  const lock = useCallback(() => {
    epoch.current++;
    connectedRef.current = false;
    setLocked(true);
    setSnapshot(null);
    setError(null);
    setConnected(false);
    clearToast();
  }, [clearToast]);

  const login = async (password: string) => {
    await requestJson("/api/session", { method: "POST", body: JSON.stringify({ password }) });
    setError(null);
    setLoading(true);
    setLocked(false);
  };

  const logout = async () => {
    lock();
    try {
      await requestJson("/api/logout", { method: "POST" });
    } catch (err) {
      if (!(err instanceof SignInRequired))
        setError("Couldn’t end the server session. Clear site data on this browser before leaving.");
    }
  };

  const accept = useCallback((next: DashboardSnapshot) => {
    setSnapshot((prev) => (prev && prev.generated_at > next.generated_at ? prev : next));
    setError(null);
    setLoading(false);
  }, []);

  const refresh = useCallback(async () => {
    const at = epoch.current;
    try {
      const next = await api.getSnapshot();
      if (epoch.current !== at) return;
      if (!isSnapshotPayload(next)) throw new Error("Invalid dashboard response.");
      accept(next);
    } catch (err) {
      if (epoch.current !== at) return;
      if (err instanceof SignInRequired) lock();
      else setError("Can’t reach the dashboard. Check the connection.");
    } finally {
      if (epoch.current === at) setLoading(false);
    }
  }, [accept, lock]);

  useEffect(() => {
    if (locked) return;
    const at = epoch.current;
    let ws: WebSocket | null = null;
    let reconnectTimer = 0;
    let attempt = 0;
    let lastFrame = 0;

    const connect = () => {
      if (epoch.current !== at || publicPreview || typeof WebSocket === "undefined") return;
      try {
        const protocol = location.protocol === "https:" ? "wss:" : "ws:";
        const stream = new WebSocket(protocol + "//" + location.host + "/ws");
        ws = stream;
        lastFrame = Date.now();
        stream.onmessage = (event) => {
          if (epoch.current !== at || stream !== ws) return;
          try {
            const next = extractSnapshot(JSON.parse(String(event.data)));
            if (!next) return;
            lastFrame = Date.now();
            attempt = 0;
            connectedRef.current = true;
            setConnected(true);
            accept(next);
          } catch {
            stream.close();
          }
        };
        stream.onclose = () => {
          if (epoch.current !== at) return;
          connectedRef.current = false;
          setConnected(false);
          void refresh();
          retry();
        };
      } catch {
        retry();
      }
    };
    const retry = () => {
      reconnectTimer = window.setTimeout(connect, Math.min(1000 * 2 ** attempt++, 15000));
    };
    void refresh().then(connect);
    const check = () => {
      if (document.hidden || epoch.current !== at) return;
      if (publicPreview || !connectedRef.current) void refresh();
      if (ws && Date.now() - lastFrame > 45000) ws.close();
      else if (ws?.readyState === WebSocket.OPEN) ws.send("ping");
    };
    const interval = window.setInterval(check, publicPreview ? 3000 : 15000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", check);
    return () => {
      epoch.current++;
      connectedRef.current = false;
      window.clearTimeout(reconnectTimer);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pageshow", check);
      if (toastTimer.current !== null) window.clearTimeout(toastTimer.current);
      ws?.close();
    };
  }, [accept, locked, refresh]);

  const runAction = useCallback(
    async (fn: () => Promise<CommandResult>): Promise<CommandResult> => {
      const at = epoch.current;
      try {
        const result = await fn();
        if (at !== epoch.current) return result;
        if (result.message) {
          pushToast(result.ok, result.message);
        }
        if (!connectedRef.current) {
          void refresh();
        }
        return result;
      } catch (err) {
        if (err instanceof SignInRequired || epoch.current !== at) {
          if (epoch.current === at) lock();
          return { ok: false, message: "Session ended." };
        }
        const message =
          err instanceof TypeError || err instanceof DOMException
            ? "No reply. Check the device before trying again."
            : err instanceof Error
              ? err.message
              : "Command failed";
        pushToast(false, message);
        return { ok: false, message };
      }
    },
    [pushToast, refresh, lock],
  );

  const actions = useMemo<DashboardActions>(
    () => ({
      controlAlarm: (action, opts) => runAction(() => api.controlAlarm(action, opts)),
      controlThermostat: (id, cmd) => runAction(() => api.controlThermostat(id, cmd)),
      controlLight: (id, cmd) => runAction(() => api.controlLight(id, cmd)),
      controlRoomLights: (roomId, isOn, brightnessPct) =>
        runAction(() => api.controlRoomLights(roomId, isOn, brightnessPct)),
      allLightsOff: () => runAction(() => api.allLightsOff()),
      activateScene: (...args) => runAction(() => api.activateScene(...args)),
      controlMedia: (playerId, cmd) => runAction(() => api.controlMedia(playerId, cmd)),
      setMediaGroup: (leaderId, memberIds) => runAction(() => api.setMediaGroup(leaderId, memberIds)),
      controlAppliance: (...args) => runAction(() => api.controlAppliance(...args)),
      controlDevice: (deviceId, cmd) => runAction(() => api.controlDevice(deviceId, cmd)),
      checkConnections: async () => {
        try {
          return await api.checkConnections();
        } catch (err) {
          if (err instanceof SignInRequired) lock();
          throw err;
        }
      },
      importConnections: (...args) => runAction(() => api.importConnections(...args)),
      probeNetwork: () => runAction(api.probeNetwork),
      runSpeedtest: (provider) => runAction(() => api.runSpeedtest(provider)),
    }),
    [runAction, lock],
  );

  return {
    locked,
    login,
    logout,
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
