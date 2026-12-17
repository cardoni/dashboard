import React from "react";
import {
  CheckCircle2,
  Cpu,
  Home,
  LayoutDashboard,
  Lightbulb,
  Maximize2,
  Moon,
  Music,
  Search,
  Shield,
  Sun,
  Thermometer,
  WashingMachine,
  Wifi,
  X,
  XCircle,
} from "lucide-react";
import type { DashboardToast } from "../../api/client";
import type { DashboardSnapshot, NavSection } from "../../types/dashboard";
import { StatusChips } from "../ui/StatusChips";

export interface AppShellProps {
  snapshot: DashboardSnapshot | null;
  activeSection: NavSection;
  onNavigate: (section: NavSection) => void;
  connected: boolean;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onOpenCommandPalette: () => void;
  onEnterKiosk: () => void;
  toast?: DashboardToast | null;
  onClearToast?: () => void;
  bottomBar?: React.ReactNode;
  children: React.ReactNode;
}

interface NavItem {
  id: NavSection;
  label: string;
  shortLabel: string;
  icon: React.ReactNode;
}

const NAV_ITEMS: NavItem[] = [
  {
    id: "overview",
    label: "Overview",
    shortLabel: "Home",
    icon: <LayoutDashboard className="w-4 h-4" />,
  },
  {
    id: "security",
    label: "Security",
    shortLabel: "Security",
    icon: <Shield className="w-4 h-4" />,
  },
  {
    id: "climate",
    label: "Climate",
    shortLabel: "Climate",
    icon: <Thermometer className="w-4 h-4" />,
  },
  {
    id: "lights",
    label: "Lights & Scenes",
    shortLabel: "Lights",
    icon: <Lightbulb className="w-4 h-4" />,
  },
  {
    id: "media",
    label: "Media",
    shortLabel: "Media",
    icon: <Music className="w-4 h-4" />,
  },
  {
    id: "appliances",
    label: "Appliances",
    shortLabel: "Laundry",
    icon: <WashingMachine className="w-4 h-4" />,
  },
  {
    id: "network",
    label: "Network",
    shortLabel: "Network",
    icon: <Wifi className="w-4 h-4" />,
  },
  {
    id: "devices",
    label: "Devices",
    shortLabel: "Devices",
    icon: <Cpu className="w-4 h-4" />,
  },
];

export const AppShell: React.FC<AppShellProps> = ({
  snapshot,
  activeSection,
  onNavigate,
  connected,
  darkMode,
  onToggleDarkMode,
  onOpenCommandPalette,
  onEnterKiosk,
  toast,
  onClearToast,
  bottomBar,
  children,
}) => {
  const homeName = snapshot?.home_name ?? "Cardoni Home";
  const mode = snapshot?.mode ?? "demo";

  return (
    <div className="min-h-screen flex bg-transparent text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:fixed lg:inset-y-0 z-30 border-r border-slate-200/80 dark:border-white/[0.07] bg-white/75 dark:bg-[#090e1a]/85 backdrop-blur-xl">
        {/* Brand Header */}
        <div className="h-16 px-5 flex items-center gap-3 border-b border-slate-200/80 dark:border-white/[0.06]">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-indigo-500 to-indigo-600 flex items-center justify-center text-white shadow-md shadow-indigo-500/25">
            <Home className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold tracking-tight truncate">
              {homeName}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Command Center
            </div>
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                  active
                    ? "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border border-indigo-500/25 shadow-sm"
                    : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/80 dark:hover:bg-white/[0.05] border border-transparent"
                }`}
              >
                {item.icon}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Sidebar Footer */}
        <div className="p-3 border-t border-slate-200/80 dark:border-white/[0.06] space-y-2">
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-medium bg-slate-100/80 dark:bg-white/[0.05] hover:bg-slate-200/70 dark:hover:bg-white/[0.09] text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-white/[0.07] transition-colors"
          >
            <span className="inline-flex items-center gap-2">
              <Search className="w-3.5 h-3.5" />
              Quick Search
            </span>
            <kbd className="px-1.5 py-0.5 rounded bg-white/80 dark:bg-white/10 font-mono text-[10px] text-slate-500 dark:text-slate-400">
              ⌘K
            </kbd>
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-60">
        {/* Sticky Top Header */}
        <header className="sticky top-0 z-20 border-b border-slate-200/80 dark:border-white/[0.07] bg-white/75 dark:bg-[#070b14]/80 backdrop-blur-xl">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-3 pb-2.5 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              {/* Left: Mobile brand + status badges */}
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="lg:hidden w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-500 to-indigo-600 flex items-center justify-center text-white flex-shrink-0">
                  <Home className="w-4 h-4" />
                </div>
                <h1 className="text-base sm:text-lg font-semibold tracking-tight truncate">
                  {homeName}
                </h1>

                {/* Live WS status pill */}
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
                    connected
                      ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                      : "bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30"
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      connected ? "bg-emerald-400 animate-pulse" : "bg-amber-400"
                    }`}
                  />
                  <span>{connected ? "Live" : "Reconnecting"}</span>
                </span>

                {/* Demo / HA mode badge */}
                <span
                  className={`hidden sm:inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold uppercase tracking-wider border ${
                    mode === "ha"
                      ? "bg-indigo-500/12 text-indigo-700 dark:text-indigo-300 border-indigo-500/30"
                      : "bg-slate-200/70 dark:bg-white/[0.07] text-slate-600 dark:text-slate-300 border-slate-300/70 dark:border-white/[0.09]"
                  }`}
                >
                  {mode === "ha" ? "Home Assistant" : "Demo Mode"}
                </span>
              </div>

              {/* Right: Header actions */}
              <div className="flex items-center gap-1.5 sm:gap-2 flex-shrink-0">
                <button
                  type="button"
                  onClick={onOpenCommandPalette}
                  aria-label="Open command palette"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium bg-slate-100/90 dark:bg-white/[0.06] hover:bg-slate-200/80 dark:hover:bg-white/[0.11] text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-white/[0.08] transition-colors"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Search</span>
                  <kbd className="hidden md:inline px-1.5 py-0.2 rounded bg-white/80 dark:bg-white/10 font-mono text-[10px] text-slate-500 dark:text-slate-400">
                    ⌘K
                  </kbd>
                </button>

                <button
                  type="button"
                  onClick={onEnterKiosk}
                  aria-label="Enter Kiosk mode"
                  title="Kiosk Wall Display"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-medium bg-slate-100/90 dark:bg-white/[0.06] hover:bg-slate-200/80 dark:hover:bg-white/[0.11] text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-white/[0.08] transition-colors"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Kiosk</span>
                </button>

                <button
                  type="button"
                  onClick={onToggleDarkMode}
                  aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
                  title={darkMode ? "Light Mode" : "Dark Mode"}
                  className="p-2 rounded-xl bg-slate-100/90 dark:bg-white/[0.06] hover:bg-slate-200/80 dark:hover:bg-white/[0.11] text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-white/[0.08] transition-colors"
                >
                  {darkMode ? (
                    <Sun className="w-3.5 h-3.5 text-amber-400" />
                  ) : (
                    <Moon className="w-3.5 h-3.5 text-indigo-600" />
                  )}
                </button>
              </div>
            </div>

            {/* Mushroom-style Status Chips */}
            {snapshot && (
              <StatusChips
                snapshot={snapshot}
                activeSection={activeSection}
                onNavigate={onNavigate}
              />
            )}
          </div>
        </header>

        {/* Main View Content */}
        <main
          className={`flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 ${
            bottomBar ? "pb-40 lg:pb-24" : "pb-24 lg:pb-8"
          }`}
        >
          {children}
        </main>
      </div>

      {/* Persistent Now Playing Bar Slot */}
      {bottomBar && (
        <div className="fixed left-0 right-0 lg:left-60 bottom-16 lg:bottom-0 z-30 pointer-events-none">
          <div className="pointer-events-auto">{bottomBar}</div>
        </div>
      )}

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 h-16 border-t border-slate-200/80 dark:border-white/[0.08] bg-white/90 dark:bg-[#090e1a]/95 backdrop-blur-xl px-1 flex items-center overflow-x-auto no-scrollbar"
      >
        {NAV_ITEMS.map((item) => {
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`flex-1 min-w-[64px] flex flex-col items-center justify-center gap-1 py-1.5 rounded-xl transition-colors ${
                active
                  ? "text-indigo-600 dark:text-indigo-400"
                  : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
              }`}
            >
              {item.icon}
              <span className="text-[10px] font-medium leading-none">
                {item.shortLabel}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Command Feedback Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed z-50 right-4 ${
            bottomBar ? "bottom-36 lg:bottom-20" : "bottom-20 lg:bottom-6"
          } max-w-sm flex items-center gap-2.5 px-4 py-3 rounded-2xl shadow-2xl border backdrop-blur-xl animate-fade-in ${
            toast.ok
              ? "bg-slate-900/95 dark:bg-slate-800/95 text-slate-100 border-emerald-500/35"
              : "bg-rose-950/95 text-rose-100 border-rose-500/45"
          }`}
        >
          {toast.ok ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 flex-shrink-0" />
          ) : (
            <XCircle className="w-4 h-4 text-rose-400 flex-shrink-0" />
          )}
          <span className="text-xs sm:text-sm font-medium leading-snug">
            {toast.message}
          </span>
          {onClearToast && (
            <button
              type="button"
              onClick={onClearToast}
              aria-label="Dismiss notification"
              className="ml-1 p-1 rounded-lg text-slate-400 hover:text-white"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}
    </div>
  );
};
