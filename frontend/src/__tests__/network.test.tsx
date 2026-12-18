import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DashboardActions } from "../api/client";
import seed from "../api/preview.json";
import { NetworkView } from "../components/views/NetworkView";
import type { DashboardSnapshot, NetworkStatus } from "../types/dashboard";

function samples(...values: number[]) {
  return values.map((value, index) => ({
    timestamp: new Date(Date.UTC(2026, 0, 15, 12, index)).toISOString(),
    value,
  }));
}

function home(network: Partial<NetworkStatus> = {}) {
  const snapshot = structuredClone(seed) as DashboardSnapshot;
  snapshot.mode = "ha";
  snapshot.host.ha_mode = "ha";
  snapshot.network = {
    ...snapshot.network,
    latency_ms: 13,
    latency_history: samples(12, 15, 13),
    jitter_ms: 2.5,
    jitter_history: samples(3, 2),
    packet_loss_pct: 0,
    packet_loss_history: samples(0, 50, 0),
    supports_speedtest: true,
    speedtest_provider: "macos",
    ...network,
  };
  const ok = async () => ({ ok: true, message: "Complete" });
  const actions: DashboardActions = {
    controlAlarm: ok,
    controlThermostat: ok,
    controlLight: ok,
    controlRoomLights: ok,
    allLightsOff: ok,
    activateScene: ok,
    controlMedia: ok,
    setMediaGroup: ok,
    controlAppliance: ok,
    controlDevice: ok,
    runSpeedtest: vi.fn(ok),
    probeNetwork: vi.fn(ok),
  };
  return { snapshot, actions };
}

afterEach(cleanup);

describe("Network monitoring", () => {
  it("keeps the latest values distinct from historical ranges and explains TCP failures", () => {
    render(<NetworkView {...home()} />);
    const panel = within(screen.getByRole("region", { name: "Recent network checks" }));
    expect(panel.getAllByRole("img")).toHaveLength(3);
    const latency = within(panel.getByRole("figure", { name: "Latency" }));
    expect(latency.getByText("13 ms")).toBeInTheDocument();
    expect(latency.getByText("High 15 ms")).toBeInTheDocument();
    expect(latency.getByText(/3 samples/)).toBeInTheDocument();
    const jitter = within(panel.getByRole("figure", { name: "Jitter" }));
    expect(jitter.getByText("2.5 ms")).toBeInTheDocument();
    expect(jitter.getByText("Low 2 ms")).toBeInTheDocument();
    expect(jitter.getByText("High 3 ms")).toBeInTheDocument();
    const failures = within(panel.getByRole("figure", { name: "Probe failures" }));
    expect(failures.getByText(/TCP connection attempts/)).toBeInTheDocument();
    expect(failures.getByText("0%")).toBeInTheDocument();
    expect(failures.getByText("High 50%")).toBeInTheDocument();
    expect(screen.queryByText(/loss/i)).toBeNull();
  });

  it("shows gaps, single readings and empty states without inventing measurements", () => {
    const { rerender } = render(
      <NetworkView {...home({ latency_ms: null, jitter_history: undefined, packet_loss_history: samples(50) })} />,
    );
    expect(screen.getByText("No reading")).toBeInTheDocument();
    expect(screen.getByText("No history yet")).toBeInTheDocument();
    expect(screen.getByText(/First sample · 50%/)).toBeInTheDocument();
    expect(screen.getAllByRole("img")).toHaveLength(1);
    const empty = home({
      wan_online: null, probes: [], latency_ms: null, jitter_ms: null, packet_loss_pct: null,
      latency_history: [], jitter_history: [], packet_loss_history: [], download_mbps: null,
      upload_mbps: null, connected_clients: null, uptime_pct_24h: null, dns_blocked_pct: null,
      speedtest_provider: null,
    });
    empty.snapshot.host.uptime_seconds = null;
    rerender(<NetworkView {...empty} />);
    expect(screen.getByText("No network readings yet.")).toBeInTheDocument();
    expect(screen.getByText("No probe results yet.")).toBeInTheDocument();
    expect(screen.getByText(empty.snapshot.host.platform)).toBeInTheDocument();
    expect(screen.queryByText(/· Up /)).toBeNull();
    expect(screen.queryByRole("figure")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it.each(["macos", "home_assistant"] as const)("confirms data use before testing through %s", async provider => {
    const props = home({ speedtest_provider: provider });
    render(<NetworkView {...props} />);
    const trigger = screen.getByRole("button", { name: "Run speed test" });
    fireEvent.click(trigger);
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent(provider === "macos" ? "networkQuality" : "Home Assistant");
    expect(dialog).toHaveTextContent(/considerable data/);
    expect(dialog).toHaveTextContent(/five minutes/);
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(props.actions.runSpeedtest).not.toHaveBeenCalled();
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("button", { name: "Start speed test" }));
    expect(trigger).toBeDisabled();
    await waitFor(() => expect(trigger).toBeEnabled());
    expect(props.actions.runSpeedtest).toHaveBeenCalledExactlyOnceWith(provider);
    expect(props.actions.probeNetwork).not.toHaveBeenCalled();
  });

  it("invalidates pending consent on provider changes and keeps demo tests local", async () => {
    const props = home();
    const { rerender } = render(<NetworkView {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Run speed test" }));
    const changed = home({ speedtest_provider: "home_assistant" });
    rerender(<NetworkView {...changed} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(props.actions.runSpeedtest).not.toHaveBeenCalled();
    expect(changed.actions.runSpeedtest).not.toHaveBeenCalled();
    const demo = home({ speedtest_provider: null });
    demo.snapshot.mode = "demo";
    rerender(<NetworkView {...demo} />);
    const trigger = screen.getByRole("button", { name: "Run speed test" });
    fireEvent.click(trigger);
    await waitFor(() => expect(trigger).toBeEnabled());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(demo.actions.runSpeedtest).toHaveBeenCalledExactlyOnceWith();
  });
});
