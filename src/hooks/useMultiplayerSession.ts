/**
 * useMultiplayerSession — React hook wrapping `client.ts` for the lobby
 * + match UI surfaces.
 *
 * Wave 5 of Phase 4 (capstone integration). This is the React-side
 * adapter for the framework-agnostic multiplayer client; it connects
 * once on mount, tracks lifecycle status, accumulates the latest lobby
 * snapshot, and re-emits engine events through React state so the UI
 * re-renders on each broadcast.
 *
 * `complete-multiplayer-game-surface` (Wave 3 M1) extends the hook with
 * the networked game surface's needs:
 *   - `mirrorSession` — a read-only client mirror `IGameSession` built
 *     by applying every received `IGameEvent` (replay + live) through
 *     the engine reducer in `sequence` order (D2). The networked
 *     tactical map renders from this.
 *   - `mirrorEvents` — the ordered `IGameEvent[]` the mirror was built
 *     from, fed straight to `HexMapDisplay` for animations / effects.
 *   - `sendGameIntent` — a typed forwarder that wraps an `IGameIntent`
 *     in an `Intent` envelope and sends it over the existing socket
 *     (D3). The client never resolves the action locally.
 *   - `intentError` — the most recent server `Error` envelope, surfaced
 *     as a non-fatal notification; the connection stays open (D3).
 *   - `pausedInfo` / `closedInfo` — the lifecycle payloads the game
 *     surface renders as a pause overlay / terminal panel (D6).
 *
 * SSR safety: this hook MUST NOT call `connect()` during server render.
 * All real work runs inside the `useEffect` branch so SSR sees a stable
 * initial state.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { IReplaySurfaceBlockedEvent } from '@/lib/events/replay/ReplaySurfaceGate';
import type {
  IClientAuth,
  IClientLifecycleSnapshot,
  IClientLifecycleState,
  IConnectOptions,
  IMultiplayerClient,
} from '@/lib/multiplayer/client';
import type { ILastOrder } from '@/lib/multiplayer/lastOrder';
import type { TacticalLifecycleProjectionSignal } from '@/lib/multiplayer/tacticalLifecycleState';
import type {
  IGameEvent,
  IGameIntent,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';
import type {
  IAdvancePhaseIntent,
  IIntentPayload,
  ILobbyUpdated,
  IOwnPicks,
  IWentBackTo,
  MatchPauseReason,
} from '@/types/multiplayer/Protocol';

import { toServerIntent } from '@/lib/multiplayer/gameIntentMap';
import {
  buildMirrorSessionGated,
  type MirrorSessionGateResult,
} from '@/lib/multiplayer/mirrorMatchSession';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { REPLAY_FIDELITY_RELOAD_REASON } from '@/types/gameplay/ReplayFidelityVersion';

import type { IntentNoticeKind } from './multiplayerNotices';

import { lastOrderNotice, ordersForSide } from './multiplayerNotices';
import { useBoardSide } from './useBoardSide';
import {
  connectMultiplayerSession,
  type IProjectionNotice,
  resetMultiplayerConnectionState,
} from './useMultiplayerSession.helpers';

// =============================================================================
// Types
// =============================================================================

/**
 * High-level connection lifecycle for the UI banner. Maps to the
 * lower-level client events but collapses transient frames so the
 * banner doesn't flicker mid-sequence.
 */
export type MultiplayerStatus =
  | 'idle' // hook hasn't connected yet (SSR / pre-mount)
  | 'connecting' // first connection or a lost one being replaced
  | 'ready' // replay drained; live events flowing
  | 'paused' // server reported MatchPaused
  | 'closed' // server sent Close OR socket closed by caller
  | 'reload-required' // terminal unsupported reader; reload before joining
  | 'error'; // connection-level failure

export { IntentNoticeKind } from './multiplayerNotices';

export interface IMultiplayerError {
  /**
   * Local-only notice kind; unset means a server refusal. Never parsed
   * from or sent over the wire.
   */
  readonly kind?: IntentNoticeKind;
  readonly code?: string;
  readonly reason?: string;
  /** The last order in words, when this says what became of it. */
  readonly order?: string;
  /** A private vote belongs only to the board that sent it. */
  readonly side?: string;
}

/**
 * The `MatchPaused` payload surfaced to the game surface so it can name
 * why the match is paused, the pending seat(s), and the grace countdown
 * (D6). `graceRemainingMs` is 0 and `pendingExpiresAtMs` null when no
 * seat is pending.
 */
export interface IMatchPausedInfo {
  readonly reason: MatchPauseReason;
  readonly pendingSlots: readonly string[];
  readonly graceRemainingMs: number;
  readonly pendingExpiresAtMs: number | null;
}

/**
 * The terminal `Close` payload surfaced to the game surface so it can
 * render the route-back panel (D6).
 */
export interface IMatchClosedInfo {
  readonly code?: string;
  readonly reason?: string;
}

export interface IUseMultiplayerSessionOptions {
  /** From authenticated mission metadata. Missions have no lobby seats. */
  readonly verifiedMissionHostId?: string;
  /**
   * Disable auto-reconnect (pass-through to the client). Tests usually
   * set this to `false` for deterministic teardown.
   */
  readonly reconnect?: boolean;
  /**
   * Override the WebSocket factory (tests inject a mock socket here so
   * the React hook doesn't need a real WS server).
   */
  readonly socketFactory?: IConnectOptions['socketFactory'];
}

export interface IUseMultiplayerSessionResult {
  readonly status: MultiplayerStatus;
  readonly lobbyState: ILobbyUpdated | null;
  /** The units this player chose in the lobby; the server tells nobody else. */
  readonly ownPicks: IOwnPicks | null;
  readonly events: readonly unknown[];
  readonly error: IMultiplayerError | null;
  readonly sendIntent: (intent: IIntentPayload) => void;
  /** Last server sequence number observed (for reconnect resume). */
  readonly lastSeq: number;
  /**
   * Read-only client mirror of the authoritative session, rebuilt from
   * every received `IGameEvent` in `sequence` order. `null` until the
   * seed `GameCreated` event has been applied (D2).
   */
  readonly mirrorSession: IGameSession | null;
  /**
   * The ordered `IGameEvent[]` the mirror was built from — fed straight
   * to `HexMapDisplay` for animations and effect overlays.
   */
  readonly mirrorEvents: readonly IGameEvent[];
  /** Where the game master last went back to; null when they never did. */
  readonly wentBackTo: IWentBackTo | null;
  /**
   * Typed per-event gate evidence when live catch-up is blocked by the
   * replay pipeline (replay-safety PR 19B); null while healthy/pending.
   */
  readonly mirrorBlocked: readonly IReplaySurfaceBlockedEvent[] | null;
  /**
   * Send a player action: wraps the `IGameIntent` in an `Intent`
   * envelope and forwards it over the socket. The client does NOT
   * resolve the action locally — the mirror updates only when the
   * server's broadcast `Event` arrives (D3). Returns `true` when the
   * intent was sent, `false` when it could not be mapped to a server
   * intent (the caller surfaces a notification).
   */
  readonly sendGameIntent: (intent: IGameIntent) => boolean;
  /**
   * Most recent server `Error` envelope (e.g. wrong-phase,
   * unauthorized-unit). Non-fatal — the connection stays open. `null`
   * until an error arrives; cleared by `clearIntentError`.
   */
  readonly intentError: IMultiplayerError | null;
  /**
   * Try to reconnect now. Offered once the quick tries have failed; the client
   * goes on trying by itself. Null at any other time.
   */
  readonly reconnectNow: (() => void) | null;
  /** Clear the non-fatal `intentError` (e.g. after the toast dismisses). */
  readonly clearIntentError: () => void;
  /** `MatchPaused` payload while the match is paused; `null` otherwise. */
  readonly pausedInfo: IMatchPausedInfo | null;
  /** Terminal `Close` payload once the match has closed; `null` before. */
  readonly closedInfo: IMatchClosedInfo | null;
  /** Public client delivery/connection facts for the tactical lifecycle strip. */
  readonly clientLifecycle?: IClientLifecycleState;
  /**
   * The authoritative-history signal the server's refusals produce
   * (umbrella 19.2, 3b-i). `PROJECTION_REBUILDING` while a correction
   * lease is rebuilding this match's history; a typed STALE_BRANCH
   * payload while live combat branch admission refuses; `null`
   * otherwise. The tactical surface derives rebuilding or blocked from
   * this, and gates commands on that posture.
   */
  readonly projectionSignal: TacticalLifecycleProjectionSignal | null;
}

// =============================================================================
// Hook
// =============================================================================

/**
 * Connect to a multiplayer match and surface its state to React. The
 * connection is established on mount and torn down on unmount.
 *
 * Re-renders when:
 *   - status transitions
 *   - a new event arrives (and the mirror is rebuilt)
 *   - a `LobbyUpdated` snapshot lands
 *   - an error frame is received
 *
 * The returned `sendIntent` / `sendGameIntent` are stable across
 * renders (memoised) so they're safe to pass into child components.
 */
export function useMultiplayerSession(
  url: string | null,
  matchId: string | null,
  auth: IClientAuth | null,
  options: IUseMultiplayerSessionOptions = {},
): IUseMultiplayerSessionResult {
  const [status, setStatus] = useState<MultiplayerStatus>('idle');
  const [lobbyState, setLobbyState] = useState<ILobbyUpdated | null>(null);
  const [ownPicks, setOwnPicks] = useState<IOwnPicks | null>(null);
  const [events, setEvents] = useState<readonly unknown[]>([]);
  const [error, setError] = useState<IMultiplayerError | null>(null);
  const [lastSeq, setLastSeq] = useState<number>(-1);
  const [orders, setOrders] = useState<readonly ILastOrder[]>([]);
  const [intentError, setIntentError] = useState<IMultiplayerError | null>(
    null,
  );
  const [wentBackTo, setWentBackTo] = useState<IWentBackTo | null>(null);
  const [pausedInfo, setPausedInfo] = useState<IMatchPausedInfo | null>(null);
  const [closedInfo, setClosedInfo] = useState<IMatchClosedInfo | null>(null);
  const [offersReconnect, setOffersReconnect] = useState(false);
  const [snapshot, setClientLifecycle] = useState<IClientLifecycleSnapshot>(
    EMPTY_CLIENT_LIFECYCLE,
  );
  const [projection, setProjectionSignal] = useState<IProjectionNotice | null>(
    null,
  );
  // The full, uncapped game-event log the mirror is rebuilt from. Kept
  // in React state (not just a ref) so a new event triggers a rebuild +
  // re-render; kept SEPARATE from the capped `events` tail because the
  // mirror must apply every event since `GameCreated` to stay in sync.
  const [mirrorLog, setMirrorLog] = useState<readonly unknown[]>([]);

  // Stable ref for the live client so `sendIntent` can be memoised
  // without depending on a state value that re-renders on every event.
  const clientRef = useRef<IMultiplayerClient | null>(null);
  const lobbyStateRef = useRef<ILobbyUpdated | null>(null);

  useEffect(() => {
    // SSR + pre-config gate: nothing to do until the page has all four
    // pieces it needs (browser env, url, matchId, auth blob).
    if (typeof window === 'undefined') return;
    if (!url || !matchId || !auth) return;

    resetMultiplayerConnectionState({
      setStatus,
      setError,
      setIntentError,
      setPausedInfo,
      setClosedInfo,
      setClientLifecycle,
      setMirrorLog,
      setOffersReconnect,
      setProjectionSignal,
      setWentBackTo,
    });

    setOrders([]);
    return connectMultiplayerSession({
      onOrder: (item) =>
        setOrders((previous) => {
          const index = previous.findIndex(
            (other) => other.order.intentId === item.order.intentId,
          );
          if (index < 0) return [...previous, item];
          const updated = [...previous];
          updated[index] = item;
          return updated;
        }),
      auth,
      clientRef,
      lobbyStateRef,
      matchId,
      options,
      setClosedInfo,
      setClientLifecycle,
      setError,
      setEvents,
      setIntentError,
      setLastSeq,
      setLobbyState,
      setMirrorLog,
      setOffersReconnect,
      setOwnPicks,
      setPausedInfo,
      setProjectionSignal,
      setStatus,
      setWentBackTo,
      url,
    });

    // We intentionally re-run only on identity change of url/matchId/
    // auth.playerId — `options.socketFactory` is expected to be stable
    // (test fixtures memoise it; pages don't pass it). Auth tokens
    // refreshing under the hood don't need a reconnect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, matchId, auth?.playerId]);

  const sendIntent = useCallback((intent: IIntentPayload) => {
    clientRef.current?.send(intent);
  }, []);

  // Build the mirror session + its event list from the uncapped log.
  // Memoised on the log identity so a re-render that does not change
  // the event stream reuses the prior immutable session.
  // Replay-safety PR 19B: the mirror is gated - a blocked stream
  // publishes NO partial session/event list; the typed evidence is
  // exposed for the truthful blocked-state UI (PR 20).
  const mirrorGate: MirrorSessionGateResult = useMemo(
    () => buildMirrorSessionGated(mirrorLog),
    [mirrorLog],
  );
  const mirrorSession = 'session' in mirrorGate ? mirrorGate.session : null;
  const mirrorEvents = useMemo(
    () => ('session' in mirrorGate ? mirrorGate.events : []),
    [mirrorGate],
  );
  const mirrorBlocked =
    mirrorGate.kind === 'blocked' ? mirrorGate.blockedEvents : null;
  const mirrorNeedsReload =
    mirrorBlocked?.some((event) => event.reason === 'reload-required') === true;
  useEffect(() => {
    if (mirrorBlocked) clientRef.current?.close();
  }, [mirrorBlocked]);

  const shownPhase = useRef<IAdvancePhaseIntent['from']>(undefined);
  shownPhase.current = mirrorSession
    ? {
        turn: mirrorSession.currentState.turn,
        phase: mirrorSession.currentState.phase,
      }
    : undefined;
  const sendGameIntent = useCallback((intent: IGameIntent): boolean => {
    if (!clientRef.current) return false;
    const payload = toServerIntent(intent);
    if (!payload) return false;
    clientRef.current.send(
      payload.kind === 'AdvancePhase'
        ? { ...payload, from: shownPhase.current }
        : payload,
    );

    return true;
  }, []);

  const reconnectNow = useCallback(() => {
    clientRef.current?.reconnectNow();
  }, []);

  const { heldSides, side } = useBoardSide(
    mirrorSession,
    lobbyState?.seats ?? [],
    auth?.playerId,
  );
  const noticeSide =
    !lobbyState && auth && auth.playerId === options.verifiedMissionHostId
      ? GameSide.Player
      : heldSides.includes(side)
        ? side
        : null;
  const visibleOrders = ordersForSide(orders, noticeSide);
  const background =
    projection?.side !== undefined && projection.side !== noticeSide;
  const projectionSignal = background ? null : (projection?.signal ?? null);
  const clientLifecycle = useMemo(() => {
    const { pendingVoteSides = [], ...transport } = snapshot;
    const hidden = pendingVoteSides.filter((owner) => owner !== noticeSide);
    return {
      ...transport,
      pendingIntentCount: transport.pendingIntentCount - hidden.length,
      ...(background &&
        (status === 'ready' || status === 'paused') && {
          backgroundRecovery: true,
        }),
    };
  }, [snapshot, noticeSide, background, status]);
  const firstOrder = visibleOrders[0];
  const clearIntentError = useCallback(() => {
    if (intentError || !firstOrder) {
      setIntentError(null);
      return;
    }
    const id = firstOrder.order.intentId;
    if (id) clientRef.current?.dismissOrder?.(id);
    setOrders((items) => items.filter((item) => item.order.intentId !== id));
  }, [intentError, firstOrder]);

  return {
    status: mirrorBlocked
      ? mirrorNeedsReload
        ? 'reload-required'
        : 'error'
      : status,
    lobbyState,
    ownPicks,
    events,
    error: mirrorBlocked
      ? {
          code: mirrorNeedsReload ? 'reload-required' : 'INVALID_HISTORY',
          reason: mirrorNeedsReload
            ? REPLAY_FIDELITY_RELOAD_REASON
            : 'Match history is invalid and cannot be loaded.',
        }
      : error,
    sendIntent,
    lastSeq,
    mirrorSession,
    mirrorEvents,
    wentBackTo,
    mirrorBlocked,
    sendGameIntent,
    intentError:
      intentError ??
      (firstOrder ? lastOrderNotice(firstOrder, visibleOrders.length) : null),
    reconnectNow: offersReconnect ? reconnectNow : null,
    clearIntentError,
    pausedInfo,
    closedInfo,
    clientLifecycle,
    projectionSignal,
  };
}

const EMPTY_CLIENT_LIFECYCLE: IClientLifecycleState = {
  blockedBySequenceCollision: false,
  pendingIntentCount: 0,
  ready: false,
  reconnectScheduled: false,
  recoveringFromGap: false,
};
