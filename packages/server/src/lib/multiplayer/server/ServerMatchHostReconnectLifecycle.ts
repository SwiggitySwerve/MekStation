import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IMatchStore } from '@/lib/multiplayer/server/IMatchStore';
import type {
  IPendingPeerEntry,
  PendingPeerTracker,
} from '@/lib/multiplayer/server/reconnection/PendingPeerTracker';
import type { IServerMatchHostCaptureContext } from '@/lib/multiplayer/server/ServerMatchHostCaptureContext';
import type { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import type {
  IEventMessage,
  IMatchPaused,
  IServerMessage,
  MatchPauseReason,
} from '@/types/multiplayer/Protocol';

import { sidesOfPlayer } from '@/lib/multiplayer/server/sideAssignments';
import { missionSlotId } from '@/lib/multiplayer/unitCommand';
import { nowIso } from '@/types/multiplayer/Protocol';

import { intentRefusalMessage } from './intentRefusal';
import { markMatchCompleted } from './matchCompletion';
import {
  concedeSides,
  type IServerMatchHostLobbyContext,
} from './ServerMatchHostLobbyIntents';

export interface IServerMatchHostReconnectContext extends IServerMatchHostCaptureContext {
  readonly matchId: string;
  readonly store: IMatchStore;
  readonly session: InteractiveSession;
  readonly pendingPeers: PendingPeerTracker;
  readonly closed: boolean;
  readonly isPaused: boolean;
  readonly setPaused: (paused: boolean) => void;
  readonly broadcast: (message: IServerMessage) => void;
  readonly broadcastEvent: (message: IEventMessage) => Promise<void>;
  readonly closeMatch: () => Promise<void>;
  readonly tryPublishOutcome: () => void;
  /** Current pause snapshot across every cause; null when none is active. */
  readonly pauseSnapshot: () => IMatchPaused | null;
  /**
   * Hand the missing player's units to teammates. Returns their sides on
   * which nobody is left to do so, which concede; null when the match names
   * no unit owners, and then every side of the player concedes.
   */
  readonly takeOverUnits?: (playerId: string) => readonly GameSide[] | null;
  readonly commitConcession: IServerMatchHostLobbyContext['commitConcession'];
  readonly isConnected: IServerMatchHostLobbyContext['isConnected'];
  /** Run after the orders already accepted, on the current game. */
  readonly queueTimeout: (run: () => Promise<void>) => void;
  /**
   * Take the sides out of a free-for-all. False when their concession ends
   * the battle.
   */
  readonly leaveFreeForAll?: (sides: readonly GameSide[]) => boolean;
}

export interface IPauseCauses {
  readonly matchId: string;
  readonly pending: readonly IPendingPeerEntry[];
  /** Seats past their reconnect time with nobody to stand in yet. */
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
  if (causes.pending.length === 0) return paused;
  const nextExpiry = Math.min(...causes.pending.map((p) => p.expiresAt));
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
  ctx.pendingPeers.markPending(playerId, slotIds, (entry) =>
    handleGraceTimeout(ctx, entry),
  );
  broadcastPauseSnapshot(ctx);
}

export function handleGraceTimeout(
  ctx: IServerMatchHostReconnectContext,
  entry: IPendingPeerEntry,
): void {
  if (ctx.closed) return;
  const lost = ctx.takeOverUnits?.(entry.playerId) ?? null;
  if (lost?.length === 0) return;
  for (const slotId of entry.slotIds)
    ctx.broadcast({
      kind: 'SeatTimedOut',
      matchId: ctx.matchId,
      ts: nowIso(),
      slotId,
      playerId: entry.playerId,
    });
  if (lost && ctx.leaveFreeForAll?.(lost)) return;
  ctx.queueTimeout(() =>
    completeExpiredPendingMatch(ctx, entry.playerId, lost),
  );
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

/**
 * Conclude a match whose reconnect grace window expired. While a teammate
 * can stand in, units change hands instead (`takeOverUnits`), and a co-op
 * mission never gets here.
 *
 * Per `harden-multiplayer-transport` design D5: a server-authoritative
 * match must NOT end via the legacy `reason: 'aborted'` abort path.
 * When the grace timer fires we complete the match cleanly through the
 * normal outcome path — the timed-out player's sides are conceded so the
 * surviving players get a clean win and the `CombatOutcomeReady` bus
 * fires exactly as it would for any conceded match.
 *
 * `timedOutPlayerId` is the player whose grace expired and `lost` the
 * sides that concede; without it they are all of the player's sides in
 * `meta.sideAssignments`. If no side can be
 * resolved (corrupt meta) we fall back to `abortMatch` so the match
 * still reaches a terminal `GameEnded` event rather than hanging — a
 * documented last-resort, not the primary path.
 */
async function completeExpiredPendingMatch(
  ctx: IServerMatchHostReconnectContext,
  timedOutPlayerId: string,
  lost: readonly GameSide[] | null,
): Promise<void> {
  if (ctx.closed) return;
  ctx.pendingPeers.clearAll();
  ctx.setPaused(false);

  // Resolve which sides to concede so the surviving players win.
  let conceded = lost ?? [];
  if (lost === null)
    try {
      const meta = await ctx.store.getMatchMeta(ctx.matchId);
      conceded = sidesOfPlayer(
        meta.sideAssignments,
        timedOutPlayerId,
      ) as readonly GameSide[];
    } catch {
      conceded = [];
    }

  const committed = await ctx.commitConcession(
    { playerId: 'server:reconnect-timeout' },
    conceded,
  );
  if (committed !== null) {
    if (!committed.some((message) => message.kind === 'Error'))
      await ctx.closeMatch();
    // The end was not stored: wait for the player once more, then try again.
    else if (!ctx.isConnected(timedOutPlayerId))
      await maybeMarkPlayerPending(ctx, timedOutPlayerId);
    return;
  }

  ctx.installFreshCapture();
  try {
    // Aborts only as a last resort, when meta could not be resolved.
    concedeSides(ctx.session, conceded);
  } catch (e) {
    // A server-driven timeout has no submitting socket. Log its failure only.
    intentRefusalMessage(
      ctx.matchId,
      'INVALID_INTENT',
      e instanceof Error ? e.message : 'Reconnect grace timeout rejected',
    );
    return;
  }

  const newEvents = ctx.stampRollsOnNewEvents(ctx.drainNewEvents());
  for (const event of newEvents) {
    try {
      await ctx.store.appendEvent(ctx.matchId, event);
    } catch (e) {
      // A server-driven timeout has no submitting socket. Log its failure only.
      intentRefusalMessage(
        ctx.matchId,
        'STORE_FAILURE',
        e instanceof Error ? e.message : 'Store append failed',
      );
      await ctx.closeMatch();
      return;
    }
    await ctx.broadcastEvent({
      kind: 'Event',
      matchId: ctx.matchId,
      ts: nowIso(),
      event,
    });
  }

  ctx.tryPublishOutcome();
  // Close first: the replay takes a moment and nobody should wait for it.
  await ctx.closeMatch();
  await markMatchCompleted(ctx.store, ctx.matchId, newEvents);
}
