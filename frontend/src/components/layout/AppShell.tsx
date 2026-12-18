import { useEffect, useRef } from "react";
import {
  CheckCircle2,
  Cpu,
  Ellipsis,
  House,
  Lightbulb,
  LockKeyhole,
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
  onLock: () => void;
  children: React.ReactNode;
}

const navigation = [
  ["overview", "Overview", House],
  ["lights", "Lights", Lightbulb],
  ["climate", "Climate", Thermometer],
  ["security", "Security", Shield],
  ["appliances", "Laundry", WashingMachine],
  ["media", "Media", Music],
  ["network", "Network", Wifi],
  ["devices", "Devices", Cpu],
] as const;

const moreSections = navigation.filter(([id]) => ["climate", "media", "network", "devices"].includes(id));

export function AppShell({
  snapshot,
  activeSection,
  onNavigate,
  connected,
  darkMode,
  onToggleDarkMode,
  onOpenCommandPalette,
  onEnterKiosk,
  onLock,
  toast,
  onClearToast,
  bottomBar,
  children,
}: AppShellProps) {
  const nav = useRef<HTMLElement>(null);
  const sheet = useRef<HTMLDialogElement>(null);
  const moreActive = moreSections.some(([id]) => id === activeSection);
  const title = navigation.find(([id]) => id === activeSection)?.[1];
  const live = snapshot?.mode === "ha";
  const status = !snapshot
    ? "Connecting"
    : !live
      ? "Demo home"
      : !snapshot.host.ha_connected
        ? "Hub offline"
        : connected
          ? "Live"
          : "Reconnecting";
  useEffect(() => {
    nav.current?.querySelector("[aria-current]")?.scrollIntoView?.({ inline: "nearest", block: "nearest" });
  }, [activeSection]);
  return (
    <div className="home-shell">
      <aside className="rail">
        <div className="brand">
          <img src="/home.svg" alt="" width="36" height="36" />
          <div>
            <strong>{snapshot?.home_name ?? "Home"}</strong>
            <small data-status={status}>{status}</small>
          </div>
        </div>
        <nav aria-label="Main navigation" ref={nav} className="no-scrollbar">
          {navigation.map(([id, label, Icon]) => (
            <button
              key={id}
              className={moreSections.some(([key]) => key === id) ? "wide-tab" : undefined}
              onClick={() => onNavigate(id)}
              aria-current={id === activeSection ? "page" : undefined}
            >
              <Icon size={19} strokeWidth={1.8} />
              {label}
            </button>
          ))}
          <button
            className="more-tab"
            aria-haspopup="dialog"
            aria-current={moreActive ? "page" : undefined}
            onClick={() => sheet.current?.showModal()}
          >
            <Ellipsis size={20} />
            More
          </button>
        </nav>
        <dialog
          className="nav-sheet"
          ref={sheet}
          aria-labelledby="more-heading"
          onClick={(e) => {
            if (e.target === sheet.current) sheet.current.close();
          }}
        >
          <div>
            <header>
              <h2 id="more-heading">More</h2>
              <button aria-label="Close menu" onClick={() => sheet.current?.close()}>
                <X size={20} />
              </button>
            </header>
            {moreSections.map(([id, label, Icon]) => (
              <button
                key={id}
                aria-current={activeSection === id ? "page" : undefined}
                onClick={() => {
                  sheet.current?.close();
                  onNavigate(id);
                }}
              >
                <Icon size={20} />
                {label}
              </button>
            ))}
          </div>
        </dialog>
        {bottomBar}
      </aside>
      <main className="home-main">
        <header className="topbar">
          <h1>{title}</h1>
          <span className="compact-state" data-status={status}>
            {status}
          </span>
          <div className="tools">
            <button
              onClick={onOpenCommandPalette}
              aria-label="Search commands"
              title="Search commands (⌘ K)"
            >
              <Search />
              <kbd>⌘ K</kbd>
            </button>
            <button onClick={onToggleDarkMode} aria-label={darkMode ? "Use light mode" : "Use dark mode"}>
              {darkMode ? <Sun /> : <Moon />}
            </button>
            <button onClick={onEnterKiosk} aria-label="Open wall display" title="Wall display">
              <Maximize2 />
            </button>
            {live && (
              <button onClick={onLock} aria-label="Sign out" title="Sign out">
                <LockKeyhole />
              </button>
            )}
          </div>
        </header>
        {children}
      </main>
      {toast && (
        <div className="feedback" role={toast.ok ? "status" : "alert"}>
          {toast.ok ? <CheckCircle2 color="#76daac" /> : <XCircle color="#ff9487" />}
          <span>{toast.message}</span>
          <button onClick={onClearToast} aria-label="Dismiss message">
            <X size={18} />
          </button>
        </div>
      )}
    </div>
  );
}
