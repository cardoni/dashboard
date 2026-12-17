import React, { useState } from "react";
import {
  Activity,
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  Clock,
  Cpu,
  Gauge,
  Globe,
  HardDrive,
  Laptop,
  MemoryStick,
  Radio,
  RefreshCw,
  Server,
  Shield,
  ShieldCheck,
  Users,
  Wifi,
  WifiOff,
  XCircle,
} from "lucide-react";
import type { DashboardActions } from "../../api/client";
import type { DashboardSnapshot } from "../../types/dashboard";
import { GlassCard } from "../ui/GlassCard";
import { Sparkline } from "../ui/Sparkline";

export interface NetworkViewProps {
  snapshot: DashboardSnapshot;
  actions: DashboardActions;
}

function formatUptime(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  return `${days}d ${hours}h ${minutes}m`;
}

function formatTimestamp(iso: string | null): string {
  if (!iso) return "Never";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function getUsageBarColor(pct: number): string {
  if (pct >= 85) return "bg-rose-500";
  if (pct >= 70) return "bg-amber-500";
  return "bg-emerald-500";
}

function getUsageTextColor(pct: number): string {
  if (pct >= 85) return "text-rose-500 dark:text-rose-400";
  if (pct >= 70) return "text-amber-600 dark:text-amber-400";
  return "text-emerald-600 dark:text-emerald-400";
}

export const NetworkView: React.FC<NetworkViewProps> = ({
  snapshot,
  actions,
}) => {
  const { network, host } = snapshot;
  const [testing, setTesting] = useState(false);

  const handleRunSpeedtest = async () => {
    if (testing) return;
    setTesting(true);
    try {
      await actions.runSpeedtest();
    } finally {
      setTesting(false);
    }
  };

  const meshBadge = (() => {
    switch (host.mesh_vpn_status) {
      case "connected":
        return {
          label: "Connected",
          className:
            "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35",
          dot: "bg-emerald-400",
        };
      case "local_only":
        return {
          label: "Local Only",
          className:
            "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/35",
          dot: "bg-amber-400",
        };
      case "degraded":
      default:
        return {
          label: "Degraded",
          className:
            "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/35",
          dot: "bg-rose-400",
        };
    }
  })();

  const hostBars = [
    {
      label: "CPU Usage",
      value: host.cpu_pct,
      icon: <Cpu className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />,
    },
    {
      label: "Memory Usage",
      value: host.memory_pct,
      icon: (
        <MemoryStick className="w-4 h-4 text-sky-500 dark:text-sky-400" />
      ),
    },
    {
      label: "Disk Usage",
      value: host.disk_pct,
      icon: (
        <HardDrive className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
      ),
    },
  ];

  const kpiTiles = [
    {
      label: "Download",
      value: `${network.download_mbps.toFixed(0)}`,
      unit: "Mbps",
      icon: (
        <ArrowDownToLine className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
      ),
      accent: "text-emerald-600 dark:text-emerald-300",
    },
    {
      label: "Upload",
      value: `${network.upload_mbps.toFixed(0)}`,
      unit: "Mbps",
      icon: (
        <ArrowUpFromLine className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
      ),
      accent: "text-indigo-600 dark:text-indigo-300",
    },
    {
      label: "Latency",
      value: `${network.latency_ms.toFixed(1)}`,
      unit: "ms",
      icon: <Activity className="w-4 h-4 text-sky-500 dark:text-sky-400" />,
      accent:
        network.latency_ms > 50
          ? "text-amber-600 dark:text-amber-300"
          : "text-slate-900 dark:text-slate-100",
    },
    {
      label: "Jitter",
      value: `${network.jitter_ms.toFixed(1)}`,
      unit: "ms",
      icon: <Gauge className="w-4 h-4 text-amber-500 dark:text-amber-400" />,
      accent:
        network.jitter_ms > 15
          ? "text-amber-600 dark:text-amber-300"
          : "text-slate-900 dark:text-slate-100",
    },
    {
      label: "Packet Loss",
      value: `${network.packet_loss_pct.toFixed(2)}`,
      unit: "%",
      icon: (
        <Radio
          className={`w-4 h-4 ${
            network.packet_loss_pct > 1
              ? "text-rose-500 dark:text-rose-400"
              : "text-emerald-500 dark:text-emerald-400"
          }`}
        />
      ),
      accent:
        network.packet_loss_pct > 1
          ? "text-rose-600 dark:text-rose-400"
          : "text-emerald-600 dark:text-emerald-300",
    },
  ];

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Internet & WAN Telemetry Panel */}
      <GlassCard
        highlight={network.wan_online ? "emerald" : "rose"}
        padding="lg"
      >
        {/* Top WAN Header Row */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-200/80 dark:border-white/[0.08]">
          <div className="flex items-start sm:items-center gap-4 flex-wrap">
            <div
              className={`inline-flex items-center gap-2.5 px-4 py-2 rounded-2xl text-sm font-semibold border shadow-sm ${
                network.wan_online
                  ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40"
                  : "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/40"
              }`}
            >
              {network.wan_online ? (
                <Wifi className="w-5 h-5" />
              ) : (
                <WifiOff className="w-5 h-5" />
              )}
              <span className="tracking-tight">
                {network.wan_online ? "WAN Online" : "WAN Offline"}
              </span>
              <span
                className={`w-2 h-2 rounded-full ${
                  network.wan_online
                    ? "bg-emerald-400 animate-pulse"
                    : "bg-rose-500"
                }`}
              />
            </div>

            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100">
                  {network.isp_name}
                </h2>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-xs font-mono bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-white/[0.08]">
                  <Globe className="w-3 h-3 text-slate-400" />
                  {network.public_ip_masked}
                </span>
              </div>
              <div className="mt-1.5 flex items-center gap-x-4 gap-y-1 flex-wrap text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 dark:text-emerald-400" />
                  <span>
                    24h Uptime{" "}
                    <strong className="text-slate-800 dark:text-slate-200 font-semibold">
                      {network.uptime_pct_24h.toFixed(2)}%
                    </strong>
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400" />
                  <span>
                    <strong className="text-slate-800 dark:text-slate-200 font-semibold">
                      {network.connected_clients}
                    </strong>{" "}
                    clients
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400" />
                  <span>
                    DNS Ad-Block{" "}
                    <strong className="text-slate-800 dark:text-slate-200 font-semibold">
                      {network.dns_blocked_pct !== null
                        ? `${network.dns_blocked_pct.toFixed(1)}%`
                        : "N/A"}
                    </strong>
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  <span>Last test {formatTimestamp(network.last_speedtest)}</span>
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={testing}
            onClick={() => void handleRunSpeedtest()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-md shadow-indigo-600/25 transition-all active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed flex-shrink-0"
          >
            <RefreshCw
              className={`w-4 h-4 ${testing ? "animate-spin" : ""}`}
            />
            <span>
              {testing ? "Running Speedtest..." : "Run Speedtest / Probe Refresh"}
            </span>
          </button>
        </div>

        {/* Telemetry KPI Tiles */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 mt-5">
          {kpiTiles.map((tile) => (
            <div
              key={tile.label}
              className="rounded-xl p-3.5 bg-slate-50/80 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.07]"
            >
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                <span>{tile.label}</span>
                {tile.icon}
              </div>
              <div className="mt-2 flex items-baseline gap-1 tabular-nums">
                <span className={`text-2xl font-bold tracking-tight ${tile.accent}`}>
                  {tile.value}
                </span>
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  {tile.unit}
                </span>
              </div>
            </div>
          ))}
        </div>

        {/* 24h Latency Sparkline */}
        <div className="mt-5 p-4 rounded-xl bg-slate-50/70 dark:bg-white/[0.03] border border-slate-200/80 dark:border-white/[0.06]">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                24-Hour WAN Latency
              </span>
            </div>
            <span className="text-xs font-medium tabular-nums text-slate-500 dark:text-slate-400">
              Current {network.latency_ms.toFixed(1)} ms
            </span>
          </div>
          <Sparkline
            points={network.latency_history}
            color={network.wan_online ? "indigo" : "rose"}
            height={78}
            unit=" ms"
            showMinMax
          />
        </div>
      </GlassCard>

      {/* Bottom Grid: Probe Health Table + Mac mini & Home Assistant Host Health */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Per-Target Probe Health Table */}
        <GlassCard
          title="Probe Health"
          subtitle="Continuous ICMP / HTTP reachability checks"
          icon={<Radio className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />}
          padding="md"
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200/80 dark:border-white/[0.08] text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pr-3">Target</th>
                  <th className="py-2.5 px-3 text-right">Latency</th>
                  <th className="py-2.5 px-3 text-right">Loss</th>
                  <th className="py-2.5 pl-3 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 dark:divide-white/[0.06] text-sm">
                {network.probes.length === 0 ? (
                  <tr>
                    <td
                      colSpan={4}
                      className="py-8 text-center text-xs text-slate-500 dark:text-slate-400"
                    >
                      No probe targets configured
                    </td>
                  </tr>
                ) : (
                  network.probes.map((probe) => (
                    <tr
                      key={`${probe.name}-${probe.host}`}
                      className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02] transition-colors"
                    >
                      <td className="py-3 pr-3">
                        <div className="font-medium text-slate-900 dark:text-slate-100">
                          {probe.name}
                        </div>
                        <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                          {probe.host}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums font-medium text-slate-800 dark:text-slate-200">
                        {probe.latency_ms !== null
                          ? `${probe.latency_ms.toFixed(1)} ms`
                          : "—"}
                      </td>
                      <td
                        className={`py-3 px-3 text-right tabular-nums font-medium ${
                          probe.packet_loss_pct > 1
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        {probe.packet_loss_pct.toFixed(1)}%
                      </td>
                      <td className="py-3 pl-3 text-right">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                            probe.online
                              ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                              : "bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/30"
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              probe.online ? "bg-emerald-400" : "bg-rose-400"
                            }`}
                          />
                          {probe.online ? "Online" : "Offline"}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </GlassCard>

        {/* Mac mini & Home Assistant Host Health Panel */}
        <GlassCard
          title="Mac mini & Home Assistant Host"
          subtitle={`${host.hostname} · ${host.platform}`}
          icon={<Server className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />}
          highlight={
            host.cpu_pct >= 85 ||
            host.memory_pct >= 85 ||
            host.disk_pct >= 85 ||
            host.mesh_vpn_status === "degraded"
              ? "amber"
              : "none"
          }
          action={
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-xs font-medium tabular-nums bg-slate-100 dark:bg-white/[0.06] text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-white/[0.08]">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              {formatUptime(host.uptime_seconds)}
            </span>
          }
          padding="md"
        >
          {/* Resource Utilization Bars */}
          <div className="space-y-3.5">
            {hostBars.map((bar) => {
              const clamped = Math.max(0, Math.min(100, bar.value));
              return (
                <div key={bar.label}>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="inline-flex items-center gap-2 font-medium text-slate-700 dark:text-slate-200">
                      {bar.icon}
                      {bar.label}
                    </span>
                    <span
                      className={`font-semibold tabular-nums ${getUsageTextColor(
                        clamped
                      )}`}
                    >
                      {clamped.toFixed(0)}%
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-200/80 dark:bg-white/[0.08] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${getUsageBarColor(
                        clamped
                      )}`}
                      style={{ width: `${clamped}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Home Assistant & Private Mesh VPN Status */}
          <div className="mt-5 pt-4 border-t border-slate-200/80 dark:border-white/[0.08] grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-3 rounded-xl bg-slate-50/80 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.07]">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <Laptop className="w-3.5 h-3.5" />
                  Home Assistant
                </span>
                {host.ha_connected ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 dark:text-emerald-400" />
                ) : (
                  <XCircle className="w-4 h-4 text-amber-500 dark:text-amber-400" />
                )}
              </div>
              <div className="mt-1.5 flex items-baseline justify-between gap-2">
                <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {host.ha_connected
                    ? "Connected"
                    : host.ha_mode === "demo"
                      ? "Demo Mode"
                      : "Disconnected"}
                </span>
                <span className="text-xs font-medium tabular-nums text-slate-500 dark:text-slate-400">
                  {host.ha_latency_ms !== null
                    ? `${host.ha_latency_ms.toFixed(0)} ms`
                    : "Local sim"}
                </span>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50/80 dark:bg-white/[0.04] border border-slate-200/80 dark:border-white/[0.07]">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <Shield className="w-3.5 h-3.5" />
                  Private Mesh VPN
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${meshBadge.className}`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${meshBadge.dot}`} />
                  {meshBadge.label}
                </span>
              </div>
              <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                {host.mesh_vpn_status === "connected"
                  ? "Encrypted remote tunnel active"
                  : host.mesh_vpn_status === "local_only"
                    ? "LAN-only access (no remote tunnel)"
                    : "Tunnel degraded — check Tailscale/WireGuard"}
              </div>
            </div>
          </div>
        </GlassCard>
      </div>
    </div>
  );
};
