import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Cpu,
  LayoutDashboard,
  Lightbulb,
  Maximize2,
  Moon,
  Music,
  Search,
  Shield,
  Sparkles,
  Thermometer,
  WashingMachine,
  Wifi,
  X,
} from "lucide-react";
import type { DashboardSnapshot, NavSection } from "../../types/dashboard";

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  snapshot: DashboardSnapshot | null;
  onNavigate: (section: NavSection, roomId?: string) => void;
  onToggleLight: (lightId: string, nextOn: boolean) => void | Promise<unknown>;
  onActivateScene: (sceneId: string) => void | Promise<unknown>;
  onArmAlarm: (action: "arm_home" | "arm_away") => void | Promise<unknown>;
  onToggleKiosk: () => void;
  onToggleTheme?: () => void;
}

interface PaletteItem {
  id: string;
  category: "Navigate" | "Scene" | "Light" | "Security" | "System";
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
  keywords: string;
  run: () => void;
}

const NAV_COMMANDS: Array<{
  section: NavSection;
  label: string;
  subtitle: string;
  icon: React.ReactNode;
}> = [
  {
    section: "overview",
    label: "Overview",
    subtitle: "Home summary & room cards",
    icon: <LayoutDashboard className="w-4 h-4" />,
  },
  {
    section: "security",
    label: "Security",
    subtitle: "Ring cameras, sensors & alarm",
    icon: <Shield className="w-4 h-4" />,
  },
  {
    section: "climate",
    label: "Climate & Thermostats",
    subtitle: "HVAC targets & room temperatures",
    icon: <Thermometer className="w-4 h-4" />,
  },
  {
    section: "lights",
    label: "Lights & Scenes",
    subtitle: "Dimming, color temp & scenes",
    icon: <Lightbulb className="w-4 h-4" />,
  },
  {
    section: "media",
    label: "Media & Speakers",
    subtitle: "Now playing & multi-room grouping",
    icon: <Music className="w-4 h-4" />,
  },
  {
    section: "appliances",
    label: "Appliances",
    subtitle: "Washer, dryer & dishwasher status",
    icon: <WashingMachine className="w-4 h-4" />,
  },
  {
    section: "network",
    label: "Network & Host",
    subtitle: "WAN latency, speedtest & Mac mini health",
    icon: <Wifi className="w-4 h-4" />,
  },
  {
    section: "devices",
    label: "IoT Devices & Watchdog",
    subtitle: "Locks, covers, plugs & battery health",
    icon: <Cpu className="w-4 h-4" />,
  },
];

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  snapshot,
  onNavigate,
  onToggleLight,
  onActivateScene,
  onArmAlarm,
  onToggleKiosk,
  onToggleTheme,
}) => {
  const [query, setQuery] = useState("");
  const [selectedIdx, setSelectedIdx] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setSelectedIdx(0);
      const sheet = dialog.current;
      if (sheet?.showModal) sheet.showModal();
      else sheet?.setAttribute("open", "");
      inputRef.current?.focus();
      return () => sheet?.close?.();
    }
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const list: PaletteItem[] = [];

    // Navigation views
    for (const nav of NAV_COMMANDS) {
      list.push({
        id: `nav-${nav.section}`,
        category: "Navigate",
        title: `Go to ${nav.label}`,
        subtitle: nav.subtitle,
        icon: nav.icon,
        keywords: `${nav.section} ${nav.label} ${nav.subtitle} view page`,
        run: () => onNavigate(nav.section),
      });
    }

    // Keep live alarm changes in the dedicated security view.
    if (snapshot?.mode === "demo")
      list.push(
        {
          id: "sec-arm-home",
          category: "Security",
          title: "Arm Ring Alarm — Home",
          subtitle: "Perimeter sensors active, interior motion bypassed",
          icon: <Shield className="w-4 h-4 text-emerald-400" />,
          keywords: "alarm arm home security ring perimeter night",
          run: () => {
            void onArmAlarm("arm_home");
          },
        },
        {
          id: "sec-arm-away",
          category: "Security",
          title: "Arm Ring Alarm — Away",
          subtitle: "Full perimeter and interior security",
          icon: <Shield className="w-4 h-4 text-indigo-400" />,
          keywords: "alarm arm away security ring leave",
          run: () => {
            void onArmAlarm("arm_away");
          },
        },
      );

    for (const room of snapshot?.rooms ?? []) {
      if (!room.lights_total) continue;
      list.push({
        id: "room-" + room.id,
        category: "Navigate",
        title: room.name,
        subtitle: [room.floor, "Room lighting"].filter(Boolean).join(" · "),
        icon: <Lightbulb size={16} />,
        keywords: "lights area " + room.name,
        run: () => onNavigate("lights", room.id),
      });
    }
    for (const zone of snapshot?.light_zones ?? []) {
      list.push({
        id: zone.id,
        category: "Navigate",
        title: zone.name,
        subtitle: "Hue zone · " + zone.light_ids.length + " lights",
        icon: <Lightbulb size={16} />,
        keywords: "lighting area group",
        run: () => onNavigate("lights", zone.id),
      });
    }
    // Scenes
    if (snapshot) {
      for (const scene of snapshot.scenes) {
        if (scene.online === false) continue;
        list.push({
          id: `scene-${scene.id}`,
          category: "Scene",
          title: `Activate Scene: ${scene.name}`,
          subtitle: scene.description || "Lighting & ambiance preset",
          icon: <Sparkles className="w-4 h-4 text-amber-400" />,
          keywords: `scene activate ${scene.name} ${scene.description}`,
          run: () => {
            void onActivateScene(scene.id);
          },
        });
      }

      // Lights
      for (const light of snapshot.lights) {
        if (light.online === false) continue;
        const nextOn = !light.is_on;
        list.push({
          id: `light-${light.id}`,
          category: "Light",
          title: `${nextOn ? "Turn On" : "Turn Off"} ${light.name}`,
          subtitle: light.is_on ? `Currently On · ${light.brightness_pct}%` : "Currently Off",
          icon: <Lightbulb className={`w-4 h-4 ${light.is_on ? "text-amber-400" : "text-slate-400"}`} />,
          keywords: `light toggle lamp ${light.name} ${light.room_id} ${light.is_on ? "on" : "off"}`,
          run: () => {
            void onToggleLight(light.id, nextOn);
          },
        });
      }
    }

    // System actions
    list.push({
      id: "sys-kiosk",
      category: "System",
      title: "Toggle Kiosk Wall Display",
      subtitle: "Ambient full-screen clock, weather & status overlay",
      icon: <Maximize2 className="w-4 h-4 text-indigo-400" />,
      keywords: "kiosk wall display ambient fullscreen magicmirror",
      run: () => onToggleKiosk(),
    });

    if (onToggleTheme) {
      list.push({
        id: "sys-theme",
        category: "System",
        title: "Toggle Dark / Light Theme",
        subtitle: "Switch dashboard appearance",
        icon: <Moon className="w-4 h-4 text-slate-400" />,
        keywords: "theme dark light mode appearance",
        run: () => onToggleTheme(),
      });
    }

    return list;
  }, [snapshot, onNavigate, onArmAlarm, onActivateScene, onToggleLight, onToggleKiosk, onToggleTheme]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 14);
    const terms = q.split(/\s+/);
    return items
      .filter((item) => {
        const haystack =
          `${item.title} ${item.subtitle ?? ""} ${item.category} ${item.keywords}`.toLowerCase();
        return terms.every((t) => haystack.includes(t));
      })
      .slice(0, 16);
  }, [items, query]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || (e.repeat && e.key === "Enter")) return;
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setSelectedIdx((prev) => (filtered.length === 0 ? 0 : (prev + 1) % filtered.length));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setSelectedIdx((prev) =>
          filtered.length === 0 ? 0 : (prev - 1 + filtered.length) % filtered.length,
        );
      } else if (e.key === "Enter" && e.target === inputRef.current && filtered[selectedIdx]) {
        e.preventDefault();
        filtered[selectedIdx].run();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, filtered, selectedIdx, onClose]);

  useEffect(() => {
    if (open)
      document
        .querySelector('[role="option"][aria-selected="true"]')
        ?.scrollIntoView?.({ block: "nearest" });
  }, [open, selectedIdx]);
  if (!open) return null;

  return (
    <dialog
      ref={dialog}
      className="command-sheet fixed inset-0 flex items-start justify-center pt-[12dvh] px-4 bg-transparent animate-fade-in"
      aria-modal="true"
      aria-label="Command palette"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-[var(--card)] border border-slate-200 dark:border-white/10 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search input */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-200 dark:border-white/[0.08]">
          <Search className="w-4 h-4 text-slate-400 flex-shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search commands"
            placeholder="Search rooms, lights and scenes…"
            className="w-full bg-transparent text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close command palette"
            className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Results */}
        <div className="max-h-[55dvh] overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              No matching commands for &ldquo;{query}&rdquo;
            </div>
          ) : (
            <ul role="listbox">
              {filtered.map((item, idx) => {
                const active = idx === selectedIdx;
                return (
                  <li key={item.id} role="option" aria-selected={active}>
                    <button
                      type="button"
                      onMouseEnter={() => setSelectedIdx(idx)}
                      onClick={() => {
                        item.run();
                        onClose();
                      }}
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition-colors ${
                        active
                          ? "bg-[var(--active)] text-[var(--accent)]"
                          : "text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.05]"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span className="flex-shrink-0 w-8 h-8 rounded-lg flex items-center justify-center bg-slate-100 dark:bg-white/[0.06] border border-slate-200/70 dark:border-white/[0.06]">
                          {item.icon}
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-medium truncate">{item.title}</div>
                          {item.subtitle && (
                            <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                              {item.subtitle}
                            </div>
                          )}
                        </div>
                      </div>
                      <span className="flex-shrink-0 text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-md bg-slate-100 dark:bg-white/[0.07] text-slate-500 dark:text-slate-400">
                        {item.category}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* Footer hints */}
        <div className="px-4 py-2 border-t border-slate-200 dark:border-white/[0.08] flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-white/[0.02]">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-white/10 font-mono text-[10px]">
                ↑↓
              </kbd>{" "}
              navigate
            </span>
            <span>
              <kbd className="px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-white/10 font-mono text-[10px]">
                ↵
              </kbd>{" "}
              select
            </span>
          </div>
          <span>
            <kbd className="px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-white/10 font-mono text-[10px]">
              ESC
            </kbd>{" "}
            close
          </span>
        </div>
      </div>
    </dialog>
  );
};
