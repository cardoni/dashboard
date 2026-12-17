const TRUTHY = new Set(["1", "true", "yes", "on"]);

export function isTruthy(value: string | undefined): boolean {
  return TRUTHY.has((value ?? "").trim().toLowerCase());
}

export function isLoopbackHost(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  return normalized === "127.0.0.1" || normalized === "::1" || normalized === "localhost";
}

export function isPrivateHaUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host === "::1") return true;
  if (host.endsWith(".local") || host.endsWith(".localhost") || host.endsWith(".home.arpa")) return true;
  if (host.startsWith("fe80:")) return true;
  if (/^f[cd][0-9a-f]{0,2}:/.test(host)) return true;
  const match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!match) return false;
  const parts = match.slice(1).map((part) => Number(part));
  if (parts.some((part) => part > 255)) return false;
  const [a, b] = parts;
  if (a === 10 || a === 127) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 169 && b === 254) return true;
  return false;
}

export function haWebsocketUrl(raw: string): string {
  const url = new URL(raw);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = "/api/websocket";
  url.search = "";
  url.hash = "";
  url.username = "";
  url.password = "";
  return url.toString();
}

export interface AppEnv {
  demo: boolean;
  password: string | null;
  listenHost: string;
  port: number;
  haUrl: string | null;
  haToken: string | null;
  configPath: string | null;
}

function blank(value: string | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed.length > 0 ? trimmed : null;
}

export function parseAppEnv(env: NodeJS.ProcessEnv): { ok: true; value: AppEnv } | { ok: false; error: string } {
  const demo = isTruthy(env.DEMO);
  const password = blank(env.DASHBOARD_PASSWORD);
  const listenHost = blank(env.LISTEN_HOST) ?? "127.0.0.1";
  const portRaw = blank(env.PORT) ?? "8787";
  const port = Number(portRaw);
  const haUrl = blank(env.HA_URL);
  const haToken = blank(env.HA_TOKEN);
  const configPath = blank(env.DASHBOARD_CONFIG);

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { ok: false, error: "PORT must be an integer from 1 to 65535." };
  }
  if (demo && haToken) {
    return { ok: false, error: "DEMO=1 cannot be used with HA_TOKEN." };
  }
  if (demo && haUrl) {
    return { ok: false, error: "DEMO=1 cannot be used with HA_URL." };
  }
  if (!demo) {
    if (!haToken || !haUrl) {
      return { ok: false, error: "Live mode needs HA_URL and HA_TOKEN." };
    }
    if (!password) {
      return { ok: false, error: "Live mode needs DASHBOARD_PASSWORD." };
    }
    if (!isTruthy(env.ALLOW_NONPRIVATE_HA) && !isPrivateHaUrl(haUrl)) {
      return { ok: false, error: "HA_URL must be a private address." };
    }
  }
  if (!isLoopbackHost(listenHost)) {
    if (!isTruthy(env.ALLOW_NON_LOOPBACK)) {
      return { ok: false, error: "Refusing to listen on a non-loopback address without ALLOW_NON_LOOPBACK=1." };
    }
    if (!password) {
      return { ok: false, error: "A password is required when listening beyond loopback." };
    }
  }

  return {
    ok: true,
    value: { demo, password, listenHost, port, haUrl, haToken, configPath },
  };
}
