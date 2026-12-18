import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DashboardActions } from "../api/client";
import { AppliancesView } from "../components/views/AppliancesView";
import { DevicesView } from "../components/views/DevicesView";
import { LightsView } from "../components/views/LightsView";
import { MediaView } from "../components/views/MediaView";
import { SecurityView } from "../components/views/SecurityView";
import type { DashboardSnapshot, LightEntity } from "../types/dashboard";

// Generate every entity here. The live-mode views must never need actual home data in tests.
function privateHome(): DashboardSnapshot {
  const rooms = ["Atrium", "Studio", "Loft", "Library", "Gallery", "Laundry"].map((name) => ({
    id: name.toLowerCase(),
    name,
    floor: "Main",
    icon: "home",
    temperature_f: null,
    humidity_pct: null,
    occupancy: null,
    media_playing: false,
    lights_total: 9,
    lights_on: 2,
  }));
  const lights = rooms.flatMap((room) =>
    Array.from(
      { length: 9 },
      (_, i): LightEntity => ({
        id: `light.${room.id}_${i + 1}`,
        name: `${room.name} lamp ${i + 1}`,
        room_id: room.id,
        online: i !== 8,
        is_on: i < 2,
        brightness_pct: i < 2 ? 60 : 0,
        power_w: null,
        supports_dimming: i < 7,
        supports_color_temp: i < 3,
        supports_color: i === 0,
        min_kelvin: 2000,
        max_kelvin: 6500,
        rgb_color: i === 0 ? [56, 163, 255] : null,
        color_temp_k: i === 1 ? 2700 : null,
      }),
    ),
  );
  const scenes = rooms.flatMap((room) =>
    Array.from({ length: 12 }, (_, i) => ({
      id: `scene.${room.id}_${i + 1}`,
      room_id: room.id,
      name: `Mood ${i + 1}`,
      description: "",
      icon: "lamp",
      online: i !== 11,
    })),
  );

  return {
    generated_at: "2026-01-02T03:04:00Z",
    mode: "ha",
    home_name: "Sample home",
    rooms,
    lights,
    scenes,
    media_players: [],
    devices: [],
    recent_events: [],
    alerts: [],
    security: {
      alarm_entity_id: "",
      state: "unavailable",
      last_changed: null,
      changed_by: null,
      delay_seconds_remaining: 0,
      pin_required_for_disarm: true,
      sensors: [],
      ring_summaries: [],
      ring_summarizer_connected: false,
      cameras: [
        {
          id: "camera.ring_atrium",
          name: "Ring entry",
          room_id: "atrium",
          status: "online",
          last_motion: null,
          last_event_summary: null,
          battery_pct: 80,
          snapshot_url: "/api/cameras/camera.ring_atrium/snapshot",
        },
      ],
    },
    appliances: [
      {
        id: "washer",
        name: "LG washer",
        room_id: "laundry",
        appliance_type: "washer",
        status: "running",
        cycle_name: "Bedding",
        phase: "Rinse",
        phases: [],
        progress_pct: null,
        remaining_minutes: 11,
        door_open: null,
        power_w: null,
        completed_at: null,
        supported_actions: [],
      },
      {
        id: "dryer",
        name: "LG dryer",
        room_id: "laundry",
        appliance_type: "dryer",
        status: "done",
        cycle_name: "Delicates",
        phase: null,
        phases: [],
        progress_pct: 100,
        remaining_minutes: 0,
        door_open: false,
        power_w: 0,
        completed_at: "2026-01-02T03:03:00Z",
        supported_actions: ["acknowledge"],
      },
    ],
    climate: { thermostats: [], room_sensors: [], outdoor_temp_f: null, outdoor_condition: null },
    host: {
      hostname: "sample",
      platform: "macOS",
      cpu_pct: 2,
      memory_pct: 12,
      disk_pct: 13,
      uptime_seconds: 300,
      ha_connected: true,
      ha_mode: "ha",
      ha_latency_ms: 3,
      mesh_vpn_status: "local_only",
    },
    network: {
      isp_name: "",
      public_ip_masked: "",
      wan_online: null,
      supports_speedtest: false,
      download_mbps: null,
      upload_mbps: null,
      latency_ms: null,
      jitter_ms: null,
      packet_loss_pct: null,
      dns_blocked_pct: null,
      connected_clients: null,
      uptime_pct_24h: null,
      probes: [],
      latency_history: [],
      last_speedtest: null,
    },
  };
}

function controls() {
  const accepted = async () => ({ ok: true, message: "Accepted" });
  const actions = {
    controlAlarm: vi.fn(accepted),
    controlThermostat: vi.fn(accepted),
    controlLight: vi.fn(accepted),
    controlRoomLights: vi.fn(accepted),
    allLightsOff: vi.fn(accepted),
    activateScene: vi.fn(accepted),
    controlMedia: vi.fn(accepted),
    setMediaGroup: vi.fn(accepted),
    controlAppliance: vi.fn(accepted),
    controlDevice: vi.fn(accepted),
    runSpeedtest: vi.fn(accepted),
  } satisfies DashboardActions;
  return { snapshot: privateHome(), actions };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("Private home with 54 Hue fixtures and 72 room scenes", () => {
  it("isolates the selected room and reflects RGB only after the hub reports the change", async () => {
    const props = controls();
    const { rerender } = render(<LightsView {...props} />);
    expect(screen.getByText("12 of 48 lights on")).toBeInTheDocument();
    expect(screen.getByText("6 unavailable")).toBeInTheDocument();
    expect(screen.getAllByRole("switch")).toHaveLength(48);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "loft" } });
    expect(screen.getAllByRole("switch")).toHaveLength(8);
    expect(screen.queryByRole("switch", { name: "Loft lamp 9" })).toBeNull();
    expect(screen.queryByLabelText("Loft lamp 2 custom color")).toBeNull();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "lamp 1" } });
    expect(screen.getAllByRole("switch")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /lights off/i })).toBeNull();

    const mint = screen.getByRole("button", { name: "Loft lamp 1 · Mint" });
    expect(screen.getByRole("button", { name: "Loft lamp 1 · Ocean" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    fireEvent.click(mint);
    await waitFor(() => expect(mint).toBeEnabled());
    expect(props.actions.controlLight).toHaveBeenCalledExactlyOnceWith("light.loft_1", {
      is_on: true,
      rgb_color: [51, 232, 159],
    });
    expect(mint).toHaveAttribute("aria-pressed", "false");
    const snapshot = privateHome();
    const fixture = snapshot.lights.find((item) => item.id === "light.loft_1")!;
    fixture.rgb_color = [51, 232, 159];
    rerender(<LightsView snapshot={snapshot} actions={props.actions} />);
    expect(mint).toHaveAttribute("aria-pressed", "true");
    expect(screen.getAllByRole("switch")).toHaveLength(1);
    expect(props.actions.controlRoomLights).not.toHaveBeenCalled();
  });

  it("keeps same-named scenes distinct, closes a withdrawn approval and blocks stale commands", () => {
    const props = controls();
    const { rerender } = render(<LightsView {...props} initialRoomId="studio" />);
    expect(screen.getByText("Scenes · 12")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Next scenes" }));
    fireEvent.click(screen.getByRole("button", { name: "Mood 5 Studio" }));
    expect(screen.getByRole("dialog", { name: "Activate Mood 5 in Studio?" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Security PIN"), { target: { value: "123456" } });
    const snapshot = privateHome();
    snapshot.scenes.find((scene) => scene.id === "scene.studio_5")!.online = false;
    rerender(<LightsView snapshot={snapshot} actions={props.actions} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Mood 5 Unavailable" })).toBeDisabled();
    rerender(<LightsView {...props} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Mood 5 Studio" }));
    expect(screen.getByLabelText("Security PIN")).toHaveValue("");
    expect(props.actions.activateScene).not.toHaveBeenCalled();
  });

  it("separates offline fixtures from missing media and navigates without changing device state", () => {
    const props = controls();
    const navigate = vi.fn();
    const { rerender } = render(<DevicesView {...props} onNavigate={navigate} />);
    const alerts = within(screen.getByRole("region", { name: "Battery and connection alerts" }));
    expect(alerts.getAllByRole("listitem")).toHaveLength(6);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "offline" } });
    expect(screen.getAllByRole("button", { name: /lamp 9/i })).toHaveLength(6);
    fireEvent.click(screen.getByRole("button", { name: /Gallery lamp 9/ }));
    expect(navigate).toHaveBeenCalledWith("lights", "gallery");
    rerender(<MediaView {...props} />);
    expect(screen.getByText("No speakers connected")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    for (const action of Object.values(props.actions)) expect(action).not.toHaveBeenCalled();
  });

  it("shows only available ThinQ data and lets a completed load be acknowledged once", async () => {
    const props = controls();
    const { rerender } = render(<AppliancesView {...props} />);
    const washer = within(screen.getByRole("region", { name: "LG washer" }));
    expect(washer.getByText("11 min left")).toBeInTheDocument();
    expect(washer.getByText("Current phase · Rinse")).toBeInTheDocument();
    expect(washer.queryByRole("progressbar")).toBeNull();
    expect(washer.queryByText(/Door closed|0 W/)).toBeNull();
    expect(washer.queryByRole("button")).toBeNull();
    const dryer = within(screen.getByRole("region", { name: "LG dryer" }));
    expect(dryer.getByText("0 W")).toBeInTheDocument();
    fireEvent.click(dryer.getByRole("button", { name: /Acknowledge/ }));
    await waitFor(() => expect(dryer.getByRole("button")).toBeEnabled());
    expect(props.actions.controlAppliance).toHaveBeenCalledExactlyOnceWith("dryer", "acknowledge");
    const snapshot = privateHome();
    snapshot.appliances[1].supported_actions = [];
    rerender(<AppliancesView snapshot={snapshot} actions={props.actions} />);
    expect(dryer.queryByRole("button")).toBeNull();
    expect(dryer.getByRole("status")).toHaveTextContent("Cycle complete");
  });

  it("requires a fresh Ring preview request after access is withdrawn or the display times out", () => {
    vi.useFakeTimers();
    const props = controls();
    const { rerender } = render(<SecurityView {...props} />);
    expect(screen.queryByText("Alarm · Unavailable")).toBeNull();
    expect(screen.queryByRole("button", { name: /arm/i })).toBeNull();
    const show = () => fireEvent.click(screen.getByRole("button", { name: "View snapshot" }));
    show();
    const image = screen.getByAltText("Ring entry snapshot");
    expect(image.getAttribute("src")).toMatch(/^\/api\/cameras\/camera\.ring_atrium\/snapshot\?t=\d+$/);
    fireEvent.load(image);
    const snapshot = privateHome();
    snapshot.security.cameras[0].snapshot_url = null;
    rerender(<SecurityView snapshot={snapshot} actions={props.actions} />);
    expect(screen.queryByAltText("Ring entry snapshot")).toBeNull();
    rerender(<SecurityView {...props} />);
    expect(screen.queryByAltText("Ring entry snapshot")).toBeNull();
    show();
    fireEvent.load(screen.getByAltText("Ring entry snapshot"));
    act(() => vi.advanceTimersByTime(60_000));
    expect(screen.queryByAltText("Ring entry snapshot")).toBeNull();
    expect(props.actions.controlAlarm).not.toHaveBeenCalled();
  });
});
it("limits an overlapping Hue zone to its own members and hides broad room actions", async () => {
  const props = controls();
  const id = "zone:light.reading";
  props.snapshot.light_zones = [{ id, name: "Reading", light_ids: ["light.atrium_1", "light.studio_2"] }];
  render(<LightsView {...props} initialRoomId={id} />);
  expect(screen.getAllByRole("switch")).toHaveLength(2);
  expect(screen.queryByRole("button", { name: "All lights off" })).toBeNull();
  expect(screen.queryByRole("button", { name: /Turn Atrium lights/ })).toBeNull();
  const off = screen.getByRole("button", { name: "Zone off" });
  fireEvent.click(off);
  await waitFor(() => expect(off).toBeEnabled());
  expect(props.actions.controlRoomLights).toHaveBeenCalledExactlyOnceWith(id, false);
});

it("explains the physical LG interlock with no Start button until ready", async () => {
  const props = controls();
  const machine = {
    ...props.snapshot.appliances[0],
    status: "idle" as const,
    powered_off: true,
    remote_start_enabled: false,
    start_configured: true,
    supported_actions: [],
  };
  const snapshot = { ...props.snapshot, appliances: [machine] };
  const { rerender } = render(<AppliancesView snapshot={snapshot} actions={props.actions} />);
  expect(screen.getByText("Power off")).toBeInTheDocument();
  expect(screen.queryByText("Start cycle")).toBeNull();
  expect(screen.getByText(/enable Remote Start/)).toBeInTheDocument();
  rerender(
    <AppliancesView
      snapshot={{
        ...snapshot,
        appliances: [
          { ...machine, powered_off: false, remote_start_enabled: true, supported_actions: ["start"] },
        ],
      }}
      actions={props.actions}
    />,
  );
  fireEvent.click(screen.getByText("Start cycle"));
  expect(props.actions.controlAppliance).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Security PIN")).toBeVisible();
});
it("opens a selected camera without loading footage and searches all cameras on demand", () => {
  const props = controls();
  props.snapshot.security.cameras = Array.from({ length: 16 }, (_, i) => ({
    ...props.snapshot.security.cameras[0],
    id: "camera.lane_" + i,
    name: "Lane " + i + " Live View",
    snapshot_source: "ring_recording",
    snapshot_url: "/api/cameras/camera.lane_" + i + "/snapshot",
  }));
  render(<SecurityView {...props} initialCameraId="camera.lane_2" />);
  expect(screen.getByText("Lane 2")).toBeVisible();
  expect(screen.queryByText("Lane 8")).toBeNull();
  fireEvent.click(screen.getByText("Show all cameras"));
  const search = screen.getByRole("searchbox");
  fireEvent.change(search, { target: { value: "Lane 8" } });
  expect(screen.getByText("Lane 8")).toBeVisible();
  expect(screen.queryByText("Lane 2")).toBeNull();
  expect(screen.queryByRole("img")).toBeNull();
});
it("labels delayed Ring history without implying on-demand activity was motion", () => {
  const props = controls();
  Object.assign(props.snapshot.security.cameras[0], {
    last_activity: "2026-01-02T01:02:03Z",
    activity_kind: "on_demand",
    motion_feed_available: false,
  });
  props.snapshot.host.ha_connected = true;
  render(<SecurityView {...props} />);
  expect(screen.getByText(/Motion alerts are unavailable on 1 camera/)).toBeVisible();
  expect(screen.getByText(/Live view opened/)).toBeVisible();
  expect(screen.queryByText(/Last motion/)).toBeNull();
});
