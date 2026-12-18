import { AudioLines, Pause, Play, SkipBack, SkipForward } from "lucide-react";
import type { MediaCommandPayload } from "../../api/client";
import type { MediaPlayer } from "../../types/dashboard";

export interface NowPlayingBarProps {
  players: MediaPlayer[];
  onControlMedia: (playerId: string, cmd: MediaCommandPayload) => void | Promise<unknown>;
  onOpenMedia: () => void;
  className?: string;
}

export function NowPlayingBar({ players, onControlMedia, onOpenMedia }: NowPlayingBarProps) {
  const player =
    players.find((p) => p.online !== false && p.state === "playing") ??
    players.find((p) => p.online !== false && p.state === "paused" && p.media_title);
  if (!player) return null;
  const playing = player.state === "playing";
  const supports = (action: string) =>
    player.supported_actions == null || player.supported_actions.includes(action);
  return (
    <section aria-label="Now playing controls" className="player">
      <button onClick={onOpenMedia} className="track">
        <span>
          <AudioLines size={21} />
        </span>
        <strong>{player.media_title || player.name}</strong>
        <small>{player.media_artist || player.name}</small>
      </button>
      <div>
        {supports("previous") && (
          <button
            onClick={() => void onControlMedia(player.id, { action: "previous" })}
            aria-label="Previous track"
          >
            <SkipBack />
          </button>
        )}
        {supports(playing ? "pause" : "play") && (
          <button
            onClick={() => void onControlMedia(player.id, { action: playing ? "pause" : "play" })}
            aria-label={playing ? "Pause playback" : "Play"}
          >
            {playing ? <Pause /> : <Play />}
          </button>
        )}
        {supports("next") && (
          <button
            onClick={() => void onControlMedia(player.id, { action: "next" })}
            aria-label="Next track"
          >
            <SkipForward />
          </button>
        )}
      </div>
    </section>
  );
}
