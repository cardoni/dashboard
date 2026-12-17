import React, { useEffect, useState } from "react";
import {
  Music,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Users,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { MediaCommandPayload } from "../../api/client";
import type { MediaPlayer } from "../../types/dashboard";

export interface NowPlayingBarProps {
  players: MediaPlayer[];
  onControlMedia: (
    playerId: string,
    cmd: MediaCommandPayload
  ) => void | Promise<unknown>;
  onOpenMedia: () => void;
  className?: string;
}

export const NowPlayingBar: React.FC<NowPlayingBarProps> = ({
  players,
  onControlMedia,
  onOpenMedia,
  className = "",
}) => {
  const activePlayer =
    players.find((p) => p.state === "playing") ??
    players.find((p) => p.state === "paused" && p.media_title) ??
    players.find((p) => p.media_title) ??
    players[0] ??
    null;

  const [volDraft, setVolDraft] = useState<number>(activePlayer?.volume_pct ?? 35);

  useEffect(() => {
    if (activePlayer) {
      setVolDraft(activePlayer.volume_pct);
    }
  }, [activePlayer?.id, activePlayer?.volume_pct]);

  if (!activePlayer) return null;

  const isPlaying = activePlayer.state === "playing";
  const groupCount = activePlayer.group_members.length;
  const speakerLabel =
    groupCount > 1
      ? `${activePlayer.name} + ${groupCount - 1}`
      : activePlayer.name;

  return (
    <div
      className={`border-t border-slate-200/80 dark:border-white/[0.08] bg-white/90 dark:bg-[#0c1324]/92 backdrop-blur-xl px-4 sm:px-6 py-2.5 shadow-2xl ${className}`}
      role="region"
      aria-label="Now playing controls"
    >
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-3 sm:gap-5">
        {/* Track & Speaker Info */}
        <button
          type="button"
          onClick={onOpenMedia}
          className="flex items-center gap-3 min-w-0 text-left group"
        >
          <div className="relative w-10 h-10 rounded-xl overflow-hidden flex-shrink-0 bg-gradient-to-br from-indigo-500/25 to-emerald-500/20 border border-slate-200/80 dark:border-white/10 flex items-center justify-center">
            {activePlayer.media_artwork_url ? (
              <img
                src={activePlayer.media_artwork_url}
                alt={activePlayer.media_album ?? activePlayer.media_title ?? "Artwork"}
                className="w-full h-full object-cover"
              />
            ) : (
              <Music className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
            )}
            {isPlaying && (
              <span className="absolute bottom-1 right-1 w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-slate-900 animate-pulse" />
            )}
          </div>
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 truncate group-hover:text-indigo-500 dark:group-hover:text-indigo-300 transition-colors">
              {activePlayer.media_title ?? "Ready to play"}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {activePlayer.media_artist
                ? `${activePlayer.media_artist} · `
                : ""}
              <span className="text-indigo-600 dark:text-indigo-300 font-medium">
                {speakerLabel}
              </span>
            </div>
          </div>
        </button>

        {/* Transport Controls */}
        <div className="flex items-center gap-1 sm:gap-2 flex-shrink-0">
          <button
            type="button"
            aria-label="Previous track"
            onClick={() =>
              void onControlMedia(activePlayer.id, { action: "previous" })
            }
            className="p-2 rounded-full text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.08] transition-colors"
          >
            <SkipBack className="w-4 h-4" />
          </button>

          <button
            type="button"
            aria-label={isPlaying ? "Pause playback" : "Play"}
            onClick={() =>
              void onControlMedia(activePlayer.id, {
                action: isPlaying ? "pause" : "play",
              })
            }
            className="w-9 h-9 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white flex items-center justify-center shadow-md shadow-indigo-600/30 transition-all active:scale-95"
          >
            {isPlaying ? (
              <Pause className="w-4 h-4" />
            ) : (
              <Play className="w-4 h-4 ml-0.5" />
            )}
          </button>

          <button
            type="button"
            aria-label="Next track"
            onClick={() =>
              void onControlMedia(activePlayer.id, { action: "next" })
            }
            className="p-2 rounded-full text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.08] transition-colors"
          >
            <SkipForward className="w-4 h-4" />
          </button>
        </div>

        {/* Volume & Group Speakers */}
        <div className="hidden md:flex items-center gap-3 flex-shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label={activePlayer.is_muted ? "Unmute" : "Mute"}
              onClick={() =>
                void onControlMedia(activePlayer.id, {
                  action: activePlayer.is_muted ? "unmute" : "mute",
                })
              }
              className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-white/[0.07] transition-colors"
            >
              {activePlayer.is_muted || volDraft === 0 ? (
                <VolumeX className="w-4 h-4" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
            <input
              type="range"
              aria-label="Speaker volume"
              min={0}
              max={100}
              value={activePlayer.is_muted ? 0 : volDraft}
              onChange={(e) => setVolDraft(Number(e.target.value))}
              onPointerUp={(e) =>
                void onControlMedia(activePlayer.id, {
                  action: "set_volume",
                  volume_pct: Number((e.target as HTMLInputElement).value),
                })
              }
              onKeyUp={(e) => {
                if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
                  void onControlMedia(activePlayer.id, {
                    action: "set_volume",
                    volume_pct: Number((e.target as HTMLInputElement).value),
                  });
                }
              }}
              className="compact-range w-24 lg:w-28"
            />
            <span className="text-[11px] font-medium tabular-nums text-slate-500 dark:text-slate-400 w-7 text-right">
              {activePlayer.is_muted ? 0 : volDraft}%
            </span>
          </div>

          <button
            type="button"
            onClick={onOpenMedia}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium bg-indigo-500/12 hover:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border border-indigo-500/25 transition-colors"
          >
            <Users className="w-3.5 h-3.5" />
            <span>Group Speakers</span>
          </button>
        </div>
      </div>
    </div>
  );
};
