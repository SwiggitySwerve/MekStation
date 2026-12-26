import type { IMatchStore } from '@/lib/multiplayer/server/IMatchStore';
import type {
  IPendingPeerEntry,
  PendingPeerTracker,
} from '@/lib/multiplayer/server/reconnection/PendingPeerTracker';
import type {
  IMatchPaused,
  IServerMessage,
  MatchPauseReason,
} from '@/types/multiplayer/Protocol';

import { missionSlotId } from '@/lib/multiplayer/unitCommand';
import { nowIso } from '@/types/multiplayer/Protocol';

export interface IServerMatchHostReconnectContext {
  readonly matchId: string;
  readonly store: IMatchStore;
  readonly pendingPeers: PendingPeerTracker;
  readonly setPaused: (paused: boolean) => void;
  readonly broadcast: (message: IServerMessage) => void;
  /** Current pause snapshot across every cause; null when none is active. */
  readonly pauseSnapshot: () => IMatchPaused | null;
  /** In a mission: hand the missing player's units to a teammate. */
  readonly takeOverUnits: (playerId: string) => void;
}

export interface IPauseCauses {
  readonly matchId: string;
  readonly pending: readonly IPendingPeerEntry[];
  /** Seats awaited without a time. */
  readonly unattended?: readonly string[];
  readonly gmAbsent: boolean;
  readonly opponentFaulted: boolean;
}

/**
 * M-H3: one `MatchPaused` snapshot for every active pause cause. The
 * reason is the cause with the highest precedence (opponent fault, then
 * GM absence, then a missing peer); the missing seats are always listed,
 * and the grace fields ride only while a seat's reconnect time runs.
 */
export function buildPauseSnapshot(causes: IPauseCauses): IMatchPaused | null {
  const missingSlots = [
    ...causes.pending.flatMap((p) => p.slotIds),
    ...(causes.unattended ?? []),
  ];
  const reason: MatchPauseReason | null = causes.opponentFaulted
    ? 'opponent-fault'
    : causes.gmAbsent
      ? 'gm-absent'
      : missingSlots.length > 0
        ? 'peer-pending'
        : null;
  if (reason === null) return null;
  const paused: IMatchPaused = {
    kind: 'MatchPaused',
    matchId: causes.matchId,
    ts: nowIso(),
    reason,
    pendingSlots: missingSlots,
  };
  const expiries = causes.pending.flatMap(({ expiresAt }) => expiresAt ?? []);
  if (expiries.length === 0) return paused;
  const nextExpiry = Math.min(...expiries);
  return {
    ...paused,
    graceRemainingMs: Math.max(0, nextExpiry - Date.now()),
    pendingExpiresAtMs: nextExpiry,
  };
}

/** The `MATCH_PAUSED` refusal text for the active cause. */
export function pauseRefusalReason(reason: MatchPauseReason | null): string {
  switch (reason) {
    case 'gm-absent':
      return 'Match is paused until the campaign GM returns';
    case 'opponent-fault':
      return 'Match is paused after a server opponent fault';
    case 'peer-pending':
    case null:
      return 'Match is paused waiting for a peer to reconnect';
    default: {
      const unreachable: never = reason;
      throw new Error(`Unhandled pause reason: ${String(unreachable)}`);
    }
  }
}

/**
 * The battle waits for the player's seats. Only a co-op mission waits with a
 * time, after which a teammate takes over; no wait ever makes a side lose.
 */
export async function maybeMarkPlayerPending(
  ctx: IServerMatchHostReconnectContext,
  playerId: string,
): Promise<void> {
  let meta;
  try {
    meta = await ctx.store.getMatchMeta(ctx.matchId);
  } catch {
    return;
  }
  if (meta.status !== 'active') return;
  const slotIds = (meta.seats ?? [])
    .filter((s) => s.kind === 'human' && s.occupant?.playerId === playerId)
    .map((s) => s.slotId);
  if (
    slotIds.length === 0 &&
    meta.coopMission &&
    meta.playerIds.includes(playerId)
  )
    slotIds.push(missionSlotId(playerId));
  if (slotIds.length === 0) return;
  ctx.pendingPeers.markPending(
    playerId,
    slotIds,
    meta.coopMission ? () => ctx.takeOverUnits(playerId) : undefined,
  );
  broadcastPauseSnapshot(ctx);
}

/**
 * Lift the peer pause once no seat is missing. Another cause (GM absent,
 * opponent fault) keeps the match paused, so the broadcast is then a new
 * snapshot rather than `MatchResumed`. Returns whether it broadcast.
 */
export function maybeResume(ctx: {
  readonly matchId: string;
  readonly isPaused: boolean;
  readonly pendingPeers: PendingPeerTracker;
  readonly unattended?: readonly string[];
  readonly setPaused: (paused: boolean) => void;
  readonly broadcast: (message: IServerMessage) => void;
  readonly pauseSnapshot: () => IMatchPaused | null;
}): boolean {
  if (!ctx.isPaused) return false;
  if (ctx.pendingPeers.size() > 0 || ctx.unattended?.length) return false;
  ctx.setPaused(false);
  ctx.broadcast(
    ctx.pauseSnapshot() ?? {
      kind: 'MatchResumed',
      matchId: ctx.matchId,
      ts: nowIso(),
    },
  );
  return true;
}

function broadcastPauseSnapshot(ctx: IServerMatchHostReconnectContext): void {
  if (ctx.pendingPeers.size() === 0) return;
  // The peer pause is its own cause: set it even when the GM or a fault
  // already pauses the match, so the rejoin can lift exactly this cause.
  ctx.setPaused(true);
  const snapshot = ctx.pauseSnapshot();
  if (snapshot) ctx.broadcast(snapshot);
}
