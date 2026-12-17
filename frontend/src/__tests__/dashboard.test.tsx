import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../App";
import type { DashboardActions } from "../api/client";
import { AppliancesView } from "../components/views/AppliancesView";
import { DevicesView } from "../components/views/DevicesView";
import { MediaView } from "../components/views/MediaView";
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
    expect(
      within(alertsSection).getByText("Dryer Cycle Complete")
    ).toBeInTheDocument();
    expect(
      within(alertsSection).getByText("Low Battery Detected")
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/snapshot",
      expect.objectContaining({ method: "GET" })
    );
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

    expect(
      screen.getByText("Multi-Room Speaker Grouping Matrix")
    ).toBeInTheDocument();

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
    expect(screen.getByText("Current: Rinse")).toBeInTheDocument();
    expect(screen.getByText("Fill")).toBeInTheDocument();
    expect(screen.getByText("Wash")).toBeInTheDocument();
    expect(screen.getByText("Spin")).toBeInTheDocument();

    // Dryer completion banner & acknowledge action
    expect(screen.getByText("Smart Dryer")).toBeInTheDocument();
    expect(
      screen.getByText("Cycle Complete — Ready to Unload")
    ).toBeInTheDocument();
    const ackBtn = screen.getByRole("button", {
      name: /Cycle Complete — Acknowledge/i,
    });
    expect(ackBtn).toBeInTheDocument();

    fireEvent.click(ackBtn);
    await waitFor(() => {
      expect(actions.controlAppliance).toHaveBeenCalledWith(
        "dryer_1",
        "acknowledge"
      );
    });
  });

  it("DevicesView surfaces low-battery/offline devices in the Watchdog panel", () => {
    const snapshot = createMockSnapshot();
    const actions = createMockActions();

    render(<DevicesView snapshot={snapshot} actions={actions} />);

    const watchdogHeading = screen.getByText("Battery & Offline Watchdog");
    expect(watchdogHeading).toBeInTheDocument();

    // Locate the Watchdog GlassCard container
    const watchdogCard = watchdogHeading.closest(".rounded-2xl");
    expect(watchdogCard).not.toBeNull();
    const watchdogScope = within(watchdogCard as HTMLElement);

    // Offline IoT device
    expect(watchdogScope.getByText("Garage Side Plug")).toBeInTheDocument();
    expect(
      watchdogScope.getByText(/Offline \/ Unavailable/i)
    ).toBeInTheDocument();

    // Low-battery IoT device
    expect(watchdogScope.getByText("Front Door Lock")).toBeInTheDocument();
    expect(watchdogScope.getByText(/Low battery \(15%\)/i)).toBeInTheDocument();

    // Low-battery security sensor
    expect(watchdogScope.getByText("Back Patio Sensor")).toBeInTheDocument();
    expect(watchdogScope.getByText(/Low battery \(12%\)/i)).toBeInTheDocument();

    // Healthy device should NOT be surfaced in Watchdog panel
    expect(
      watchdogScope.queryByText("Living Room Media Plug")
    ).not.toBeInTheDocument();
  });
});
