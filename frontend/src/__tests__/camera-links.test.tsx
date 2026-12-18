import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { DashboardActions } from "../api/client";
import fixture from "../api/preview.json";
import { Connections, localHomeAssistant } from "../components/ui/Connections";
import { SecurityView } from "../components/views/SecurityView";
import type { DashboardSnapshot } from "../types/dashboard";

afterEach(cleanup);

function home() {
  const snapshot: DashboardSnapshot = JSON.parse(JSON.stringify(fixture));
  snapshot.mode = "ha";
  snapshot.host.ha_connected = true;
  snapshot.host.ha_local = true;
  snapshot.security.cameras = [
    {
      id: "camera.porch",
      name: "Porch Live View",
      room_id: "unassigned",
      status: "online",
      last_motion: null,
      last_event_summary: null,
      battery_pct: null,
      snapshot_source: "ring_recording",
      snapshot_url: "/api/cameras/camera.porch/snapshot",
      live_view_available: true,
    },
  ];
  return { snapshot, actions: {} as DashboardActions };
}

it("separates live view from recorded frames and never fetches media on render", () => {
  const props = home();
  const { rerender } = render(<SecurityView {...props} />);
  const link = screen.getByRole("link", { name: /Open Live View in Home Assistant for Porch/ });
  expect(link).toHaveAttribute("href", "http://127.0.0.1:8123/?more-info-entity-id=camera.porch");
  expect(link).toHaveAttribute("target", "_blank");
  expect(link).toHaveAttribute("rel", "noopener noreferrer");
  expect(screen.getByRole("button", { name: "View recorded frame" })).toBeInTheDocument();
  expect(document.querySelector("img, video, iframe")).toBeNull();
  props.snapshot.security.cameras[0].snapshot_url = null;
  rerender(<SecurityView {...props} />);
  expect(screen.queryByRole("button", { name: "View recorded frame" })).toBeNull();
  expect(screen.getByRole("link", { name: /Open Live View/ })).toBeInTheDocument();
});

it("isolates cookies by hostname and omits links for nonlocal and simulated homes", () => {
  const props = home();
  const { snapshot } = props;
  expect(localHomeAssistant(snapshot, "dashboard.example.org")).toBeNull();
  expect(localHomeAssistant(snapshot, "127.0.0.1")).toBe("http://localhost:8123");
  expect(localHomeAssistant(snapshot, "localhost")).toBe("http://127.0.0.1:8123");
  const renderLinks = () => (
    <>
      <SecurityView {...props} />
      <Connections {...props} onNavigate={() => {}} />
    </>
  );
  const { rerender } = render(renderLinks());
  expect(screen.getAllByRole("link")).toHaveLength(2);
  snapshot.host.ha_local = false;
  rerender(renderLinks());
  expect(screen.queryByRole("link")).toBeNull();
  snapshot.host.ha_local = true;
  snapshot.host.ha_connected = false;
  rerender(renderLinks());
  expect(screen.queryByRole("link")).toBeNull();
  snapshot.host.ha_connected = true;
  snapshot.mode = "demo";
  rerender(renderLinks());
  expect(screen.queryByRole("link")).toBeNull();
});

it.each([
  { id: "camera.porch&token=bad" },
  { id: "camera.porch_last_recording" },
  { id: "button.porch" },
  { live_view_available: false },
  { snapshot_source: "camera" },
  { status: "offline" },
])("omits the live link for invalid camera data %o", (override) => {
  const props = home();
  Object.assign(props.snapshot.security.cameras[0], override);
  render(<SecurityView {...props} />);
  expect(screen.queryByRole("link")).toBeNull();
});
