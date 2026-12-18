import { useState } from "react";
import { AudioLines, Check, Pause, Play, SkipBack, SkipForward, Volume2, VolumeX } from "lucide-react";
import type { MediaCommandPayload } from "../../api/client";
import type { MediaPlayer } from "../../types/dashboard";
import { BubbleSlider } from "../ui/BubbleSlider";
import { GlassCard } from "../ui/GlassCard";
import { Empty, humanize, roomName, Summary, useCommand, type ViewProps } from "./controls";

export type MediaViewProps = ViewProps;

function time(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

function Speaker({ player, snapshot, actions }: ViewProps & { player: MediaPlayer }) {
  const { busy, run } = useCommand();
  const {
    id,
    name,
    state,
    is_muted,
    source,
    volume_pct,
    media_duration_s: duration,
    media_position_s: position,
  } = player;
  const online = player.online !== false;
  const permits = (action: MediaCommandPayload["action"]) =>
    online && (snapshot.mode === "demo" || player.supported_actions?.includes(action));
  const control = (command: MediaCommandPayload) => void run(() => actions.controlMedia(id, command));
  const playback = state === "playing" ? "pause" : "play";
  const mute = is_muted ? "unmute" : "mute";
  const leader = snapshot.media_players.find((p) => p.id === player.group_leader_id);
  const system = player.ecosystem === "airplay" ? "AirPlay" : humanize(player.ecosystem);
  return (
    <GlassCard>
      <section className="space-y-4" aria-label={name}>
        <div className="detail-row">
          <div>
            <h3>{name}</h3>
            <p className="detail-note">
              {roomName(snapshot, player.room_id)} · {system}
            </p>
          </div>
          <span className={online && state === "playing" ? "detail-warm" : "detail-note"}>
            {online ? humanize(state) : "Offline"}
          </span>
        </div>
        {online && (
          <>
            {player.group_read_only ? (
              <p className="detail-note">This group includes unavailable or unmanaged speakers. Edit it in Home Assistant.</p>
            ) : leader && (
              <p className="detail-note">
                {leader.id === id
                  ? `Leading ${player.group_members.length} speakers`
                  : `Grouped with ${leader.name}`}
              </p>
            )}
            {player.media_title && (
              <div className="detail-rule pt-4">
                <p className="text-lg tracking-tight font-medium">{player.media_title}</p>
                <p className="detail-note">
                  {[player.media_artist, player.media_album, source].filter(Boolean).join(" · ")}
                </p>
                {position != null && duration != null && duration > 0 && (
                  <div className="mt-3 detail-warm">
                    <div className="detail-track">
                      <div style={{ width: `${Math.max(0, Math.min(position / duration, 1)) * 100}%` }} />
                    </div>
                    <p className="detail-row detail-note mt-1">
                      <span>{time(position)}</span>
                      <span>{time(duration)}</span>
                    </p>
                  </div>
                )}
              </div>
            )}
            <div className="flex justify-center flex-wrap gap-2 empty:hidden">
              {permits("previous") && (
                <button
                  type="button"
                  className="detail-button"
                  disabled={busy}
                  aria-label="Previous track"
                  onClick={() => control({ action: "previous" })}
                >
                  <SkipBack size={18} aria-hidden />
                </button>
              )}
              {permits(playback) && (
                <button
                  type="button"
                  className="detail-button primary"
                  disabled={busy}
                  aria-label={humanize(playback)}
                  onClick={() => control({ action: playback })}
                >
                  {playback === "play" ? <Play size={20} aria-hidden /> : <Pause size={20} aria-hidden />}
                </button>
              )}
              {permits("next") && (
                <button
                  type="button"
                  className="detail-button"
                  disabled={busy}
                  aria-label="Next track"
                  onClick={() => control({ action: "next" })}
                >
                  <SkipForward size={18} aria-hidden />
                </button>
              )}
              {permits(mute) && (
                <button
                  type="button"
                  className="detail-button"
                  disabled={busy}
                  aria-label={humanize(mute)}
                  onClick={() => control({ action: mute })}
                >
                  {is_muted ? <VolumeX size={18} aria-hidden /> : <Volume2 size={18} aria-hidden />}
                </button>
              )}
            </div>
            {volume_pct != null &&
              (permits("set_volume") ? (
                <BubbleSlider
                  label={is_muted ? "Muted" : "Volume"}
                  value={volume_pct}
                  unit="%"
                  disabled={busy}
                  accent="amber"
                  onCommit={(value) => control({ action: "set_volume", volume_pct: value })}
                />
              ) : (
                <p className="detail-note">{is_muted ? "Muted" : `Volume ${volume_pct}%`}</p>
              ))}
            {permits("select_source") && player.source_list.length ? (
              <label className="block">
                <span className="detail-note block mb-1">Source</span>
                <select
                  className="detail-field"
                  disabled={busy}
                  value={source ?? ""}
                  onChange={(e) => control({ action: "select_source", source: e.target.value })}
                >
                  {(!source || !player.source_list.includes(source)) && (
                    <option value={source ?? ""} disabled>
                      {source || "Choose source"}
                    </option>
                  )}
                  {player.source_list.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              source && !player.media_title && <p className="detail-note">Source · {source}</p>
            )}
          </>
        )}
      </section>
    </GlassCard>
  );
}

function Groups({ snapshot, actions }: ViewProps) {
  const { busy, run } = useCommand();
  const candidates = snapshot.media_players.filter(
    (p) => p.online !== false && p.supports_grouping && !p.group_read_only,
  );
  const leaders = candidates.filter((p) => !p.group_leader_id || p.group_leader_id === p.id);
  const groups = leaders.filter((p) => p.group_members.length > 1);
  const [leaderId, setLeaderId] = useState<string | null>(null);
  const [draft, setDraft] = useState<string[] | null>(null);
  const leader =
    leaders.find((p) => p.id === leaderId) ??
    groups[0] ??
    leaders.find((p) => p.state === "playing") ??
    leaders[0];

  if (!leader || candidates.length < 2) return null;
  const options = candidates.filter(
    (p) =>
      p.id !== leader.id &&
      p.ecosystem === leader.ecosystem &&
      (p.grouping_platform ?? null) === (leader.grouping_platform ?? null) &&
      (!p.group_leader_id || p.group_leader_id === leader.id),
  );
  const selected = draft && leaderId === leader.id ? draft : leader.group_members;
  const members = options.filter((p) => selected.includes(p.id)).map((p) => p.id);
  const downstairs = (p: MediaPlayer) => {
    const room = snapshot.rooms.find((r) => r.id === p.room_id);
    return /main|downstairs|first|1st|ground/i.test(room?.floor ?? "");
  };
  const lower = options.filter(downstairs);
  const change = (next: string[]) => {
    setLeaderId(leader.id);
    setDraft(next);
  };
  const apply = async (followers: string[]) => {
    if (await run(() => actions.setMediaGroup(leader.id, [leader.id, ...followers]))) {
      setDraft(null);
    }
  };
  const ungroup = async () => {
    const ok = await run(async () => {
      for (const group of groups) {
        const result = await actions.setMediaGroup(group.id, [group.id]);
        if (!result.ok) return result;
      }
      return { ok: true, message: "Ungrouped" };
    });
    if (ok) setDraft(null);
  };

  return (
    <GlassCard>
      <div className="space-y-4">
        <div className="detail-row">
          <h2>Speaker groups</h2>
          <div className="flex gap-2 flex-wrap">
            {options.length > 0 && (
              <button
                type="button"
                className="detail-button"
                disabled={busy}
                onClick={() => void apply(options.map((p) => p.id))}
              >
                All compatible
              </button>
            )}
            {downstairs(leader) && lower.length > 0 && (
              <button
                type="button"
                className="detail-button"
                disabled={busy}
                onClick={() => void apply(lower.map((p) => p.id))}
              >
                Downstairs
              </button>
            )}
            {groups.length > 0 && (
              <button
                type="button"
                className="detail-button"
                disabled={busy}
                onClick={() => void ungroup()}
              >
                Ungroup all
              </button>
            )}
          </div>
        </div>
        <div className="detail-grid">
          <label>
            <span className="detail-note block mb-2">Play from</span>
            <select
              className="detail-field"
              disabled={busy}
              value={leader.id}
              onChange={(event) => {
                setLeaderId(event.target.value);
                setDraft(null);
              }}
            >
              {leaders.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <fieldset className="min-w-0" disabled={busy}>
            <legend className="detail-note mb-2">Also play on</legend>
            <div className="flex flex-wrap gap-2">
              {options.map((p) => {
                const checked = members.includes(p.id);
                return (
                  <button
                    type="button"
                    key={p.id}
                    role="checkbox"
                    aria-checked={checked}
                    className="detail-choice"
                    onClick={() =>
                      change(checked ? members.filter((id) => id !== p.id) : [...members, p.id])
                    }
                  >
                    {checked && <Check aria-hidden size={16} />}
                    {p.name}
                  </button>
                );
              })}
              {!options.length && <p className="detail-note">No compatible speakers available.</p>}
            </div>
          </fieldset>
        </div>
        <div className="detail-row detail-rule pt-4">
          <p className="detail-note">
            {members.length ? `${members.length + 1} speakers selected` : "Play on this speaker only"}
          </p>
          <button
            type="button"
            className="detail-button primary"
            disabled={busy || !options.length || (!members.length && !leader.group_members.length)}
            onClick={() => void apply(members)}
          >
            Apply speaker group
          </button>
        </div>
      </div>
    </GlassCard>
  );
}

export function MediaView({ snapshot, actions }: ViewProps) {
  const players = snapshot.media_players;
  const playing = players.filter((p) => p.online !== false && p.state === "playing");
  const grouped = players.filter((p) => p.online !== false && (p.group_leader_id || p.group_read_only));
  const showCastHelp = snapshot.mode === "ha" && players.some(
    (p) => p.online && p.ecosystem === "chromecast" && !p.supports_grouping,
  );
  return (
    <div className="detail">
      {players.length ? (
        <>
          <Summary icon={AudioLines} title={`${playing.length} of ${players.length} speakers playing`}>
            {grouped.length ? `${grouped.length} grouped` : "No speaker groups"}
          </Summary>
          <Groups snapshot={snapshot} actions={actions} />
          {showCastHelp && (
            <p className="detail-note">
              Create Cast speaker groups in Google Home. When Home Assistant discovers a group, add it as a player.
            </p>
          )}
          <div className="detail-grid">
            {players.map((player) => (
              <Speaker key={player.id} snapshot={snapshot} actions={actions} player={player} />
            ))}
          </div>
        </>
      ) : (
        <Empty icon={AudioLines} title="No speakers connected">
          Add media players in Home Assistant and map them to rooms.
        </Empty>
      )}
    </div>
  );
}
