import type { Command, HomeSnapshot } from "../domain/types";

const headers = {
  "Content-Type": "application/json",
  "X-Dashboard-Request": "1",
};

export interface SessionInfo {
  authenticated: boolean;
  authRequired: boolean;
  mode?: "demo" | "live";
}

export async function fetchSession(): Promise<SessionInfo> {
  const response = await fetch("/api/session");
  if (!response.ok) throw new Error("The dashboard session could not be read.");
  return (await response.json()) as SessionInfo;
}

export async function login(password: string): Promise<void> {
  const response = await fetch("/api/login", {
    method: "POST",
    headers,
    body: JSON.stringify({ password }),
  });
  const body = (await response.json()) as { error?: string };
  if (!response.ok) throw new Error(body.error ?? "Wrong password.");
}

export async function logout(): Promise<void> {
  await fetch("/api/logout", { method: "POST", headers, body: "{}" });
}

export async function fetchHome(): Promise<HomeSnapshot> {
  const response = await fetch("/api/home");
  if (response.status === 401) throw new Error("Sign in required.");
  if (!response.ok) throw new Error("The house state could not be loaded.");
  return (await response.json()) as HomeSnapshot;
}

export async function postCommand(command: Command): Promise<HomeSnapshot> {
  const response = await fetch("/api/command", {
    method: "POST",
    headers,
    body: JSON.stringify({ command }),
  });
  const body = (await response.json()) as { error?: string; snapshot?: HomeSnapshot };
  if (!response.ok || !body.snapshot) throw new Error(body.error ?? "Command failed.");
  return body.snapshot;
}
