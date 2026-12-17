import { useEffect, useState } from "react";

export interface AppLocation {
  path: string;
  device: string | null;
  hash: string;
}

const listeners = new Set<() => void>();

function readLocation(): AppLocation {
  const url = new URL(window.location.href);
  return { path: url.pathname, device: url.searchParams.get("device"), hash: url.hash };
}

function notify(): void {
  for (const listener of listeners) listener();
}

export function navigate(to: string): void {
  const url = new URL(to, window.location.origin);
  window.history.pushState(null, "", `${url.pathname}${url.search}${url.hash}`);
  notify();
}

export function openDevice(id: string): void {
  const url = new URL(window.location.href);
  url.searchParams.set("device", id);
  window.history.pushState(null, "", `${url.pathname}${url.search}${url.hash}`);
  notify();
}

export function closeDevice(): void {
  const url = new URL(window.location.href);
  if (!url.searchParams.has("device")) return;
  url.searchParams.delete("device");
  window.history.pushState(null, "", `${url.pathname}${url.search}${url.hash}`);
  notify();
}

export function useLocation(): AppLocation {
  const [location, setLocation] = useState(readLocation);
  useEffect(() => {
    const update = () => setLocation(readLocation());
    listeners.add(update);
    window.addEventListener("popstate", update);
    return () => {
      listeners.delete(update);
      window.removeEventListener("popstate", update);
    };
  }, []);
  return location;
}
