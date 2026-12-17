import React from "react";

export type GlassHighlight = "none" | "emerald" | "amber" | "rose" | "indigo";

export interface GlassCardProps {
  title?: string;
  subtitle?: string;
  icon?: React.ReactNode;
  action?: React.ReactNode;
  highlight?: GlassHighlight;
  padding?: "none" | "sm" | "md" | "lg";
  className?: string;
  onClick?: () => void;
  children?: React.ReactNode;
}

const HIGHLIGHT_STYLES: Record<GlassHighlight, string> = {
  none: "border-slate-200/80 dark:border-white/[0.08]",
  emerald:
    "border-emerald-500/40 dark:border-emerald-400/35 ring-1 ring-emerald-500/15 bg-gradient-to-br from-emerald-500/[0.07] via-transparent to-transparent",
  amber:
    "border-amber-500/40 dark:border-amber-400/35 ring-1 ring-amber-500/15 bg-gradient-to-br from-amber-500/[0.08] via-transparent to-transparent",
  rose:
    "border-rose-500/45 dark:border-rose-400/40 ring-1 ring-rose-500/20 bg-gradient-to-br from-rose-500/[0.09] via-transparent to-transparent",
  indigo:
    "border-indigo-500/40 dark:border-indigo-400/35 ring-1 ring-indigo-500/15 bg-gradient-to-br from-indigo-500/[0.08] via-transparent to-transparent",
};

const PADDING_STYLES: Record<NonNullable<GlassCardProps["padding"]>, string> = {
  none: "",
  sm: "p-3.5",
  md: "p-5",
  lg: "p-6",
};

export const GlassCard: React.FC<GlassCardProps> = ({
  title,
  subtitle,
  icon,
  action,
  highlight = "none",
  padding = "md",
  className = "",
  onClick,
  children,
}) => {
  const interactive = Boolean(onClick);
  const hasHeader = Boolean(title || subtitle || icon || action);

  return (
    <div
      role={interactive ? "button" : undefined}
      tabIndex={interactive ? 0 : undefined}
      onClick={onClick}
      onKeyDown={
        interactive
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onClick?.();
              }
            }
          : undefined
      }
      className={[
        "rounded-2xl bg-white/80 dark:bg-slate-900/65 backdrop-blur-xl border shadow-glass-light dark:shadow-glass transition-all duration-150",
        HIGHLIGHT_STYLES[highlight],
        PADDING_STYLES[padding],
        interactive
          ? "cursor-pointer hover:bg-white/95 dark:hover:bg-slate-900/80 hover:border-slate-300 dark:hover:border-white/[0.16] active:scale-[0.995] focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/70"
          : "",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {hasHeader && (
        <div className="flex items-start justify-between gap-3 mb-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            {icon && (
              <div className="flex-shrink-0 flex items-center justify-center w-9 h-9 rounded-xl bg-slate-100 dark:bg-white/[0.06] text-slate-700 dark:text-slate-200 border border-slate-200/70 dark:border-white/[0.06]">
                {icon}
              </div>
            )}
            <div className="min-w-0">
              {title && (
                <h3 className="text-sm font-semibold tracking-tight text-slate-900 dark:text-slate-100 truncate">
                  {title}
                </h3>
              )}
              {subtitle && (
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                  {subtitle}
                </p>
              )}
            </div>
          </div>
          {action && <div className="flex-shrink-0">{action}</div>}
        </div>
      )}
      {children}
    </div>
  );
};
