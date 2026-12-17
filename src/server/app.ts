import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";
import { WebSocketServer, type WebSocket } from "ws";
import { parseDashboardConfig } from "../domain/config.js";
import { commandToHaCalls, validateCommand } from "../domain/commands.js";
import { advanceDemo, applyDemoCommand, prepareDemo } from "../domain/demo.js";
import { buildSnapshot } from "../domain/snapshot.js";
import { redact } from "../domain/redact.js";
import type { AppEnv } from "../domain/network.js";
import type { DashboardConfig, HomeSnapshot, RawEntity, RawHome } from "../domain/types.js";
import { RateLimit, Sessions, passwordsMatch, readCookie } from "./auth.js";
import { HaConnection } from "./ha.js";

const COOKIE = "dashboard_session";
const HEADER = "x-dashboard-request";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".map": "application/json",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
};

export interface RunningServer {
  url: string;
  port: number;
  close: () => Promise<void>;
}

export function projectRoot(): string {
  const bundled = join(dirname(fileURLToPath(import.meta.url)), "..");
  const candidates = [process.cwd(), bundled];
  for (const candidate of candidates) {
    if (existsSync(join(candidate, "fixtures", "demo-home.json"))) return candidate;
  }
  return process.cwd();
}

export function resolveConfigPath(root: string, explicit: string | null): string {
  if (explicit) return resolve(explicit);
  const local = join(root, "dashboard.yaml");
  if (existsSync(local)) return local;
  return join(root, "dashboard.example.yaml");
}

export function loadConfigFile(path: string): DashboardConfig {
  return parseDashboardConfig(parseYaml(readFileSync(path, "utf8")));
}

export function loadDemoHome(root: string): RawHome {
  const parsed = JSON.parse(readFileSync(join(root, "fixtures", "demo-home.json"), "utf8")) as RawHome;
  if (!Array.isArray(parsed.floors) || !Array.isArray(parsed.areas) || !Array.isArray(parsed.entities)) {
    throw new Error("Demo home fixture is invalid.");
  }
  return parsed;
}

function clientDir(root: string): string | null {
  const candidates = [join(root, "dist", "client"), join(dirname(fileURLToPath(import.meta.url)), "client")];
  return candidates.find((candidate) => existsSync(join(candidate, "index.html"))) ?? null;
}

function securityHeaders(): Record<string, string> {
  return {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy":
      "default-src 'self'; img-src 'self' data:; style-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  };
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    ...securityHeaders(),
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": Buffer.byteLength(payload),
  });
  res.end(payload);
}

function sendText(res: ServerResponse, status: number, body: string, type = "text/plain; charset=utf-8"): void {
  res.writeHead(status, { ...securityHeaders(), "Content-Type": type, "Cache-Control": "no-store" });
  res.end(body);
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > 32_000) throw new Error("Request is too large.");
    chunks.push(buffer);
  }
  if (chunks.length === 0) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function escapeXml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => {
    const map: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" };
    return map[char] ?? char;
  });
}

function demoArt(entity: RawEntity): string {
  const album = String(entity.attributes.media_album_name ?? entity.name).slice(0, 40);
  const initials = album
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0] ?? "")
    .join("")
    .toUpperCase();
  const palette = ["#243026", "#2c261c", "#1c2830", "#302028", "#2a2a24"];
  const fill = palette[album.length % palette.length] ?? palette[0];
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" viewBox="0 0 640 640">
  <rect width="640" height="640" fill="${fill}"/>
  <circle cx="320" cy="320" r="108" fill="none" stroke="#e0a45a" stroke-width="12"/>
  <text x="320" y="344" text-anchor="middle" fill="#e7e4d8" font-family="Georgia, serif" font-size="84">${escapeXml(initials)}</text>
</svg>`;
}

export interface DashboardServer {
  server: Server;
  close: () => Promise<void>;
}

export function createDashboardServer(env: AppEnv, options?: { clock?: boolean; root?: string }): DashboardServer {
  const root = options?.root ?? projectRoot();
  const config = loadConfigFile(resolveConfigPath(root, env.configPath));
  let home: RawHome = env.demo ? prepareDemo(loadDemoHome(root), new Date()) : { floors: [], areas: [], entities: [] };
  let connected = env.demo;
  const mode = env.demo ? "demo" : "live";
  const sessions = new Sessions();
  const loginLimit = new RateLimit(8, 10 * 60 * 1000);
  const commandLimit = new RateLimit(40, 10 * 1000);
  const authRequired = Boolean(env.password);
  const sockets = new Set<WebSocket>();
  const ui = clientDir(root);

  const snapshot = (): HomeSnapshot => buildSnapshot(home, config, { mode, connected, now: new Date() });
  const broadcast = () => {
    const payload = JSON.stringify({ type: "snapshot", snapshot: snapshot() });
    for (const socket of sockets) {
      if (socket.readyState === socket.OPEN) socket.send(payload);
    }
  };

  let ha: HaConnection | null = null;
  if (!env.demo && env.haUrl && env.haToken) {
    ha = new HaConnection({
      url: env.haUrl,
      token: env.haToken,
      onHome: (next) => {
        home = next;
        broadcast();
      },
      onConnected: (value) => {
        connected = value;
        broadcast();
      },
      log: (message) => console.log(message),
    });
    ha.start();
  }

  const clock =
    env.demo && options?.clock !== false
      ? setInterval(() => {
          const advanced = advanceDemo(home, new Date());
          if (!advanced.changed) return;
          home = advanced.home;
          broadcast();
        }, 1000)
      : null;
  clock?.unref();

  async function perform(input: unknown): Promise<{ ok: true } | { ok: false; error: string }> {
    const parsed = validateCommand(home, config, input);
    if (!parsed.ok) return parsed;
    console.log(JSON.stringify({ event: "command", command: redact(parsed.command) }));
    if (env.demo) {
      const applied = applyDemoCommand(home, parsed.command, new Date());
      if (applied.error) return { ok: false, error: applied.error };
      home = applied.home;
      return { ok: true };
    }
    if (!ha) return { ok: false, error: "Home Assistant is disconnected." };
    try {
      for (const call of commandToHaCalls(parsed.command, home, config)) {
        await ha.callService(call.domain, call.service, call.data, call.target);
      }
      return { ok: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Home Assistant rejected the command.";
      return { ok: false, error: message };
    }
  }

  function authorized(req: IncomingMessage): boolean {
    if (!authRequired) return true;
    return sessions.has(readCookie(req.headers.cookie, COOKIE));
  }

  function clientKey(req: IncomingMessage): string {
    return req.socket.remoteAddress ?? "local";
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const path = url.pathname;

    if (req.method === "GET" && path === "/api/health") {
      sendJson(res, 200, { ok: true, mode, authRequired });
      return;
    }
    if (req.method === "GET" && path === "/api/session") {
      sendJson(res, 200, { authenticated: authorized(req), authRequired, mode });
      return;
    }
    if (req.method === "POST" && path === "/api/login") {
      if (!headerOk(req) || !originOk(req)) return sendText(res, 403, "Forbidden");
      if (!authRequired) return sendJson(res, 200, { authenticated: true });
      if (!loginLimit.allow(clientKey(req))) return sendJson(res, 429, { error: "Too many attempts." });
      const body = (await readJson(req)) as { password?: unknown };
      const password = typeof body.password === "string" ? body.password.slice(0, 200) : "";
      if (!env.password || !passwordsMatch(password, env.password)) {
        return sendJson(res, 401, { error: "Wrong password." });
      }
      const id = sessions.create();
      res.setHeader("Set-Cookie", `${COOKIE}=${id}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000`);
      sendJson(res, 200, { authenticated: true });
      return;
    }
    if (req.method === "POST" && path === "/api/logout") {
      if (!headerOk(req) || !originOk(req)) return sendText(res, 403, "Forbidden");
      sessions.delete(readCookie(req.headers.cookie, COOKIE));
      res.setHeader("Set-Cookie", `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
      sendJson(res, 200, { authenticated: false });
      return;
    }

    const media = path.match(/^\/api\/media\/([a-z0-9_]+\.[a-z0-9_]+)$/);
    if (req.method === "GET" && media) {
      if (!authorized(req)) return sendJson(res, 401, { error: "Sign in required." });
      const entity = home.entities.find((item) => item.id === media[1]);
      if (!entity || typeof entity.attributes.entity_picture !== "string" || !entity.attributes.entity_picture) {
        return sendText(res, 404, "Not found");
      }
      if (env.demo || entity.attributes.entity_picture === "demo") {
        const svg = demoArt(entity);
        res.writeHead(200, {
          ...securityHeaders(),
          "Content-Type": "image/svg+xml",
          "Cache-Control": "no-store",
        });
        res.end(svg);
        return;
      }
      await proxyPicture(res, env, entity.attributes.entity_picture);
      return;
    }

    if (path === "/api/home" || path === "/api/command") {
      if (!authorized(req)) return sendJson(res, 401, { error: "Sign in required." });
    }
    if (req.method === "GET" && path === "/api/home") {
      sendJson(res, 200, snapshot());
      return;
    }
    if (req.method === "POST" && path === "/api/command") {
      if (!headerOk(req) || !originOk(req)) return sendText(res, 403, "Forbidden");
      if (!commandLimit.allow(readCookie(req.headers.cookie, COOKIE) ?? clientKey(req))) {
        return sendJson(res, 429, { error: "Too many commands." });
      }
      const body = (await readJson(req)) as { command?: unknown };
      const result = await perform(body.command);
      if (!result.ok) return sendJson(res, 400, result);
      broadcast();
      sendJson(res, 200, { ok: true, snapshot: snapshot() });
      return;
    }
    if (path.startsWith("/api/")) return sendJson(res, 404, { error: "Not found." });
    serveStatic(req, res, ui, path);
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      const message = error instanceof SyntaxError ? "Invalid JSON." : "The dashboard could not complete that request.";
      if (!res.headersSent) sendJson(res, 400, { error: message });
      else res.end();
    });
  });

  const wss = new WebSocketServer({ noServer: true });
  server.on("upgrade", (req, socket, head) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname !== "/api/live") {
      socket.destroy();
      return;
    }
    if (!authorized(req) || !originOk(req)) {
      socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      sockets.add(ws);
      ws.send(JSON.stringify({ type: "snapshot", snapshot: snapshot() }));
      ws.on("message", async (data) => {
        let message: { type?: string; id?: string; command?: unknown };
        try {
          message = JSON.parse(data.toString()) as typeof message;
        } catch {
          return;
        }
        if (message.type !== "command") return;
        const key = readCookie(req.headers.cookie, COOKIE) ?? req.socket.remoteAddress ?? "local";
        if (!commandLimit.allow(key)) {
          ws.send(JSON.stringify({ type: "command_result", id: message.id ?? "", ok: false, error: "Too many commands." }));
          return;
        }
        const result = await perform(message.command);
        if (result.ok) broadcast();
        ws.send(JSON.stringify({ type: "command_result", id: message.id ?? "", ...result }));
      });
      ws.on("close", () => sockets.delete(ws));
    });
  });

  return {
    server,
    close: async () => {
      if (clock) clearInterval(clock);
      ha?.stop();
      for (const socket of sockets) socket.close();
      wss.close();
      if (!server.listening) return;
      await new Promise<void>((resolveClose, rejectClose) => {
        server.close((error) => (error ? rejectClose(error) : resolveClose()));
      });
    },
  };
}

export async function startServer(env: AppEnv, options?: { clock?: boolean; root?: string }): Promise<RunningServer> {
  const { server, close } = createDashboardServer(env, options);

  await new Promise<void>((resolveListen, reject) => {
    server.once("error", reject);
    server.listen(env.port, env.listenHost, () => resolveListen());
  });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : env.port;
  const host = env.listenHost === "::1" ? "[::1]" : env.listenHost;

  return {
    url: `http://${host}:${port}`,
    port,
    close,
  };
}

function headerOk(req: IncomingMessage): boolean {
  return req.headers[HEADER] === "1";
}

function originOk(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  const rawHost = req.headers["x-forwarded-host"] ?? req.headers.host;
  const host = Array.isArray(rawHost) ? rawHost[0] : rawHost;
  if (!origin || !host) return !origin;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function serveStatic(req: IncomingMessage, res: ServerResponse, ui: string | null, pathname: string): void {
  if (!ui) {
    sendText(res, 503, "Dashboard UI is not built. Run npm run build.");
    return;
  }
  const relative = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const file = normalize(join(ui, relative));
  const rootPrefix = ui.endsWith(sep) ? ui : ui + sep;
  if (file !== ui && !file.startsWith(rootPrefix)) {
    sendText(res, 404, "Not found");
    return;
  }
  if (existsSync(file) && statSync(file).isFile()) {
    const ext = extname(file);
    const cache = ext === ".html" ? "no-cache" : "public, max-age=31536000, immutable";
    res.writeHead(req.method === "HEAD" ? 200 : 200, {
      ...securityHeaders(),
      "Content-Type": MIME[ext] ?? "application/octet-stream",
      "Cache-Control": cache,
    });
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    createReadStream(file).pipe(res);
    return;
  }
  if (extname(pathname)) {
    sendText(res, 404, "Not found");
    return;
  }
  res.writeHead(200, {
    ...securityHeaders(),
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-cache",
  });
  createReadStream(join(ui, "index.html")).pipe(res);
}

async function proxyPicture(res: ServerResponse, env: AppEnv, picture: string): Promise<void> {
  if (!env.haUrl || !env.haToken) {
    sendText(res, 404, "Not found");
    return;
  }
  let target: URL;
  try {
    target = picture.startsWith("/") ? new URL(picture, env.haUrl) : new URL(picture);
  } catch {
    sendText(res, 404, "Not found");
    return;
  }
  if (target.origin !== new URL(env.haUrl).origin) {
    sendText(res, 404, "Not found");
    return;
  }
  const response = await fetch(target, {
    headers: { Authorization: `Bearer ${env.haToken}` },
    redirect: "manual",
  });
  const type = response.headers.get("content-type") ?? "";
  if (!response.ok || !type.startsWith("image/")) {
    sendText(res, 404, "Not found");
    return;
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > 2_000_000) {
    sendText(res, 404, "Not found");
    return;
  }
  res.writeHead(200, { ...securityHeaders(), "Content-Type": type, "Cache-Control": "no-store" });
  res.end(bytes);
}
