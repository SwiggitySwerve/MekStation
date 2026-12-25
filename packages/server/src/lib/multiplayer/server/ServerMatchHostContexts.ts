/**
 * ServerMatchHostContexts — pure context-object factories for one
 * `ServerMatchHost`.
 *
 * Why a separate collaborator: each sibling concern (reconnect
 * lifecycle, replay, intent dispatch, lobby intents) consumes its own
 * plain context object. Assembling those four objects is mechanical
 * wiring with zero state of its own — keeping it inline bloated the
 * host with ~110 lines of boilerplate. These builders take a single
 * `IServerMatchHostInternals` port (the bits of the host the contexts
 * need) and produce the exact same context shapes the host built
 * inline.
 *
 * Behavior is identical to the inline `*Context()` methods + the
 * inline literal objects passed to `handleIntent` / `handleLobbyIntent`
 * — pure structural extraction.
 */

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { ICommandRejectionAuditPort } from '@/lib/multiplayer/server/audit/CommandRejectionAudit';
import type { AuthorizedViewerResolver } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import type { IMatchStore } from '@/lib/multiplayer/server/IMatchStore';
import type { MatchRollbackBlockedReason } from '@/lib/multiplayer/server/matchRollbackReaderSelection';
import type { ViewerDeliveryCursors } from '@/lib/multiplayer/server/projection/ViewerDeliveryCursors';
import type { AcceptedIntentTracker } from '@/lib/multiplayer/server/reconnection/AcceptedIntentTracker';
import type { IntentRateLimiter } from '@/lib/multiplayer/server/reconnection/IntentRateLimiter';
import type { PendingPeerTracker } from '@/lib/multiplayer/server/reconnection/PendingPeerTracker';
import type { IServerMatchHostCaptureContext } from '@/lib/multiplayer/server/ServerMatchHostCaptureContext';
import type { IPublishNetworkedCommandResultContext } from '@/lib/multiplayer/server/ServerMatchHostCommandResults';
import type {
  IJournalAuthorityHostHandle,
  IServerMatchHostIntentContext,
} from '@/lib/multiplayer/server/ServerMatchHostIntent';
import type { IServerMatchHostLobbyContext } from '@/lib/multiplayer/server/ServerMatchHostLobbyIntents';
import type { IMatchSocket } from '@/lib/multiplayer/server/ServerMatchSocketTypes';
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';
import type { IPlayerRef } from '@/types/multiplayer/Player';
import type {
  IEventMessage,
  IIntent,
  IMatchPaused,
  IServerMessage,
} from '@/types/multiplayer/Protocol';

import type { FogFrames } from './fogFrames';
import type { IServerMatchHostReconnectContext } from './ServerMatchHostReconnectLifecycle';
import type { IServerMatchHostReplayContext } from './ServerMatchHostReplay';

/**
 * The slice of `ServerMatchHost` the context builders need. The host
 * implements this port; the builders never reach for anything not
 * declared here, which keeps the host ↔ context coupling explicit and
 * one-directional.
 */
export interface IServerMatchHostInternals extends IServerMatchHostCaptureContext {
  readonly peekNewEvents: () => readonly IGameEvent[];
  readonly matchId: string;
  readonly store: IMatchStore;
  readonly session: InteractiveSession;
  /** Current closed flag — captured by value into each context. */
  readonly closed: boolean;
  /** Current paused flag — captured by value into each context. */
  readonly isPaused: boolean;
  readonly playerRefs: ReadonlyMap<string, IPlayerRef>;
  readonly pendingPeers: PendingPeerTracker;
  readonly setPaused: (paused: boolean) => void;
  readonly broadcast: (message: IServerMessage) => void;
  readonly sendRefusal: (message: IServerMessage) => void;
  readonly broadcastEvent: (message: IEventMessage) => Promise<void>;
  /** Undelivered-only broadcast for the outbox drains (umbrella 7.1). */
  readonly broadcastUndeliveredEvent: (message: IEventMessage) => Promise<void>;
  readonly safeSend: (socket: IMatchSocket, message: IServerMessage) => void;
  readonly closeMatch: () => Promise<void>;
  readonly maybeResume: () => boolean;
  /** Co-op missions: a teammate takes over instead of a concession. */
  readonly takeOverUnits: (playerId: string) => boolean;
  readonly leaveFreeForAll: (playerId: string) => boolean;
  readonly takeOverSeat: IServerMatchHostLobbyContext['takeOverSeat'];
  readonly noteSeatReplaced: IServerMatchHostLobbyContext['noteSeatReplaced'];
  readonly commitConcession: IServerMatchHostLobbyContext['commitConcession'];
  readonly prepareBattle: IServerMatchHostLobbyContext['prepareBattle'];
  readonly queueTimeout: IServerMatchHostReconnectContext['queueTimeout'];
  readonly unattendedSlots: readonly string[];
  readonly isConnected: IServerMatchHostLobbyContext['isConnected'];
  readonly tryPublishOutcome: () => void;
  /** M-H3: current pause snapshot across every cause (live, not captured). */
  readonly pauseSnapshot: () => IMatchPaused | null;
  /** M-H3: `MATCH_PAUSED` refusal text for the cause active at build time. */
  readonly pauseRefusal: string;
  readonly handleLobbyIntent: (
    envelope: IIntent,
  ) => Promise<readonly IServerMessage[]>;
  /**
   * harden-multiplayer-transport (M2) — per-connection intent rate
   * limiter (design D6) and per-match accepted-intent-id tracker for
   * replay-attack detection (design D7).
   */
  readonly rateLimiter: IntentRateLimiter;
  readonly acceptedIntents: AcceptedIntentTracker;
  readonly viewerResolver: AuthorizedViewerResolver;
  readonly deliveryCursors: ViewerDeliveryCursors;
  readonly fogFrames: FogFrames;
  /** Null until a rewind rebuild bounds ReplayChunk to the new head. */
  readonly rewindReplayCeiling: number | null;
  /** Null = host still serves the root/baseline live-path identity. */
  readonly servedBranchId: string | null;
  /** Append-once sink for terminal command refusals (umbrella 18.2). */
  readonly commandRejectionAudit?: ICommandRejectionAuditPort;
  readonly rollbackBlockReason?: MatchRollbackBlockedReason;
  readonly journalAuthority?: IJournalAuthorityHostHandle;
}

/**
 * Build the reconnect-lifecycle context: the bits
 * `maybeMarkPlayerPending` / `maybeResume` and the grace-timeout
 * handler need to pause/resume a match and drive the engine.
 */
export function buildReconnectContext(
  host: IServerMatchHostInternals,
): IServerMatchHostReconnectContext {
  return {
    matchId: host.matchId,
    store: host.store,
    session: host.session,
    pendingPeers: host.pendingPeers,
    closed: host.closed,
    isPaused: host.isPaused,
    setPaused: host.setPaused,
    broadcast: host.broadcast,
    broadcastEvent: host.broadcastEvent,
    closeMatch: host.closeMatch,
    installFreshCapture: host.installFreshCapture,
    drainNewEvents: host.drainNewEvents,
    stampRollsOnNewEvents: host.stampRollsOnNewEvents,
    tryPublishOutcome: host.tryPublishOutcome,
    pauseSnapshot: host.pauseSnapshot,
    takeOverUnits: host.takeOverUnits,
    commitConcession: host.commitConcession,
    queueTimeout: host.queueTimeout,
    isConnected: host.isConnected,
    leaveFreeForAll: host.leaveFreeForAll,
  };
}

/**
 * Build the replay context: replay + reconnect-request handlers only
 * need to read the session, single-send to one socket, and resume.
 */
export function buildReplayContext(
  host: IServerMatchHostInternals,
): IServerMatchHostReplayContext {
  return {
    matchId: host.matchId,
    store: host.store,
    session: host.session,
    safeSend: host.safeSend,
    maybeResume: host.maybeResume,
    pauseSnapshot: host.pauseSnapshot,
    isConnected: host.isConnected,
    viewerResolver: host.viewerResolver,
    deliveryCursors: host.deliveryCursors,
    fogFrames: host.fogFrames,
    // The match store can lead the journal while a mirror write is down.
    // Only applied events may receive viewer delivery numbers.
    rewindReplayCeiling:
      host.rewindReplayCeiling ??
      (host.journalAuthority?.enabled
        ? (host.session.getSession().events.at(-1)?.sequence ?? -1)
        : null),
  };
}

/**
 * Build the intent-dispatch context: everything `handleIntent` needs
 * to validate, dispatch into the engine, capture rolls, broadcast, and
 * route lobby intents back to the host.
 */
export function buildIntentContext(
  host: IServerMatchHostInternals,
): IServerMatchHostIntentContext {
  return {
    matchId: host.matchId,
    store: host.store,
    session: host.session,
    closed: host.closed,
    isPaused: host.isPaused,
    pauseRefusal: host.pauseRefusal,
    sendRefusal: host.sendRefusal,
    broadcastEvent: host.broadcastEvent,
    broadcastUndeliveredEvent: host.broadcastUndeliveredEvent,
    closeMatch: host.closeMatch,
    handleLobbyIntent: host.handleLobbyIntent,
    installFreshCapture: host.installFreshCapture,
    peekNewEvents: host.peekNewEvents,
    drainNewEvents: host.drainNewEvents,
    stampRollsOnNewEvents: host.stampRollsOnNewEvents,
    tryPublishOutcome: host.tryPublishOutcome,
    rateLimiter: host.rateLimiter,
    acceptedIntents: host.acceptedIntents,
    viewerResolver: host.viewerResolver,
    commandRejectionAudit: host.commandRejectionAudit,
    rollbackBlockReason: host.rollbackBlockReason,
    journalAuthority: host.journalAuthority,
    servedBranchId: host.servedBranchId,
  };
}

export function buildCommandResultContext(
  host: IServerMatchHostInternals,
): IPublishNetworkedCommandResultContext {
  return {
    matchId: host.matchId,
    store: host.store,
    session: host.session,
    broadcastEvent: host.broadcastEvent,
  };
}

/**
 * Build the lobby-intent context: lobby intents need the player-ref
 * cache + pending-peer tracker on top of the engine-dispatch bits, but
 * NOT `closeMatch`/`tryPublishOutcome` (the host handles the
 * `ForfeitMatch` outcome publish after the lobby handler returns).
 */
export function buildLobbyContext(
  host: IServerMatchHostInternals,
): IServerMatchHostLobbyContext {
  return {
    matchId: host.matchId,
    store: host.store,
    session: host.session,
    playerRefs: host.playerRefs,
    pendingPeers: host.pendingPeers,
    broadcast: host.broadcast,
    sendRefusal: host.sendRefusal,
    broadcastEvent: host.broadcastEvent,
    maybeResume: host.maybeResume,
    takeOverSeat: host.takeOverSeat,
    noteSeatReplaced: host.noteSeatReplaced,
    commitConcession: host.commitConcession,
    prepareBattle: host.prepareBattle,
    unattendedSlots: host.unattendedSlots,
    isConnected: host.isConnected,
    installFreshCapture: host.installFreshCapture,
    drainNewEvents: host.drainNewEvents,
    stampRollsOnNewEvents: host.stampRollsOnNewEvents,
  };
}
