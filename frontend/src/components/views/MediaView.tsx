import React, { useEffect, useMemo, useState } from "react";
import {
  Check,
  Crown,
  Disc3,
  Link2,
  Music,
  Pause,
  Play,
  Radio,
  SkipBack,
  SkipForward,
  Speaker,
  Unlink,
  Volume2,
  VolumeX,
  Waves,
} from "lucide-react";
import type { DashboardActions } from "../../api/client";
import type { DashboardSnapshot, MediaPlayer } from "../../types/dashboard";
import { BubbleSlider } from "../ui/BubbleSlider";
import { GlassCard } from "../ui/GlassCard";

export interface MediaViewProps {
  snapshot: DashboardSnapshot;
  actions: DashboardActions;
}

const ECOSYSTEM_LABELS: Record<MediaPlayer["ecosystem"], string> = {
  sonos: "Sonos",
  airplay: "AirPlay",
  music_assistant: "Music Assistant",
  chromecast: "Chromecast",
  generic: "Audio",
};

const ECOSYSTEM_BADGE_STYLES: Record<MediaPlayer["ecosystem"], string> = {
  sonos:
    "bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/25",
  airplay:
    "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/25",
  music_assistant:
    "bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/25",
  chromecast:
    "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25",
  generic:
    "bg-slate-500/15 text-slate-700 dark:text-slate-300 border-slate-500/25",
};

const STATE_BADGE_STYLES: Record<MediaPlayer["state"], string> = {
  playing:
    "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30",
  paused:
    "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
  buffering:
    "bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30",
  idle: "bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-400/25",
  off: "bg-slate-500/10 text-slate-500 dark:text-slate-500 border-slate-400/20",
};

const STATE_LABELS: Record<MediaPlayer["state"], string> = {
  playing: "Playing",
  paused: "Paused",
  buffering: "Buffering",
  idle: "Idle",
  off: "Off",
};

function formatTime(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) {
    return "0:00";
  }
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function formatRoomFallback(roomId: string): string {
  return roomId
    .split("_")
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function isDownstairsFloor(floor: string | undefined): boolean {
  if (!floor) return false;
  const f = floor.toLowerCase();
  return (
    f.includes("main") ||
    f.includes("downstairs") ||
    f.includes("first") ||
    f.includes("1st") ||
    f.includes("ground")
  );
}

export const MediaView: React.FC<MediaViewProps> = ({ snapshot, actions }) => {
  const players = snapshot.media_players;

  const roomMap = useMemo(() => {
    const map = new Map<string, { name: string; floor: string }>();
    for (const room of snapshot.rooms) {
      map.set(room.id, { name: room.name, floor: room.floor });
    }
    return map;
  }, [snapshot.rooms]);

  const playerMap = useMemo(() => {
    const map = new Map<string, MediaPlayer>();
    for (const player of players) {
      map.set(player.id, player);
    }
    return map;
  }, [players]);

  const groupablePlayers = useMemo(
    () => players.filter((p) => p.supports_grouping),
    [players]
  );

  // Derive active synchronized groups from current snapshot
  const activeGroups = useMemo(() => {
    const groups: Array<{ leader: MediaPlayer; members: MediaPlayer[] }> = [];
    const seenLeaders = new Set<string>();
    for (const player of players) {
      if (player.group_leader_id === player.id && player.group_members.length > 1) {
        if (seenLeaders.has(player.id)) continue;
        seenLeaders.add(player.id);
        const members = player.group_members
          .map((id) => playerMap.get(id))
          .filter((p): p is MediaPlayer => Boolean(p));
        if (members.length > 1) {
          groups.push({ leader: player, members });
        }
      }
    }
    return groups;
  }, [players, playerMap]);

  // Default leader: current active group leader, or first playing groupable speaker, or first groupable speaker
  const defaultLeaderId = useMemo(() => {
    if (activeGroups.length > 0) return activeGroups[0].leader.id;
    const playing = groupablePlayers.find((p) => p.state === "playing");
    if (playing) return playing.id;
    return groupablePlayers[0]?.id ?? "";
  }, [activeGroups, groupablePlayers]);

  const [selectedLeaderId, setSelectedLeaderId] = useState<string>(defaultLeaderId);
  const [selectedMemberIds, setSelectedMemberIds] = useState<string[]>(() => {
    const initialLeader = playerMap.get(defaultLeaderId);
    if (initialLeader && initialLeader.group_members.length > 0) {
      return initialLeader.group_members.filter((id) => id !== defaultLeaderId);
    }
    return [];
  });
  const [applyingGroup, setApplyingGroup] = useState(false);
  const [busyPlayerId, setBusyPlayerId] = useState<string | null>(null);

  // Keep selected leader valid if snapshot players change
  useEffect(() => {
    if (
      groupablePlayers.length > 0 &&
      !groupablePlayers.some((p) => p.id === selectedLeaderId)
    ) {
      setSelectedLeaderId(defaultLeaderId);
    }
  }, [groupablePlayers, selectedLeaderId, defaultLeaderId]);

  const handleSelectLeader = (nextLeaderId: string) => {
    setSelectedLeaderId(nextLeaderId);
    const leaderObj = playerMap.get(nextLeaderId);
    if (leaderObj && leaderObj.group_leader_id === nextLeaderId && leaderObj.group_members.length > 1) {
      setSelectedMemberIds(leaderObj.group_members.filter((id) => id !== nextLeaderId));
    } else {
      setSelectedMemberIds((prev) => prev.filter((id) => id !== nextLeaderId));
    }
  };

  const toggleMember = (playerId: string) => {
    if (playerId === selectedLeaderId) return;
    setSelectedMemberIds((prev) =>
      prev.includes(playerId)
        ? prev.filter((id) => id !== playerId)
        : [...prev, playerId]
    );
  };

  const applyGroup = async (leaderId: string, followers: string[]) => {
    if (!leaderId) return;
    setApplyingGroup(true);
    try {
      const uniqueMembers = [
        leaderId,
        ...followers.filter((id) => id !== leaderId),
      ];
      await actions.setMediaGroup(leaderId, uniqueMembers);
    } finally {
      setApplyingGroup(false);
    }
  };

  const handlePresetEverywhere = async () => {
    const leaderId = selectedLeaderId || defaultLeaderId;
    if (!leaderId) return;
    const allFollowers = groupablePlayers
      .map((p) => p.id)
      .filter((id) => id !== leaderId);
    setSelectedLeaderId(leaderId);
    setSelectedMemberIds(allFollowers);
    await applyGroup(leaderId, allFollowers);
  };

  const handlePresetDownstairs = async () => {
    const downstairs = groupablePlayers.filter((p) =>
      isDownstairsFloor(roomMap.get(p.room_id)?.floor)
    );
    const pool = downstairs.length > 0 ? downstairs : groupablePlayers;
    if (pool.length === 0) return;

    const leaderId = pool.some((p) => p.id === selectedLeaderId)
      ? selectedLeaderId
      : pool[0].id;
    const followers = pool.map((p) => p.id).filter((id) => id !== leaderId);
    setSelectedLeaderId(leaderId);
    setSelectedMemberIds(followers);
    await applyGroup(leaderId, followers);
  };

  const handlePresetUngroupAll = async () => {
    setApplyingGroup(true);
    try {
      setSelectedMemberIds([]);
      if (activeGroups.length > 0) {
        for (const group of activeGroups) {
          await actions.setMediaGroup(group.leader.id, [group.leader.id]);
        }
      } else if (selectedLeaderId) {
        await actions.setMediaGroup(selectedLeaderId, [selectedLeaderId]);
      }
    } finally {
      setApplyingGroup(false);
    }
  };

  const handleMediaControl = async (
    playerId: string,
    cmd: Parameters<DashboardActions["controlMedia"]>[1]
  ) => {
    setBusyPlayerId(playerId);
    try {
      await actions.controlMedia(playerId, cmd);
    } finally {
      setBusyPlayerId(null);
    }
  };

  const playingCount = players.filter((p) => p.state === "playing").length;
  const syncedSpeakerCount = activeGroups.reduce(
    (sum, g) => sum + g.members.length,
    0
  );

  return (
    <div className="space-y-6">
      {/* Header summary strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Multi-Room Audio &amp; Media
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            {playingCount} of {players.length} speaker
            {players.length === 1 ? "" : "s"} active
            {syncedSpeakerCount > 1
              ? ` · ${syncedSpeakerCount} speakers synchronized`
              : " · No active speaker groups"}
          </p>
        </div>

        {activeGroups.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {activeGroups.map((group) => (
              <div
                key={group.leader.id}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium bg-indigo-500/15 text-indigo-700 dark:text-indigo-200 border border-indigo-500/30"
              >
                <Waves className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400" />
                <span>
                  <strong className="font-semibold">{group.leader.name}</strong>
                  {" + "}
                  {group.members.length - 1}{" "}
                  {group.members.length - 1 === 1 ? "room" : "rooms"} synced
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Multi-Room Speaker Grouping Matrix */}
      <GlassCard
        title="Multi-Room Speaker Grouping Matrix"
        subtitle="Pick a leader speaker, toggle rooms to join, and sync playback across zones"
        icon={<Link2 className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />}
        highlight={activeGroups.length > 0 ? "indigo" : "none"}
        action={
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={applyingGroup || groupablePlayers.length < 2}
              onClick={() => void handlePresetEverywhere()}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-700 dark:text-indigo-200 border border-indigo-500/30 transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
            >
              Everywhere
            </button>
            <button
              type="button"
              disabled={applyingGroup || groupablePlayers.length < 2}
              onClick={() => void handlePresetDownstairs()}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-slate-200/80 hover:bg-slate-300/80 dark:bg-white/[0.08] dark:hover:bg-white/[0.14] text-slate-800 dark:text-slate-200 border border-slate-300/80 dark:border-white/[0.1] transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
            >
              Downstairs
            </button>
            <button
              type="button"
              disabled={applyingGroup || activeGroups.length === 0}
              onClick={() => void handlePresetUngroupAll()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/25 transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <Unlink className="w-3 h-3" />
              Ungroup All
            </button>
          </div>
        }
      >
        {groupablePlayers.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            No speakers currently advertise multi-room grouping support.
          </p>
        ) : (
          <div className="space-y-5">
            {/* Current Live Sync Topology */}
            {activeGroups.length > 0 && (
              <div className="rounded-xl p-3.5 bg-indigo-500/[0.07] dark:bg-indigo-500/[0.1] border border-indigo-500/20">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-indigo-700 dark:text-indigo-300 mb-2">
                  Currently Synchronized Zones
                </div>
                <div className="space-y-2">
                  {activeGroups.map((group) => (
                    <div
                      key={group.leader.id}
                      className="flex flex-wrap items-center gap-2 text-xs"
                    >
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-semibold bg-indigo-600 text-white shadow-sm">
                        <Crown className="w-3 h-3" />
                        {group.leader.name}
                      </span>
                      <span className="text-indigo-500 dark:text-indigo-400 font-medium">
                        →
                      </span>
                      {group.members
                        .filter((m) => m.id !== group.leader.id)
                        .map((member) => (
                          <span
                            key={member.id}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full font-medium bg-white/80 dark:bg-slate-900/70 text-slate-800 dark:text-slate-100 border border-indigo-500/25"
                          >
                            <Link2 className="w-3 h-3 text-indigo-500" />
                            {member.name}
                          </span>
                        ))}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Step 1: Leader Selection */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  1. Group Leader
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Controls playback &amp; source for synced rooms
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {groupablePlayers.map((player) => {
                  const isLeaderSelected = player.id === selectedLeaderId;
                  const room = roomMap.get(player.room_id);
                  const isLiveLeader =
                    player.group_leader_id === player.id &&
                    player.group_members.length > 1;

                  return (
                    <button
                      key={player.id}
                      type="button"
                      onClick={() => handleSelectLeader(player.id)}
                      className={[
                        "inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium border transition-all",
                        isLeaderSelected
                          ? "bg-indigo-600 text-white border-indigo-500 shadow-sm"
                          : "bg-slate-100/80 dark:bg-white/[0.05] text-slate-800 dark:text-slate-200 border-slate-200/80 dark:border-white/[0.08] hover:border-indigo-400/50",
                      ].join(" ")}
                    >
                      <Crown
                        className={[
                          "w-3.5 h-3.5",
                          isLeaderSelected
                            ? "text-amber-300"
                            : isLiveLeader
                              ? "text-indigo-500 dark:text-indigo-400"
                              : "text-slate-400",
                        ].join(" ")}
                      />
                      <span>{player.name}</span>
                      <span
                        className={[
                          "text-[11px]",
                          isLeaderSelected
                            ? "text-indigo-100"
                            : "text-slate-500 dark:text-slate-400",
                        ].join(" ")}
                      >
                        ({room?.name ?? formatRoomFallback(player.room_id)})
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Step 2: Member Checkboxes / Pills */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  2. Rooms to Sync with{" "}
                  {playerMap.get(selectedLeaderId)?.name ?? "Leader"}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {selectedMemberIds.length + (selectedLeaderId ? 1 : 0)} total in
                  group
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {groupablePlayers
                  .filter((p) => p.id !== selectedLeaderId)
                  .map((player) => {
                    const checked = selectedMemberIds.includes(player.id);
                    const room = roomMap.get(player.room_id);
                    const currentlySyncedWithLeader =
                      player.group_leader_id === selectedLeaderId;

                    return (
                      <button
                        key={player.id}
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        onClick={() => toggleMember(player.id)}
                        className={[
                          "flex items-center justify-between gap-2.5 p-3 rounded-xl border text-left transition-all",
                          checked
                            ? "bg-indigo-500/12 dark:bg-indigo-500/20 border-indigo-500/45 text-slate-900 dark:text-white"
                            : "bg-slate-100/70 dark:bg-white/[0.04] border-slate-200/80 dark:border-white/[0.08] text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-white/[0.16]",
                        ].join(" ")}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold truncate">
                            {room?.name ?? formatRoomFallback(player.room_id)}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {player.name}
                          </div>
                          {currentlySyncedWithLeader && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400 mt-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                              Synced live
                            </span>
                          )}
                        </div>
                        <span
                          className={[
                            "flex-shrink-0 w-5 h-5 rounded-md flex items-center justify-center border transition-colors",
                            checked
                              ? "bg-indigo-600 border-indigo-600 text-white"
                              : "bg-white/80 dark:bg-slate-900/60 border-slate-300 dark:border-white/20 text-transparent",
                          ].join(" ")}
                        >
                          <Check className="w-3.5 h-3.5" />
                        </span>
                      </button>
                    );
                  })}
              </div>
            </div>

            {/* Apply Action Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200/70 dark:border-white/[0.08]">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {selectedMemberIds.length > 0
                  ? `Will group ${playerMap.get(selectedLeaderId)?.name ?? "leader"} with ${selectedMemberIds.length} additional speaker${selectedMemberIds.length === 1 ? "" : "s"}.`
                  : `No additional rooms selected — applying will run ${playerMap.get(selectedLeaderId)?.name ?? "leader"} solo.`}
              </p>
              <button
                type="button"
                disabled={applyingGroup || !selectedLeaderId}
                onClick={() => void applyGroup(selectedLeaderId, selectedMemberIds)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-indigo-600 hover:bg-indigo-500 active:scale-[0.99] text-white shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Link2 className="w-4 h-4" />
                {applyingGroup ? "Applying Group..." : "Apply Speaker Group"}
              </button>
            </div>
          </div>
        )}
      </GlassCard>

      {/* Per-Room Speaker Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {players.map((player) => {
          const room = roomMap.get(player.room_id);
          const roomLabel = room?.name ?? formatRoomFallback(player.room_id);
          const isPlaying = player.state === "playing";
          const isPaused = player.state === "paused";
          const isActive = isPlaying || isPaused || player.state === "buffering";

          const isGroupLeader =
            player.group_leader_id === player.id &&
            player.group_members.length > 1;
          const isGroupFollower =
            Boolean(player.group_leader_id) &&
            player.group_leader_id !== player.id;
          const leaderPlayer = player.group_leader_id
            ? playerMap.get(player.group_leader_id)
            : undefined;

          const hasProgress =
            player.media_duration_s !== null &&
            player.media_duration_s > 0 &&
            player.media_position_s !== null;
          const progressPct = hasProgress
            ? Math.min(
                100,
                Math.max(
                  0,
                  ((player.media_position_s ?? 0) / (player.media_duration_s ?? 1)) *
                    100
                )
              )
            : 0;

          const isBusy = busyPlayerId === player.id;

          return (
            <GlassCard
              key={player.id}
              title={player.name}
              subtitle={roomLabel}
              icon={
                <Speaker
                  className={[
                    "w-4 h-4",
                    isPlaying
                      ? "text-indigo-500 dark:text-indigo-400"
                      : "text-slate-500 dark:text-slate-400",
                  ].join(" ")}
                />
              }
              highlight={isPlaying ? "indigo" : isPaused ? "amber" : "none"}
              action={
                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-medium border ${ECOSYSTEM_BADGE_STYLES[player.ecosystem]}`}
                  >
                    {ECOSYSTEM_LABELS[player.ecosystem]}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border ${STATE_BADGE_STYLES[player.state]}`}
                  >
                    {isPlaying && (
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    )}
                    {STATE_LABELS[player.state]}
                  </span>
                </div>
              }
            >
              <div className="space-y-4">
                {/* Group Role Indicator */}
                {(isGroupLeader || isGroupFollower) && (
                  <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-xs text-indigo-700 dark:text-indigo-200">
                    {isGroupLeader ? (
                      <>
                        <Crown className="w-3.5 h-3.5 text-amber-500 flex-shrink-0" />
                        <span>
                          <strong>Group Leader</strong> · synced with{" "}
                          {player.group_members.length - 1}{" "}
                          {player.group_members.length - 1 === 1
                            ? "speaker"
                            : "speakers"}
                        </span>
                      </>
                    ) : (
                      <>
                        <Link2 className="w-3.5 h-3.5 text-indigo-500 flex-shrink-0" />
                        <span>
                          Synced with{" "}
                          <strong>{leaderPlayer?.name ?? "Group Leader"}</strong>
                        </span>
                      </>
                    )}
                  </div>
                )}

                {/* Now Playing Section */}
                <div className="flex items-center gap-3.5 p-3 rounded-xl bg-slate-100/80 dark:bg-white/[0.04] border border-slate-200/70 dark:border-white/[0.06]">
                  <div className="flex-shrink-0 w-14 h-14 rounded-xl overflow-hidden bg-slate-200/80 dark:bg-slate-800 flex items-center justify-center border border-slate-300/60 dark:border-white/[0.08]">
                    {player.media_artwork_url ? (
                      <img
                        src={player.media_artwork_url}
                        alt={player.media_title ?? player.name}
                        className="w-full h-full object-cover"
                      />
                    ) : isPlaying ? (
                      <Disc3 className="w-6 h-6 text-indigo-500 animate-spin" />
                    ) : (
                      <Music className="w-6 h-6 text-slate-400" />
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    {player.media_title ? (
                      <>
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {player.media_title}
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-300 truncate mt-0.5">
                          {player.media_artist ?? "Unknown Artist"}
                          {player.media_album ? ` · ${player.media_album}` : ""}
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="text-sm font-medium text-slate-600 dark:text-slate-300">
                          Nothing playing
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          Press play or choose a source below
                        </div>
                      </>
                    )}

                    {/* Progress bar when active */}
                    {isActive && hasProgress && (
                      <div className="mt-2.5">
                        <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-indigo-500 dark:bg-indigo-400 transition-[width] duration-300"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                        <div className="flex items-center justify-between text-[10px] tabular-nums text-slate-500 dark:text-slate-400 mt-1">
                          <span>{formatTime(player.media_position_s)}</span>
                          <span>{formatTime(player.media_duration_s)}</span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Transport Controls */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-label={`Previous track on ${player.name}`}
                      onClick={() =>
                        void handleMediaControl(player.id, { action: "previous" })
                      }
                      className="p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-white/[0.08] transition-colors disabled:opacity-50"
                    >
                      <SkipBack className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-label={
                        isPlaying
                          ? `Pause ${player.name}`
                          : `Play ${player.name}`
                      }
                      onClick={() =>
                        void handleMediaControl(player.id, {
                          action: isPlaying ? "pause" : "play",
                        })
                      }
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-sm transition-colors disabled:opacity-50"
                    >
                      {isPlaying ? (
                        <>
                          <Pause className="w-4 h-4" />
                          Pause
                        </>
                      ) : (
                        <>
                          <Play className="w-4 h-4" />
                          Play
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      aria-label={`Next track on ${player.name}`}
                      onClick={() =>
                        void handleMediaControl(player.id, { action: "next" })
                      }
                      className="p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-white/[0.08] transition-colors disabled:opacity-50"
                    >
                      <SkipForward className="w-4 h-4" />
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={isBusy}
                    aria-label={
                      player.is_muted
                        ? `Unmute ${player.name}`
                        : `Mute ${player.name}`
                    }
                    onClick={() =>
                      void handleMediaControl(player.id, {
                        action: player.is_muted ? "unmute" : "mute",
                      })
                    }
                    className={[
                      "inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium border transition-colors disabled:opacity-50",
                      player.is_muted
                        ? "bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30"
                        : "bg-slate-100 hover:bg-slate-200 dark:bg-white/[0.06] dark:hover:bg-white/[0.12] text-slate-700 dark:text-slate-200 border-slate-200/80 dark:border-white/[0.08]",
                    ].join(" ")}
                  >
                    {player.is_muted ? (
                      <>
                        <VolumeX className="w-4 h-4" />
                        Muted
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-4 h-4" />
                        Mute
                      </>
                    )}
                  </button>
                </div>

                {/* Bubble Card-style inline Volume Slider */}
                <BubbleSlider
                  value={player.is_muted ? 0 : player.volume_pct}
                  min={0}
                  max={100}
                  step={1}
                  unit="%"
                  label={player.is_muted ? "Volume (Muted)" : "Volume"}
                  accent={player.is_muted ? "rose" : "indigo"}
                  icon={
                    player.is_muted ? (
                      <VolumeX className="w-4 h-4 text-rose-500" />
                    ) : (
                      <Volume2 className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
                    )
                  }
                  onCommit={(nextVol) => {
                    void handleMediaControl(player.id, {
                      action: "set_volume",
                      volume_pct: Math.round(nextVol),
                    });
                  }}
                />

                {/* Source Selector */}
                {player.source_list.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <Radio className="w-3 h-3" />
                        Input Source
                      </span>
                      {player.source && (
                        <span className="text-slate-700 dark:text-slate-300">
                          {player.source}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {player.source_list.map((src) => {
                        const isCurrentSource = player.source === src;
                        return (
                          <button
                            key={src}
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              void handleMediaControl(player.id, {
                                action: "select_source",
                                source: src,
                              })
                            }
                            className={[
                              "px-2.5 py-1 rounded-lg text-xs font-medium border transition-colors disabled:opacity-50",
                              isCurrentSource
                                ? "bg-indigo-600 text-white border-indigo-500"
                                : "bg-slate-100/80 dark:bg-white/[0.05] text-slate-700 dark:text-slate-300 border-slate-200/80 dark:border-white/[0.08] hover:border-indigo-400/50",
                            ].join(" ")}
                          >
                            {src}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </GlassCard>
          );
        })}
      </div>
    </div>
  );
};
