import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import type { DashboardActions } from "../api/client";
import { AppliancesView } from "../components/views/AppliancesView";
import { ClimateView } from "../components/views/ClimateView";
import { DevicesView } from "../components/views/DevicesView";
import { LightsView } from "../components/views/LightsView";
import { MediaView } from "../components/views/MediaView";
import { NetworkView } from "../components/views/NetworkView";
import { SecurityView } from "../components/views/SecurityView";
import type { DashboardSnapshot } from "../types/dashboard";

function createMockSnapshot(): DashboardSnapshot {
  const now = new Date().toISOString();
  return {
    generated_at: now,
    mode: "demo",
    home_name: "Cardoni Home",
    rooms: [
      {
        id: "living_room",
        name: "Living Room",
        floor: "Main Floor",
        icon: "sofa",
        temperature_f: 71,
        humidity_pct: 44,
        lights_on: 1,
        lights_total: 2,
        occupancy: true,
        media_playing: true,
      },
      {
        id: "kitchen",
        name: "Kitchen",
        floor: "Main Floor",
        icon: "utensils",
        temperature_f: 72,
        humidity_pct: 46,
        lights_on: 0,
        lights_total: 1,
        occupancy: false,
        media_playing: false,
      },
      {
        id: "laundry",
        name: "Laundry Room",
        floor: "Main Floor",
        icon: "shirt",
        temperature_f: 70,
        humidity_pct: 52,
        lights_on: 0,
        lights_total: 1,
        occupancy: false,
        media_playing: false,
      },
      {
        id: "patio",
        name: "Back Patio",
        floor: "Outdoor",
        icon: "home",
        temperature_f: 65,
        humidity_pct: 50,
        lights_on: 0,
        lights_total: 0,
        occupancy: false,
        media_playing: false,
      },
    ],
    security: {
      alarm_entity_id: "alarm_control_panel.ring_alarm",
      state: "armed_home",
      delay_seconds_remaining: 0,
      changed_by: "Greg",
      last_changed: now,
      pin_required_for_disarm: true,
      sensors: [
        {
          id: "sensor_front_door",
          name: "Front Door Contact",
          room_id: "living_room",
          sensor_type: "contact",
          state: "closed",
          battery_pct: 88,
          last_changed: now,
        },
        {
          id: "sensor_patio_door",
          name: "Back Patio Sensor",
          room_id: "patio",
          sensor_type: "contact",
          state: "closed",
          battery_pct: 12,
          last_changed: now,
        },
      ],
      cameras: [
        {
          id: "cam_front",
          name: "Front Doorbell",
          room_id: "living_room",
          status: "online",
          last_motion: now,
          last_event_summary: "Package delivered at front porch.",
          snapshot_url: null,
          battery_pct: 79,
        },
      ],
      ring_summaries: [
        {
          id: "sum_1",
          camera: "Front Doorbell",
          timestamp: now,
          summary: "Courier placed a parcel near the front door.",
          severity: "info",
        },
      ],
      ring_summarizer_connected: true,
    },
    climate: {
      thermostats: [
        {
          id: "climate_main",
          name: "Main Thermostat",
          room_id: "living_room",
          current_temp_f: 71,
          target_temp_f: 70,
          target_temp_low_f: 68,
          target_temp_high_f: 74,
          humidity_pct: 45,
          hvac_mode: "heat_cool",
          hvac_action: "idle",
          preset_mode: "home",
          fan_mode: "auto",
          min_temp_f: 55,
          max_temp_f: 85,
          history_24h: [
            { timestamp: now, value: 70 },
            { timestamp: now, value: 71 },
          ],
        },
      ],
      room_sensors: [
        {
          id: "rs_living",
          room_id: "living_room",
          room_name: "Living Room",
          temperature_f: 71,
          humidity_pct: 44,
          history_24h: [],
        },
      ],
      outdoor_temp_f: 64,
      outdoor_condition: "Clear",
    },
    lights: [
      {
        id: "light_living_main",
        name: "Living Room Lamp",
        room_id: "living_room",
        is_on: true,
        brightness_pct: 75,
        color_temp_k: 3000,
        min_kelvin: 2200,
        max_kelvin: 6500,
        supports_dimming: true,
        supports_color_temp: true,
        power_w: 11,
      },
      {
        id: "light_kitchen_island",
        name: "Kitchen Island",
        room_id: "kitchen",
        is_on: false,
        brightness_pct: 0,
        color_temp_k: 3200,
        min_kelvin: 2200,
        max_kelvin: 6500,
        supports_dimming: true,
        supports_color_temp: true,
        power_w: 0,
      },
    ],
    scenes: [
      {
        id: "scene_evening",
        name: "Evening Relax",
        icon: "moon",
        room_id: null,
        description: "Warm dimmed lights across main floor",
      },
    ],
    media_players: [
      {
        id: "media_living",
        name: "Living Room Sonos",
        room_id: "living_room",
        state: "playing",
        volume_pct: 42,
        is_muted: false,
        media_title: "Midnight City",
        media_artist: "M83",
        media_album: "Hurry Up, We're Dreaming",
        media_artwork_url: null,
        media_duration_s: 243,
        media_position_s: 90,
        source: "Spotify",
        source_list: ["Spotify", "AirPlay"],
        group_leader_id: "media_living",
        group_members: ["media_living", "media_kitchen"],
        supports_grouping: true,
        ecosystem: "sonos",
      },
      {
        id: "media_kitchen",
        name: "Kitchen Sonos",
        room_id: "kitchen",
        state: "playing",
        volume_pct: 35,
        is_muted: false,
        media_title: "Midnight City",
        media_artist: "M83",
        media_album: "Hurry Up, We're Dreaming",
        media_artwork_url: null,
        media_duration_s: 243,
        media_position_s: 90,
        source: "Spotify",
        source_list: ["Spotify", "AirPlay"],
        group_leader_id: "media_living",
        group_members: ["media_living", "media_kitchen"],
        supports_grouping: true,
        ecosystem: "sonos",
      },
      {
        id: "media_patio",
        name: "Patio Sonos",
        room_id: "patio",
        state: "idle",
        volume_pct: 25,
        is_muted: false,
        media_title: null,
        media_artist: null,
        media_album: null,
        media_artwork_url: null,
        media_duration_s: null,
        media_position_s: null,
        source: null,
        source_list: ["Spotify", "AirPlay"],
        group_leader_id: null,
        group_members: [],
        supports_grouping: true,
        ecosystem: "sonos",
      },
    ],
    appliances: [
      {
        id: "washer_1",
        name: "Smart Washer",
        appliance_type: "washer",
        room_id: "laundry",
        status: "running",
        cycle_name: "Normal Cold",
        phase: "Rinse",
        phases: ["Fill", "Wash", "Rinse", "Spin"],
        progress_pct: 68,
        remaining_minutes: 14,
        door_open: false,
        power_w: 420,
        completed_at: null,
      },
      {
        id: "dryer_1",
        name: "Smart Dryer",
        appliance_type: "dryer",
        room_id: "laundry",
        status: "done",
        cycle_name: "Delicates",
        phase: "Done",
        phases: ["Heat", "Tumble", "Cool Down", "Done"],
        progress_pct: 100,
        remaining_minutes: 0,
        door_open: false,
        power_w: 2.5,
        completed_at: now,
      },
    ],
    network: {
      wan_online: true,
      isp_name: "Spectrum Fiber",
      public_ip_masked: "72.14.xxx.xxx",
      download_mbps: 940,
      upload_mbps: 420,
      latency_ms: 14,
      jitter_ms: 2.1,
      packet_loss_pct: 0,
      dns_blocked_pct: 18.4,
      connected_clients: 34,
      uptime_pct_24h: 99.98,
      probes: [
        {
          name: "Cloudflare",
          host: "1.1.1.1",
          latency_ms: 12,
          packet_loss_pct: 0,
          online: true,
        },
      ],
      latency_history: [
        { timestamp: now, value: 13 },
        { timestamp: now, value: 14 },
      ],
      last_speedtest: now,
    },
    host: {
      hostname: "cardoni-pi",
      platform: "Linux",
      cpu_pct: 18,
      memory_pct: 41,
      disk_pct: 32,
      uptime_seconds: 86400,
      ha_connected: true,
      ha_mode: "demo",
      ha_latency_ms: 11,
      mesh_vpn_status: "connected",
    },
    devices: [
      {
        id: "lock_front",
        name: "Front Door Lock",
        room_id: "living_room",
        category: "lock",
        state: "locked",
        requires_confirm: true,
        battery_pct: 15,
        online: true,
        power_w: null,
        last_seen: now,
      },
      {
        id: "plug_garage",
        name: "Garage Side Plug",
        room_id: "patio",
        category: "plug",
        state: "unavailable",
        requires_confirm: false,
        battery_pct: null,
        online: false,
        power_w: null,
        last_seen: now,
      },
      {
        id: "plug_living",
        name: "Living Room Media Plug",
        room_id: "living_room",
        category: "plug",
        state: "on",
        requires_confirm: false,
        battery_pct: 95,
        online: true,
        power_w: 48.2,
        last_seen: now,
      },
    ],
    alerts: [
      {
        id: "alert_dryer",
        severity: "info",
        domain: "appliances",
        title: "Dryer Cycle Complete",
        message: "Smart Dryer finished Delicates and is ready to unload.",
      },
      {
        id: "alert_battery",
        severity: "warning",
        domain: "devices",
        title: "Low Battery Detected",
        message: "Front Door Lock battery is down to 15%.",
      },
    ],
    recent_events: [
      {
        id: "ev_1",
        timestamp: now,
        domain: "security",
        severity: "info",
        title: "Alarm Armed Home",
        detail: "Perimeter sensors active.",
        actor: "Greg",
      },
    ],
  };
}

function createMockActions(): DashboardActions {
  const okResult = async () => ({ ok: true, message: "OK" });
  return {
    controlAlarm: vi.fn(okResult),
    controlThermostat: vi.fn(okResult),
    controlLight: vi.fn(okResult),
    controlRoomLights: vi.fn(okResult),
    allLightsOff: vi.fn(okResult),
    activateScene: vi.fn(okResult),
    controlMedia: vi.fn(okResult),
    setMediaGroup: vi.fn(okResult),
    controlAppliance: vi.fn(okResult),
    controlDevice: vi.fn(okResult),
    runSpeedtest: vi.fn(okResult),
  };
}

class MockWebSocket {
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  close = vi.fn();
  send = vi.fn();
  constructor(_url: string) {}
}

describe("Cardoni Home Dashboard Frontend", () => {
  beforeEach(() => {
    vi.stubGlobal("WebSocket", MockWebSocket);
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("App renders the home overview with mocked /api/snapshot data (rooms, status chips, alerts)", async () => {
    const snapshot = createMockSnapshot();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/snapshot")) {
        return new Response(JSON.stringify(snapshot), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ ok: true, message: "OK" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<App />);

    // Wait for snapshot to load and rooms section to appear
    const roomsSection = await screen.findByRole("region", {
      name: /Rooms by Floor/i,
    });
    expect(within(roomsSection).getByText("Living Room")).toBeInTheDocument();
    expect(within(roomsSection).getByText("Kitchen")).toBeInTheDocument();
    expect(within(roomsSection).getByText("Laundry Room")).toBeInTheDocument();

    // Verify status chips in top bar
    const statusNav = screen.getByRole("navigation", {
      name: /Quick home status/i,
    });
    expect(within(statusNav).getByText("Armed Home")).toBeInTheDocument();
    expect(within(statusNav).getByText("1/2 Lights")).toBeInTheDocument();
    expect(within(statusNav).getByText("WAN 14ms")).toBeInTheDocument();
    expect(within(statusNav).getByText("3 Alerts")).toBeInTheDocument();

    // Verify Active Alerts banner
    const alertsSection = screen.getByRole("region", {
      name: /Active Alerts/i,
    });
    expect(within(alertsSection).getByText("Dryer Cycle Complete")).toBeInTheDocument();
    expect(within(alertsSection).getByText("Low Battery Detected")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/snapshot", expect.objectContaining({ method: "GET" }));
  });

  it("SecurityView opens the PIN/confirmation modal when clicking Disarm and dispatches controlAlarm('disarm', { pin, confirmed: true })", async () => {
    const snapshot = createMockSnapshot();
    const actions = createMockActions();

    render(<SecurityView snapshot={snapshot} actions={actions} />);

    const disarmBtn = screen.getByRole("button", { name: /^Disarm$/i });
    fireEvent.click(disarmBtn);

    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("Disarm Ring Alarm")).toBeInTheDocument();

    // Enter 4-digit PIN via numeric keypad
    fireEvent.click(within(dialog).getByRole("button", { name: "1" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "2" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "3" }));
    fireEvent.click(within(dialog).getByRole("button", { name: "4" }));

    const confirmBtn = within(dialog).getByRole("button", {
      name: /Disarm System/i,
    });
    expect(confirmBtn).not.toBeDisabled();
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(actions.controlAlarm).toHaveBeenCalledWith("disarm", {
        pin: "1234",
        confirmed: true,
      });
    });
  });

  it("MediaView renders the Multi-Room Speaker Grouping matrix and calls setMediaGroup when applying a speaker group", async () => {
    const snapshot = createMockSnapshot();
    const actions = createMockActions();

    render(<MediaView snapshot={snapshot} actions={actions} />);

    expect(screen.getByRole("heading", { name: "Speaker groups" })).toBeInTheDocument();

    // Toggle Patio Sonos checkbox to add it alongside Kitchen Sonos under Living Room Sonos leader
    const patioCheckbox = screen.getByRole("checkbox", { name: /Patio Sonos/i });
    expect(patioCheckbox).toHaveAttribute("aria-checked", "false");
    fireEvent.click(patioCheckbox);
    expect(patioCheckbox).toHaveAttribute("aria-checked", "true");

    const applyButton = screen.getByRole("button", {
      name: /Apply Speaker Group/i,
    });
    fireEvent.click(applyButton);

    await waitFor(() => {
      expect(actions.setMediaGroup).toHaveBeenCalledWith("media_living", [
        "media_living",
        "media_kitchen",
        "media_patio",
      ]);
    });
  });

  it("AppliancesView renders Washer progress/phase and Dryer completion banner", async () => {
    const snapshot = createMockSnapshot();
    const actions = createMockActions();

    render(<AppliancesView snapshot={snapshot} actions={actions} />);

    // Washer progress & phase
    expect(screen.getByText("Smart Washer")).toBeInTheDocument();
    expect(screen.getByText("68%")).toBeInTheDocument();
    expect(screen.getByText("14 min left")).toBeInTheDocument();
    expect(screen.getByText("Current phase · Rinse")).toBeInTheDocument();
    expect(screen.getByText("Fill")).toBeInTheDocument();
    expect(screen.getByText("Wash")).toBeInTheDocument();
    expect(screen.getByText("Spin")).toBeInTheDocument();

    // Dryer completion banner & acknowledge action
    expect(screen.getByText("Smart Dryer")).toBeInTheDocument();
    expect(screen.getByText("Cycle complete · Ready to unload")).toBeInTheDocument();
    const ackBtn = screen.getByRole("button", {
      name: /Cycle Complete — Acknowledge/i,
    });
    expect(ackBtn).toBeInTheDocument();

    fireEvent.click(ackBtn);
    await waitFor(() => {
      expect(actions.controlAppliance).toHaveBeenCalledWith("dryer_1", "acknowledge");
    });
  });

  it("DevicesView surfaces low-battery/offline devices in the Watchdog panel", () => {
    const snapshot = createMockSnapshot();
    const actions = createMockActions();

    render(<DevicesView snapshot={snapshot} actions={actions} />);

    const watchdogScope = within(screen.getByRole("region", { name: "Battery and connection alerts" }));
    expect(watchdogScope.getByRole("heading", { name: "Needs attention" })).toBeInTheDocument();

    // Offline IoT device
    expect(watchdogScope.getByText("Garage Side Plug")).toBeInTheDocument();
    expect(watchdogScope.getByText(/Offline \/ Unavailable/i)).toBeInTheDocument();

    // Low-battery IoT device
    expect(watchdogScope.getByText("Front Door Lock")).toBeInTheDocument();
    expect(watchdogScope.getByText(/Low battery \(15%\)/i)).toBeInTheDocument();

    // Low-battery security sensor
    expect(watchdogScope.getByText("Back Patio Sensor")).toBeInTheDocument();
    expect(watchdogScope.getByText(/Low battery \(12%\)/i)).toBeInTheDocument();

    // Healthy device should NOT be surfaced in Watchdog panel
    expect(watchdogScope.queryByText("Living Room Media Plug")).not.toBeInTheDocument();
  });
});

describe("Live device controls", () => {
  function home() {
    const snapshot = createMockSnapshot();
    snapshot.mode = "ha";
    snapshot.host.ha_mode = "ha";
    return { snapshot, actions: createMockActions() };
  }

  function confirm(name: string) {
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByLabelText("Security PIN"), { target: { value: "285194" } });
    fireEvent.click(dialog.getByRole("button", { name }));
  }

  afterEach(cleanup);

  it("loads a private snapshot only on request, handles failure, hides on page exit and rejects other URLs", () => {
    const { snapshot, actions } = home();
    snapshot.security.state = "unavailable";
    const camera = snapshot.security.cameras[0];
    camera.id = "camera.front";
    camera.snapshot_url = "/api/cameras/camera.front/snapshot";
    const { rerender } = render(<SecurityView snapshot={snapshot} actions={actions} />);
    expect(screen.queryByRole("button", { name: /arm/i })).toBeNull();
    expect(document.querySelector("img")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "View snapshot" }));
    const img = screen.getByAltText("Front Doorbell snapshot");
    expect(img.getAttribute("src")).toMatch(/^\/api\/cameras\/camera\.front\/snapshot\?t=/);
    fireEvent.error(img);
    expect(screen.getByRole("alert")).toHaveTextContent("Snapshot unavailable");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    fireEvent.load(screen.getByAltText("Front Doorbell snapshot"));
    expect(screen.getByRole("img")).toHaveAttribute("referrerpolicy", "no-referrer");
    fireEvent(window, new Event("pagehide"));
    expect(document.querySelector("img")).toBeNull();
    camera.snapshot_url = "https://example.org/image";
    rerender(<SecurityView snapshot={snapshot} actions={actions} />);
    expect(screen.queryByRole("button", { name: "View snapshot" })).toBeNull();
    expect(document.querySelector("img")).toBeNull();
  });

  it("respects fixture capabilities, skips unavailable lights and commits white balance once", async () => {
    const { snapshot, actions } = home();
    snapshot.lights[0].supports_dimming = false;
    snapshot.lights[1].online = false;
    render(<LightsView snapshot={snapshot} actions={actions} />);
    expect(screen.getAllByRole("switch")).toHaveLength(1);
    expect(screen.queryByRole("slider", { name: "Brightness" })).toBeNull();
    const balance = screen.getByRole("slider", { name: "Living Room Lamp color temperature" });
    fireEvent.change(balance, { target: { value: "2900" } });
    expect(actions.controlLight).not.toHaveBeenCalled();
    fireEvent.pointerUp(balance);
    await waitFor(() =>
      expect(actions.controlLight).toHaveBeenCalledWith("light_living_main", { color_temp_k: 2900 }),
    );
    expect(actions.controlLight).toHaveBeenCalledTimes(1);
  });

  it("requires confirmation and the PIN for live scenes", async () => {
    const { snapshot, actions } = home();
    render(<LightsView snapshot={snapshot} actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: /Evening Relax/ }));
    expect(actions.activateScene).not.toHaveBeenCalled();
    confirm("Activate scene");
    await waitFor(() =>
      expect(actions.activateScene).toHaveBeenCalledWith("scene_evening", "285194", true),
    );
  });

  it("pages large scene collections and prevents bulk controls from affecting filtered fixtures", () => {
    const { snapshot, actions } = home();
    snapshot.lights.push({ ...snapshot.lights[0], id: "light.desk", name: "Desk lamp" });
    const scene = snapshot.scenes[0];
    snapshot.scenes = Array.from({ length: 66 }, (_, i) => ({
      ...scene,
      id: `scene.evening_${i}`,
      name: `Evening ${i}`,
      room_id: "living_room",
    }));
    render(<LightsView snapshot={snapshot} actions={actions} initialRoomId="living_room" />);
    expect(screen.getByRole("combobox")).toHaveValue("living_room");
    expect(screen.getAllByRole("button", { name: /Evening/ })).toHaveLength(4);
    fireEvent.click(screen.getByRole("button", { name: "Next scenes" }));
    expect(screen.getByText("Evening 4")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Evening 65" } });
    expect(screen.getByText("Evening 65")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "desk" } });
    expect(screen.getAllByRole("switch")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: /lights off/i })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getAllByRole("switch")).toHaveLength(3);
    expect(screen.getByRole("button", { name: "All lights off" })).toBeInTheDocument();
    expect(actions.controlRoomLights).not.toHaveBeenCalled();
  });

  it("keeps RGB previews local and sends RGB independently from white balance", async () => {
    const { snapshot, actions } = home();
    snapshot.lights[0].supports_color = true;
    render(<LightsView snapshot={snapshot} actions={actions} />);
    const picker = screen.getByLabelText("Living Room Lamp custom color");
    fireEvent.change(picker, { target: { value: "#438f90" } });
    fireEvent.change(picker, { target: { value: "#0011ff" } });
    expect(actions.controlLight).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Apply color" }));
    await waitFor(() =>
      expect(actions.controlLight).toHaveBeenCalledWith("light_living_main", {
        is_on: true,
        rgb_color: [0, 17, 255],
      }),
    );
    const amber = screen.getByRole("button", { name: "Living Room Lamp · Amber" });
    await waitFor(() => expect(amber).toBeEnabled());
    fireEvent.click(amber);
    await waitFor(() =>
      expect(actions.controlLight).toHaveBeenCalledWith("light_living_main", {
        is_on: true,
        rgb_color: [255, 175, 45],
      }),
    );
    expect(actions.controlLight).toHaveBeenCalledTimes(2);
  });

  it("omits missing appliance telemetry and gates LG actions on capabilities and PIN", async () => {
    const { snapshot, actions } = home();
    const washer = snapshot.appliances[0];
    snapshot.appliances = [washer];
    washer.door_open = null;
    washer.power_w = washer.progress_pct = washer.remaining_minutes = null;
    washer.status = "paused";
    washer.supported_actions = [];
    const { rerender } = render(<AppliancesView snapshot={snapshot} actions={actions} />);
    expect(screen.queryByText(/Door closed|0 W|0 min left|0%/)).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    washer.supported_actions = ["resume"];
    washer.door_open = false;
    rerender(<AppliancesView snapshot={snapshot} actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: "Resume" }));
    expect(actions.controlAppliance).not.toHaveBeenCalled();
    confirm("Resume");
    await waitFor(() =>
      expect(actions.controlAppliance).toHaveBeenCalledWith("washer_1", "resume", "285194", true),
    );
  });

  it("always guards unlocking and honors a protected plug", async () => {
    const { snapshot, actions } = home();
    snapshot.devices[0].requires_confirm = false;
    snapshot.devices[2].requires_confirm = true;
    render(<DevicesView snapshot={snapshot} actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: "Unlock (PIN)" }));
    expect(actions.controlDevice).not.toHaveBeenCalled();
    confirm("Unlock");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(actions.controlDevice).toHaveBeenCalledWith("lock_front", {
      action: "unlock",
      pin: "285194",
      confirmed: true,
    });
    fireEvent.click(screen.getByRole("button", { name: "Turn off (PIN)" }));
    expect(actions.controlDevice).toHaveBeenCalledTimes(1);
    confirm("Turn off");
    await waitFor(() =>
      expect(actions.controlDevice).toHaveBeenCalledWith("plug_living", {
        action: "turn_off",
        pin: "285194",
        confirmed: true,
      }),
    );
  });

  it("lists offline Hue fixtures and opens their room without sending a light command", () => {
    const { snapshot, actions } = home();
    snapshot.devices = [];
    snapshot.lights[1].online = false;
    const onNavigate = vi.fn();
    render(<DevicesView snapshot={snapshot} actions={actions} onNavigate={onNavigate} />);
    const warnings = within(screen.getByRole("region", { name: "Battery and connection alerts" }));
    expect(warnings.getByText("Kitchen Island")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Lights · 2" }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "offline" } });
    expect(screen.queryByRole("button", { name: /Living Room Lamp/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Kitchen Island/ }));
    expect(onNavigate).toHaveBeenCalledWith("lights", "kitchen");
    expect(actions.controlLight).not.toHaveBeenCalled();
  });

  it("sends both thermostat range bounds and hides unsupported settings", async () => {
    const { snapshot, actions } = home();
    snapshot.climate.thermostats[0].target_temp_f = null;
    snapshot.climate.thermostats[0].hvac_modes = ["heat_cool", "off"];
    render(<ClimateView snapshot={snapshot} actions={actions} />);
    expect(screen.queryByRole("button", { name: "Eco" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Increase Heat to" }));
    await waitFor(() =>
      expect(actions.controlThermostat).toHaveBeenCalledWith("climate_main", {
        target_temp_low_f: 69,
        target_temp_high_f: 74,
      }),
    );
  });

  it("hides unavailable media actions, unknown volume and incompatible groups", () => {
    const { snapshot, actions } = home();
    const first = snapshot.media_players[0];
    first.supported_actions = ["pause"];
    first.volume_pct = null;
    snapshot.media_players[2].ecosystem = "airplay";
    render(<MediaView snapshot={snapshot} actions={actions} />);
    expect(screen.queryByRole("checkbox", { name: "Patio Sonos" })).toBeNull();
    const speaker = within(screen.getByRole("region", { name: first.name }));
    expect(speaker.queryByRole("slider")).toBeNull();
    expect(speaker.getAllByRole("button")).toHaveLength(1);
    expect(speaker.getByRole("button", { name: "Pause" })).toBeEnabled();
  });

  it("distinguishes unknown internet status and probes independently of speed tests", async () => {
    const { snapshot, actions } = home();
    snapshot.network.wan_online = null;
    snapshot.network.download_mbps = snapshot.network.upload_mbps = snapshot.network.latency_ms = null;
    snapshot.network.supports_speedtest = false;
    actions.probeNetwork = vi.fn(async () => ({ ok: true, message: "OK" }));
    render(<NetworkView snapshot={snapshot} actions={actions} />);
    expect(screen.getByText("Internet status unknown")).toBeInTheDocument();
    expect(screen.queryByText("Download")).toBeNull();
    expect(screen.queryByRole("button", { name: "Run speed test" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Check now" }));
    await waitFor(() => expect(actions.probeNetwork).toHaveBeenCalledTimes(1));
  });
});
