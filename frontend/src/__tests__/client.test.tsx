import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import App from "../App";
import { api } from "../api/client";
import seed from "../api/preview.json";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("uses the real command routes, guards and JSON bodies", async () => {
  const calls: [string, unknown][] = [];
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ "X-Dashboard": "1", "Content-Type": "application/json" });
    calls.push([path, JSON.parse(String(init.body))]);
    return Response.json({ ok: true, message: "Success" });
  });
  await api.controlMedia("media_player.den", { action: "pause" });
  await api.controlAppliance("washer", "resume", "543210", true);
  await api.controlDevice("switch.pump", { action: "turn_off" });
  await api.activateScene("scene.focus", "543210", true);
  expect(calls).toEqual([
    ["/api/media/media_player.den/control", { action: "pause" }],
    ["/api/appliances/washer/action", { action: "resume", pin: "543210", confirmed: true }],
    ["/api/devices/switch.pump/control", { action: "turn_off", pin: null, confirmed: false }],
    ["/api/scenes/scene.focus/activate", { pin: "543210", confirmed: true }],
  ]);
});

it("keeps private views and sockets closed until login and clears them on logout", async () => {
  let authorized = false;
  const close = vi.fn();
  const socket = vi.fn(
    class {
      close = close;
    },
  );
  vi.stubGlobal("WebSocket", socket);
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url === "/api/session") {
      expect(JSON.parse(String(init.body))).toEqual({ password: "a-private-password" });
      authorized = true;
    } else if (url === "/api/logout") {
      authorized = false;
      return Response.json({ ok: true });
    }
    return authorized ? Response.json({ ...seed, mode: "ha" }) : Response.json({}, { status: 401 });
  });
  render(<App />);
  const input = await screen.findByLabelText("Dashboard password");
  expect(socket).not.toHaveBeenCalled();
  expect(screen.queryByText("Living Room")).not.toBeInTheDocument();
  fireEvent.change(input, { target: { value: "a-private-password" } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  await screen.findByText("Living Room");
  await waitFor(() => expect(socket).toHaveBeenCalledOnce());
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  await screen.findByLabelText("Dashboard password");
  expect(screen.queryByText("Living Room")).not.toBeInTheDocument();
  expect(close).toHaveBeenCalledOnce();
});
