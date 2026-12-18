import React, { useId } from "react";
import type { HistoryPoint } from "../../types/dashboard";

export interface SparklineProps {
  points: HistoryPoint[];
  color?: string;
  height?: number;
  unit?: string;
  showMinMax?: boolean;
  className?: string;
}

const NAMED_COLORS: Record<string, string> = {
  indigo: "#818cf8",
  emerald: "#34d399",
  amber: "#fbbf24",
  rose: "#fb7185",
  sky: "#38bdf8",
};

export const Sparkline: React.FC<SparklineProps> = ({
  points,
  color = "#818cf8",
  height = 56,
  unit = "",
  showMinMax = false,
  className = "",
}) => {
  const gradientId = useId().replace(/:/g, "");
  const strokeColor = NAMED_COLORS[color] ?? color;

  if (!points || points.length === 0) {
    return (
      <div
        className={`flex items-center justify-center text-xs text-slate-400 dark:text-slate-500 ${className}`}
        style={{ height }}
      >
        No history data
      </div>
    );
  }

  const width = 240;
  const padX = 4;
  const padY = 6;
  const values = points.map((p) => p.value);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const range = maxVal - minVal || 1;

  const coords = points.map((pt, idx) => {
    const x = points.length === 1 ? width / 2 : padX + (idx / (points.length - 1)) * (width - padX * 2);
    const y = padY + (1 - (pt.value - minVal) / range) * (height - padY * 2);
    return { x, y, value: pt.value };
  });

  const linePath = coords
    .map((c, idx) => `${idx === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(" ");

  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${height} L ${coords[0].x.toFixed(1)} ${height} Z`;
  const last = coords[coords.length - 1];

  const formatVal = (v: number) => `${Number.isInteger(v) ? v : v.toFixed(1)}${unit}`;

  return (
    <div className={`w-full ${className}`}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="w-full overflow-visible block"
        style={{ height }}
        role="img"
        aria-label={`Trend sparkline from ${formatVal(minVal)} to ${formatVal(maxVal)}`}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={strokeColor} stopOpacity="0.32" />
            <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
          </linearGradient>
        </defs>
        <path d={areaPath} fill={`url(#${gradientId})`} />
        <path
          d={linePath}
          fill="none"
          stroke={strokeColor}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
        <circle
          cx={last.x}
          cy={last.y}
          r="0.01"
          vectorEffect="non-scaling-stroke"
          strokeWidth="6"
          stroke={strokeColor}
          fill={strokeColor}
          className="drop-shadow"
        />
      </svg>

      {showMinMax && (
        <div className="flex items-center justify-between text-[11px] font-medium tabular-nums text-slate-500 dark:text-slate-400 mt-1">
          <span>Min {formatVal(minVal)}</span>
          <span>Now {formatVal(last.value)}</span>
          <span>Max {formatVal(maxVal)}</span>
        </div>
      )}
    </div>
  );
};
