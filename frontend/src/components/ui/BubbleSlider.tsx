import React, { useEffect, useRef, useState } from "react";

export type BubbleAccent = "indigo" | "amber" | "emerald" | "rose" | "sky";

export interface BubbleSliderProps {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  label?: string;
  icon?: React.ReactNode;
  accent?: BubbleAccent;
  disabled?: boolean;
  className?: string;
  onChange?: (value: number) => void;
  onCommit?: (value: number) => void;
}

const ACCENT_FILL: Record<BubbleAccent, string> = {
  indigo: "from-indigo-500/35 to-indigo-400/25 dark:from-indigo-500/40 dark:to-indigo-400/20",
  amber: "from-amber-400/40 to-amber-300/25 dark:from-amber-500/40 dark:to-amber-400/20",
  emerald: "from-emerald-500/35 to-emerald-400/25 dark:from-emerald-500/40 dark:to-emerald-400/20",
  rose: "from-rose-500/35 to-rose-400/25 dark:from-rose-500/40 dark:to-rose-400/20",
  sky: "from-sky-500/35 to-sky-400/25 dark:from-sky-500/40 dark:to-sky-400/20",
};

const ACCENT_EDGE: Record<BubbleAccent, string> = {
  indigo: "bg-indigo-500 dark:bg-indigo-400",
  amber: "bg-amber-500 dark:bg-amber-400",
  emerald: "bg-emerald-500 dark:bg-emerald-400",
  rose: "bg-rose-500 dark:bg-rose-400",
  sky: "bg-sky-500 dark:bg-sky-400",
};

export const BubbleSlider: React.FC<BubbleSliderProps> = ({
  value,
  min = 0,
  max = 100,
  step = 1,
  unit = "",
  label,
  icon,
  accent = "indigo",
  disabled = false,
  className = "",
  onChange,
  onCommit,
}) => {
  const [draft, setDraft] = useState<number>(value);
  const draggingRef = useRef(false);

  useEffect(() => {
    if (!draggingRef.current) {
      setDraft(value);
    }
  }, [value]);

  const span = Math.max(max - min, 0.0001);
  const clamped = Math.min(max, Math.max(min, draft));
  const pct = ((clamped - min) / span) * 100;

  const commitValue = (nextVal: number) => {
    draggingRef.current = false;
    onCommit?.(nextVal);
  };

  return (
    <div
      className={[
        "relative h-12 w-full rounded-full overflow-hidden select-none border transition-colors",
        "bg-slate-200/70 dark:bg-white/[0.06] border-slate-300/80 dark:border-white/[0.09]",
        disabled ? "opacity-50 pointer-events-none" : "hover:border-slate-400/80 dark:hover:border-white/[0.18]",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {/* Filled progress bar */}
      <div
        aria-hidden="true"
        className={`absolute inset-y-0 left-0 bg-gradient-to-r ${ACCENT_FILL[accent]} transition-[width] duration-75`}
        style={{ width: `${pct}%` }}
      >
        {pct > 2 && (
          <div
            className={`absolute right-0 top-2 bottom-2 w-1 rounded-full opacity-80 ${ACCENT_EDGE[accent]}`}
          />
        )}
      </div>

      {/* Foreground content */}
      <div className="relative z-10 h-full px-3.5 flex items-center justify-between gap-2 pointer-events-none">
        <div className="flex items-center gap-2.5 min-w-0">
          {icon && (
            <span className="flex-shrink-0 text-slate-700 dark:text-slate-200">
              {icon}
            </span>
          )}
          {label && (
            <span className="text-xs sm:text-sm font-medium text-slate-800 dark:text-slate-100 truncate">
              {label}
            </span>
          )}
        </div>
        <span className="flex-shrink-0 px-2.5 py-0.5 rounded-full text-xs font-semibold tabular-nums bg-white/80 dark:bg-slate-950/60 text-slate-900 dark:text-slate-100 border border-slate-200/70 dark:border-white/[0.08]">
          {Number.isInteger(step) ? Math.round(clamped) : clamped.toFixed(1)}
          {unit}
        </span>
      </div>

      {/* Interactive range input overlay */}
      <input
        type="range"
        aria-label={label ?? "Slider"}
        min={min}
        max={max}
        step={step}
        value={clamped}
        disabled={disabled}
        onPointerDown={() => {
          draggingRef.current = true;
        }}
        onChange={(e) => {
          const next = Number(e.target.value);
          setDraft(next);
          onChange?.(next);
        }}
        onPointerUp={(e) => {
          commitValue(Number((e.target as HTMLInputElement).value));
        }}
        onTouchEnd={(e) => {
          commitValue(Number((e.target as HTMLInputElement).value));
        }}
        onKeyUp={(e) => {
          if (
            e.key === "ArrowLeft" ||
            e.key === "ArrowRight" ||
            e.key === "ArrowUp" ||
            e.key === "ArrowDown" ||
            e.key === "Home" ||
            e.key === "End"
          ) {
            commitValue(Number((e.target as HTMLInputElement).value));
          }
        }}
        className="bubble-range absolute inset-0 z-20 w-full h-full opacity-0"
      />
    </div>
  );
};
