import { useState } from "react";
import { Gauge, LoaderCircle, RefreshCw, Wifi, WifiOff } from "lucide-react";
import type { HistoryPoint, HostHealth, NetworkStatus } from "../../types/dashboard";
import { ConfirmModal } from "../ui/ConfirmModal";
import { GlassCard } from "../ui/GlassCard";
import { Sparkline } from "../ui/Sparkline";
import { CommandButton, humanize, Summary, useCommand, when, type ViewProps } from "./controls";

export type NetworkViewProps = ViewProps;

function uptime(seconds: number) {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor(seconds / 3600) % 24;
  const minutes = Math.floor(seconds / 60) % 60;
  return [days && `${days}d`, hours && `${hours}h`, `${minutes}m`].filter(Boolean).join(" ");
}

function Resources({ host }: { host: HostHealth }) {
  const usage = [
    { label: "CPU", percent: host.cpu_pct },
    { label: "Memory", percent: host.memory_pct },
    { label: "Disk", percent: host.disk_pct },
  ];
  return (
    <GlassCard>
      <div className="space-y-5">
        <div>
          <h2>{host.hostname || "Dashboard host"}</h2>
          <p className="detail-note">
            {host.platform}
            {host.uptime_seconds != null && ` · Up ${uptime(host.uptime_seconds)}`}
          </p>
        </div>
        {usage.map(({ label, percent }) => (
          <div key={label}>
            <div className="detail-row mb-1 text-sm">
              <span>{label}</span>
              <span>{percent}%</span>
            </div>
            <div
              role="meter"
              aria-label={label}
              aria-valuenow={percent}
              className={`detail-track ${percent >= 85 ? "detail-alert" : percent >= 70 ? "detail-warm" : "detail-good"}`}
            >
              <div style={{ width: `${percent}%` }} />
            </div>
          </div>
        ))}
        <dl className="detail-rule pt-4 space-y-3 text-sm">
          <div className="detail-row">
            <dt>Home Assistant</dt>
            <dd className={host.ha_connected ? "detail-good" : "detail-alert"}>
              {host.ha_mode === "demo" ? "Simulated" : host.ha_connected ? "Connected" : "Disconnected"}
              {host.ha_connected && host.ha_latency_ms != null && ` · ${host.ha_latency_ms} ms`}
            </dd>
          </div>
          <div className="detail-row">
            <dt>Mesh VPN</dt>
            <dd>{host.mesh_vpn_status ? humanize(host.mesh_vpn_status) : "Unknown"}</dd>
          </div>
        </dl>
      </div>
    </GlassCard>
  );
}

type TestProvider = NonNullable<NetworkStatus["speedtest_provider"]>;

function LiveSpeedTest({ actions, provider }: Pick<ViewProps, "actions"> & { provider: TestProvider }) {
  const [confirming, setConfirming] = useState(false);
  const { busy, run } = useCommand();
  const mac = provider === "macos";
  const explanation = mac
    ? "The dashboard Mac will run Apple’s networkQuality tool."
    : "Home Assistant will run its configured speed test.";
  return (
    <>
      <button
        type="button"
        className="detail-button"
        disabled={busy}
        aria-haspopup="dialog"
        onClick={() => setConfirming(true)}
      >
        {busy ? (
          <span role="status" className="inline-flex items-center gap-2">
            <LoaderCircle size={16} className="animate-spin" aria-hidden /> Testing connection…
          </span>
        ) : (
          <><Gauge size={17} aria-hidden /> Run speed test</>
        )}
      </button>
      {confirming && (
        <ConfirmModal
          open
          title={mac ? "Test the Mac’s connection?" : "Run a Home Assistant speed test?"}
          description={`${explanation} Uploads and downloads can use considerable data and temporarily slow other connections. Allow five minutes between tests.`}
          confirmLabel="Start speed test"
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            void run(() => actions.runSpeedtest(provider));
          }}
        />
      )}
    </>
  );
}

interface Measurement {
  title: string;
  description: string;
  unit: " ms" | "%";
  value: number | null;
  points: HistoryPoint[];
  color: string;
}

function Trend({ title, description, unit, value, points, color }: Measurement) {
  const values = points.map(point => point.value);
  const first = points.length ? when(points[0].timestamp) : null;
  const last = points.length ? when(points[points.length - 1].timestamp) : null;
  const period = [first !== last && first, last].filter(Boolean).join(" – ");
  return (
    <figure aria-label={title} className="min-w-0 space-y-2">
      <figcaption className="md:min-h-24">
        <div className="detail-row">
          <h3>{title}</h3>
          {value != null ? (
            <span className="text-xl font-semibold tracking-tight">{value}{unit}</span>
          ) : (
            <span className="detail-note">No reading</span>
          )}
        </div>
        <p className="detail-note mt-1">{description}</p>
      </figcaption>
      {points.length > 1 ? (
        <>
          <Sparkline points={points} height={68} unit={unit} color={color} />
          <div className="detail-row detail-note">
            <span>Low {Math.min(...values)}{unit}</span>
            <span>High {Math.max(...values)}{unit}</span>
          </div>
          <p className="text-xs text-[var(--muted)]">{points.length} samples · {period}</p>
        </>
      ) : (
        <p className="detail-note">
          {points.length === 1 ? `First sample · ${points[0].value}${unit} · ${period}` : "No history yet"}
        </p>
      )}
    </figure>
  );
}

function Metrics({ network }: { network: NetworkStatus }) {
  const metrics = [
    { name: "Download", value: network.download_mbps, unit: "Mbps" },
    { name: "Upload", value: network.upload_mbps, unit: "Mbps" },
    { name: "Clients", value: network.connected_clients, unit: "" },
    { name: "DNS blocked", value: network.dns_blocked_pct, unit: "%" },
    { name: "Online checks · 24h", value: network.uptime_pct_24h, unit: "%" },
  ].filter((metric) => metric.value != null);
  const measurements: Measurement[] = [
    {
      title: "Latency",
      description: network.probes.length || network.latency_history.length
        ? "Average connection time for successful probes."
        : "Response time reported by Home Assistant.",
      value: network.latency_ms,
      points: network.latency_history,
      unit: " ms",
      color: "var(--accent)",
    },
    {
      title: "Jitter",
      description: "Average absolute change between successive latency readings.",
      value: network.jitter_ms,
      points: network.jitter_history ?? [],
      unit: " ms",
      color: "var(--good)",
    },
    {
      title: "Probe failures",
      description: "Share of TCP connection attempts that failed per check.",
      value: network.packet_loss_pct,
      points: network.packet_loss_history ?? [],
      unit: "%",
      color: network.packet_loss_pct ? "var(--alert)" : "var(--good)",
    },
  ];
  const trends = measurements.filter(item => item.value != null || item.points.length);
  return (
    <GlassCard>
      {metrics.length > 0 && (
        <dl className="detail-metrics">
          {metrics.map(({ name, value, unit }) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>
                {value}
                <span className="text-sm font-normal">{unit === "Mbps" ? " Mbps" : unit}</span>
              </dd>
            </div>
          ))}
        </dl>
      )}
      {trends.length > 0 && (
        <section
          aria-label="Recent network checks"
          className={`grid gap-6 ${trends.length === 3 ? "md:grid-cols-3" : "md:grid-cols-2"} ${metrics.length ? "detail-rule mt-5 pt-4" : ""}`}
        >
          {trends.map(trend => <Trend key={trend.title} {...trend} />)}
        </section>
      )}
      {!metrics.length && !trends.length && <p className="detail-note">No network readings yet.</p>}
    </GlassCard>
  );
}

export function NetworkView({ snapshot, actions }: ViewProps) {
  const { network, host } = snapshot;
  const { wan_online: online, probes } = network;
  const tested = when(network.last_speedtest);
  const status =
    online == null ? "Internet status unknown" : online ? "Internet online" : "Internet offline";
  const provider = network.speedtest_provider;
  return (
    <div className="detail">
      <Summary
        icon={online === false ? WifiOff : Wifi}
        title={status}
        action={
          network.supports_speedtest !== false && (snapshot.mode === "demo" ? (
            <CommandButton onRun={() => actions.runSpeedtest()}>
              <Gauge size={17} aria-hidden /> Run speed test
            </CommandButton>
          ) : provider && (
            <LiveSpeedTest key={provider} provider={provider} actions={actions} />
          ))
        }
      >
        {[network.isp_name, network.public_ip_masked, tested && `Last test ${tested}`]
          .filter(Boolean)
          .join(" · ")}
      </Summary>
      <Metrics network={network} />
      <div className="detail-grid">
        <GlassCard>
          <div className="detail-row">
            <h2>Connectivity</h2>
            {snapshot.mode !== "demo" && probes.length > 0 && actions.probeNetwork && (
              <CommandButton onRun={actions.probeNetwork}>
                <RefreshCw size={15} aria-hidden /> Check now
              </CommandButton>
            )}
          </div>
          <ul className="detail-list mt-5">
            {probes.map((probe) => (
              <li key={`${probe.name}:${probe.host}`} className="detail-row">
                <div>
                  <h3>{probe.name}</h3>
                  {probe.name !== probe.host && <p className="detail-note">{probe.host}</p>}
                </div>
                <div className="text-right">
                  <p className={probe.online ? "detail-good" : "detail-alert"}>
                    {probe.online ? "Reachable" : "No response"}
                    {probe.latency_ms != null && ` · ${probe.latency_ms} ms`}
                  </p>
                </div>
              </li>
            ))}
          </ul>
          {!probes.length && <p className="detail-note">No probe results yet.</p>}
        </GlassCard>
        <Resources host={host} />
      </div>
    </div>
  );
}
