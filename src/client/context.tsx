import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { Command, HomeSnapshot } from "../domain/types";
import { fetchHome, fetchSession, login as postLogin, logout as postLogout, postCommand } from "./api";

interface HomeContextValue {
  ready: boolean;
  authenticated: boolean;
  authRequired: boolean;
  snapshot: HomeSnapshot | null;
  toast: string | null;
  pending: boolean;
  login: (password: string) => Promise<void>;
  logout: () => Promise<void>;
  send: (command: Command) => Promise<void>;
  dismissToast: () => void;
}

const HomeContext = createContext<HomeContextValue | null>(null);

export function HomeProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [authRequired, setAuthRequired] = useState(false);
  const [snapshot, setSnapshot] = useState<HomeSnapshot | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const loadHome = useCallback(async () => {
    const next = await fetchHome();
    setSnapshot(next);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchSession()
      .then(async (session) => {
        if (cancelled) return;
        setAuthRequired(session.authRequired);
        setAuthenticated(session.authenticated);
        if (session.authenticated) await loadHome();
      })
      .catch((error: unknown) => {
        if (!cancelled) setToast(error instanceof Error ? error.message : "The dashboard could not start.");
      })
      .finally(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [loadHome]);

  useEffect(() => {
    if (!authenticated) return;
    let socket: WebSocket | null = null;
    let stopped = false;
    let attempt = 0;
    let timer = 0;
    const connect = () => {
      const proto = window.location.protocol === "https:" ? "wss" : "ws";
      socket = new WebSocket(`${proto}//${window.location.host}/api/live`);
      socket.onmessage = (event) => {
        const message = JSON.parse(String(event.data)) as { type?: string; snapshot?: HomeSnapshot };
        if (message.type === "snapshot" && message.snapshot) setSnapshot(message.snapshot);
      };
      socket.onopen = () => {
        attempt = 0;
      };
      socket.onclose = () => {
        if (stopped) return;
        timer = window.setTimeout(connect, Math.min(10000, 500 * 2 ** attempt));
        attempt += 1;
      };
    };
    connect();
    const poll = window.setInterval(() => {
      void loadHome().catch(() => undefined);
    }, 5000);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      window.clearInterval(poll);
      socket?.close();
    };
  }, [authenticated, loadHome]);

  useEffect(() => {
    const alarm = snapshot?.entities.find((entity) => entity.domain === "alarm_control_panel");
    if (alarm?.state === "triggered") document.title = "Triggered · Home";
    else if (snapshot?.mode === "demo") document.title = "Home · Demo";
    else document.title = "Home";
  }, [snapshot]);

  const send = useCallback(async (command: Command) => {
    setPending(true);
    try {
      setSnapshot(await postCommand(command));
    } catch (error) {
      setToast(error instanceof Error ? error.message : "Command failed.");
    } finally {
      setPending(false);
    }
  }, []);

  const login = useCallback(
    async (password: string) => {
      await postLogin(password);
      setAuthenticated(true);
      await loadHome();
    },
    [loadHome],
  );

  const logout = useCallback(async () => {
    await postLogout();
    setAuthenticated(false);
    setSnapshot(null);
  }, []);

  const value = useMemo<HomeContextValue>(
    () => ({
      ready,
      authenticated,
      authRequired,
      snapshot,
      toast,
      pending,
      login,
      logout,
      send,
      dismissToast: () => setToast(null),
    }),
    [ready, authenticated, authRequired, snapshot, toast, pending, login, logout, send],
  );

  return <HomeContext.Provider value={value}>{children}</HomeContext.Provider>;
}

export function useHome(): HomeContextValue {
  const value = useContext(HomeContext);
  if (!value) throw new Error("useHome must be used inside HomeProvider.");
  return value;
}
