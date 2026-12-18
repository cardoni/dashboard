import { Gauge, RefreshCw, Wifi, WifiOff } from "lucide-react";
import type { HostHealth, NetworkStatus } from "../../types/dashboard";
import { GlassCard } from "../ui/GlassCard";
import { Sparkline } from "../ui/Sparkline";
import { CommandButton, humanize, Summary, when, type ViewProps } from "./controls";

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
            {host.platform} · Up {uptime(host.uptime_seconds)}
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

function Metrics({ network }: { network: NetworkStatus }) {
  const metrics = [
    { name: "Download", value: network.download_mbps, unit: "Mbps" },
    { name: "Upload", value: network.upload_mbps, unit: "Mbps" },
    { name: "Latency", value: network.latency_ms, unit: "ms" },
    { name: "Jitter", value: network.jitter_ms, unit: "ms" },
    { name: "Loss", value: network.packet_loss_pct, unit: "%" },
    { name: "Clients", value: network.connected_clients, unit: "" },
    { name: "DNS blocked", value: network.dns_blocked_pct, unit: "%" },
    { name: "24h uptime", value: network.uptime_pct_24h, unit: "%" },
  ].filter((metric) => metric.value != null);
  return (
    <GlassCard>
      {metrics.length ? (
        <dl className="detail-metrics">
          {metrics.map(({ name, value, unit }) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>
                {value}
                <span className="text-sm font-normal ml-1">{unit}</span>
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="detail-note">No network readings yet.</p>
      )}
      {network.latency_history.length > 0 && (
        <div className="detail-rule mt-5 pt-4">
          <h3 className="mb-3">Recent latency</h3>
          <Sparkline points={network.latency_history} height={84} color="amber" unit=" ms" showMinMax />
        </div>
      )}
    </GlassCard>
  );
}

export function NetworkView({ snapshot, actions }: ViewProps) {
  const { network, host } = snapshot;
  const { wan_online: online, probes } = network;
  const tested = when(network.last_speedtest);
  const status =
    online == null ? "Internet status unknown" : online ? "Internet online" : "Internet offline";
  const speedtest = network.supports_speedtest ?? snapshot.mode === "demo";
  return (
    <div className="detail">
      <Summary
        icon={online === false ? WifiOff : Wifi}
        title={status}
        action={
          speedtest && (
            <CommandButton onRun={() => actions.runSpeedtest()}>
              <Gauge size={17} aria-hidden /> Run speed test
            </CommandButton>
          )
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
                  {probe.packet_loss_pct != null && (
                    <p className="detail-note">{probe.packet_loss_pct}% loss</p>
                  )}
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
