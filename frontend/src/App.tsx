import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { useDashboard } from "./api/client";
import type { NavSection } from "./types/dashboard";
import { AppShell } from "./components/layout/AppShell";
import { NowPlayingBar } from "./components/layout/NowPlayingBar";
import { CommandPalette } from "./components/ui/CommandPalette";
import { GlassCard } from "./components/ui/GlassCard";
import { KioskOverlay } from "./components/ui/KioskOverlay";
import { OverviewView } from "./components/views/OverviewView";
import { SecurityView } from "./components/views/SecurityView";
import { ClimateView } from "./components/views/ClimateView";
import { LightsView } from "./components/views/LightsView";
import { MediaView } from "./components/views/MediaView";
import { AppliancesView } from "./components/views/AppliancesView";
import { NetworkView } from "./components/views/NetworkView";
import { DevicesView } from "./components/views/DevicesView";

const LoadingSkeleton: React.FC = () => (
  <div className="space-y-5 animate-pulse" aria-label="Loading dashboard">
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {Array.from({ length: 4 }).map((_, idx) => (
        <div
          key={idx}
          className="h-32 rounded-2xl bg-slate-200/70 dark:bg-white/[0.06] border border-slate-200/80 dark:border-white/[0.07]"
        />
      ))}
    </div>
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <div className="lg:col-span-2 h-72 rounded-2xl bg-slate-200/70 dark:bg-white/[0.06] border border-slate-200/80 dark:border-white/[0.07]" />
      <div className="h-72 rounded-2xl bg-slate-200/70 dark:bg-white/[0.06] border border-slate-200/80 dark:border-white/[0.07]" />
    </div>
  </div>
);

export const App: React.FC = () => {
  const {
    snapshot,
    connected,
    loading,
    error,
    lastToast,
    clearToast,
    refresh,
    actions,
  } = useDashboard();

  const [activeSection, setActiveSection] = useState<NavSection>("overview");
  const [kioskMode, setKioskMode] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(true);
  const [retrying, setRetrying] = useState(false);

  // Sync Tailwind dark class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
  }, [darkMode]);

  // Global keyboard shortcuts: Cmd/Ctrl+K toggles CommandPalette, Escape closes overlays
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      } else if (e.key === "Escape") {
        if (commandPaletteOpen) {
          setCommandPaletteOpen(false);
        } else if (kioskMode) {
          setKioskMode(false);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [commandPaletteOpen, kioskMode]);

  const handleToggleDarkMode = useCallback(() => {
    setDarkMode((prev) => !prev);
  }, []);

  const handleToggleKiosk = useCallback(() => {
    setKioskMode((prev) => !prev);
  }, []);

  const handleRetry = useCallback(async () => {
    setRetrying(true);
    try {
      await refresh();
    } finally {
      setRetrying(false);
    }
  }, [refresh]);

  const renderActiveView = () => {
    if (!snapshot) return null;
    switch (activeSection) {
      case "overview":
        return (
          <OverviewView
            snapshot={snapshot}
            actions={actions}
            onNavigate={setActiveSection}
          />
        );
      case "security":
        return <SecurityView snapshot={snapshot} actions={actions} />;
      case "climate":
        return <ClimateView snapshot={snapshot} actions={actions} />;
      case "lights":
        return <LightsView snapshot={snapshot} actions={actions} />;
      case "media":
        return <MediaView snapshot={snapshot} actions={actions} />;
      case "appliances":
        return <AppliancesView snapshot={snapshot} actions={actions} />;
      case "network":
        return <NetworkView snapshot={snapshot} actions={actions} />;
      case "devices":
        return <DevicesView snapshot={snapshot} actions={actions} />;
    }
  };

  const bottomBar =
    snapshot && snapshot.media_players.length > 0 ? (
      <NowPlayingBar
        players={snapshot.media_players}
        onControlMedia={actions.controlMedia}
        onOpenMedia={() => setActiveSection("media")}
      />
    ) : undefined;

  return (
    <>
      <AppShell
        snapshot={snapshot}
        activeSection={activeSection}
        onNavigate={setActiveSection}
        connected={connected}
        darkMode={darkMode}
        onToggleDarkMode={handleToggleDarkMode}
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
        onEnterKiosk={() => setKioskMode(true)}
        toast={lastToast}
        onClearToast={clearToast}
        bottomBar={bottomBar}
      >
        {/* Non-blocking error banner when stale snapshot exists */}
        {error && snapshot && (
          <div className="mb-4">
            <GlassCard highlight="rose" padding="sm">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2.5 min-w-0">
                  <AlertTriangle className="w-4 h-4 text-rose-500 dark:text-rose-400 flex-shrink-0" />
                  <span className="text-xs sm:text-sm text-slate-800 dark:text-slate-200 truncate">
                    Connection issue: {error}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={retrying}
                  onClick={() => void handleRetry()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white transition-colors disabled:opacity-60"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${retrying ? "animate-spin" : ""}`}
                  />
                  <span>{retrying ? "Retrying..." : "Retry"}</span>
                </button>
              </div>
            </GlassCard>
          </div>
        )}

        {/* Initial loading state */}
        {loading && !snapshot ? (
          <LoadingSkeleton />
        ) : !snapshot ? (
          /* Initial error state when backend is unreachable */
          <GlassCard highlight="rose" padding="lg" className="max-w-lg mx-auto mt-10">
            <div className="flex flex-col items-center text-center py-4">
              <div className="w-12 h-12 rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-500 dark:text-rose-400 mb-4">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Unable to Reach Cardoni Home Backend
              </h2>
              <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1.5 max-w-sm">
                {error || "The dashboard server is not responding yet. Check that the backend service is running and try again."}
              </p>
              <button
                type="button"
                disabled={retrying}
                onClick={() => void handleRetry()}
                className="mt-5 inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-semibold bg-indigo-600 hover:bg-indigo-500 text-white shadow-md shadow-indigo-600/25 transition-all disabled:opacity-60"
              >
                <RefreshCw
                  className={`w-4 h-4 ${retrying ? "animate-spin" : ""}`}
                />
                <span>{retrying ? "Reconnecting..." : "Retry Connection"}</span>
              </button>
            </div>
          </GlassCard>
        ) : (
          renderActiveView()
        )}
      </AppShell>

      <CommandPalette
        open={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        snapshot={snapshot}
        onNavigate={setActiveSection}
        onToggleLight={(lightId, nextOn) =>
          actions.controlLight(lightId, { is_on: nextOn })
        }
        onActivateScene={actions.activateScene}
        onArmAlarm={(action) => actions.controlAlarm(action)}
        onToggleKiosk={handleToggleKiosk}
        onToggleTheme={handleToggleDarkMode}
      />

      <KioskOverlay
        open={kioskMode}
        snapshot={snapshot}
        onExit={() => setKioskMode(false)}
        onNavigate={setActiveSection}
      />
    </>
  );
};

export default App;
