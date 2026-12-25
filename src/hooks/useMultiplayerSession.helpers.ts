import type { Dispatch, MutableRefObject, SetStateAction } from 'react';

import type {
  IClientAuth,
  IClientLifecycleState,
  IConnectOptions,
  IMultiplayerClient,
} from '@/lib/multiplayer/client';
import type { TacticalLifecycleProjectionSignal } from '@/lib/multiplayer/tacticalLifecycleState';
import type {
  ILobbyUpdated,
  IMatchPaused,
  IOwnPicks,
  ISeatTimedOut,
  IServerMessage,
} from '@/types/multiplayer/Protocol';

import { connect } from '@/lib/multiplayer/client';
import { MATCH_PAUSE_MESSAGES } from '@/lib/multiplayer/matchPauseCopy';
import {
  isTacticalBranchRefusal,
  projectionSignalFromServerError,
} from '@/lib/multiplayer/tacticalLifecycleState';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { isReplayFidelityReloadRequired } from '@/types/gameplay/ReplayFidelityVersion';

import type {
  IMatchClosedInfo,
  IMatchPausedInfo,
  IMultiplayerError,
  MultiplayerStatus,
} from './useMultiplayerSession';

/**
 * Cap the consumer-facing `events` tail so a long match doesn't unbound
 * React state. The mirror keeps its own uncapped log.
 */
const MAX_EVENTS_RETAINED = 200;

interface MultiplayerSetters {
  readonly setClosedInfo: Dispatch<SetStateAction<IMatchClosedInfo | null>>;
  readonly setClientLifecycle: Dispatch<SetStateAction<IClientLifecycleState>>;
  readonly setError: Dispatch<SetStateAction<IMultiplayerError | null>>;
  readonly setEvents: Dispatch<SetStateAction<readonly unknown[]>>;
  readonly setIntentError: Dispatch<SetStateAction<IMultiplayerError | null>>;
  readonly setLastSeq: Dispatch<SetStateAction<number>>;
  readonly setLobbyState: Dispatch<SetStateAction<ILobbyUpdated | null>>;
  readonly setMirrorLog: Dispatch<SetStateAction<readonly unknown[]>>;
  readonly setOffersReconnect: Dispatch<SetStateAction<boolean>>;
  readonly setOwnPicks: Dispatch<SetStateAction<IOwnPicks | null>>;
  readonly setPausedInfo: Dispatch<SetStateAction<IMatchPausedInfo | null>>;
  readonly setProjectionSignal: Dispatch<
    SetStateAction<TacticalLifecycleProjectionSignal | null>
  >;
  readonly setStatus: Dispatch<SetStateAction<MultiplayerStatus>>;
}

interface ConnectionOptions extends MultiplayerSetters {
  readonly auth: IClientAuth;
  readonly clientRef: MutableRefObject<IMultiplayerClient | null>;
  readonly lobbyStateRef: MutableRefObject<ILobbyUpdated | null>;
  readonly matchId: string;
  readonly options: IConnectOptions;
  readonly url: string;
}

interface EventHandlerContext extends MultiplayerSetters {
  readonly auth: IClientAuth;
  readonly client: IMultiplayerClient;
  readonly lobbyStateRef: MutableRefObject<ILobbyUpdated | null>;
  /** Set by a replace-stream replay until its first game event lands. */
  readonly mirrorReplacement: { pending: boolean };
}

export function resetMultiplayerConnectionState(
  setters: Pick<
    MultiplayerSetters,
    | 'setClosedInfo'
    | 'setClientLifecycle'
    | 'setError'
    | 'setIntentError'
    | 'setMirrorLog'
    | 'setOffersReconnect'
    | 'setPausedInfo'
    | 'setProjectionSignal'
    | 'setStatus'
  >,
): void {
  setters.setStatus('connecting');
  clearMatchPause(setters);
  setters.setIntentError(null);
  setters.setClosedInfo(null);
  setters.setOffersReconnect(false);
  // A reconnect re-reads history from the server; whatever rebuild the
  // previous connection was told about is not this connection's fact.
  setters.setProjectionSignal(null);
  setters.setClientLifecycle({
    blockedBySequenceCollision: false,
    pendingIntentCount: 0,
    ready: false,
    reconnectScheduled: false,
    recoveringFromGap: false,
  });
  setters.setMirrorLog([]);
}

/**
 * Connect the client and route its events into the hook's React state:
 * readiness, projected events (appended to the mirror log), errors,
 * close and lifecycle. A replace-stream replay marks the mirror for
 * replacement: its first replayed game event replaces the mirror log
 * instead of being appended (or `ready` empties it when the replay
 * carried none), so the surface never renders an empty mirror between
 * ReplayStart and ReplayEnd. Returns the teardown that unsubscribes
 * every listener and closes the client.
 */
export function connectMultiplayerSession(
  params: ConnectionOptions,
): () => void {
  const client = connect(params.url, params.matchId, params.auth, {
    reconnect: params.options.reconnect ?? true,
    socketFactory: params.options.socketFactory,
  });
  params.clientRef.current = client;
  params.setClientLifecycle(client.lifecycle());
  const mirrorReplacement = { pending: false };

  const unsubReady = client.on('ready', () => {
    handleMatchResumed(params);
    params.setOffersReconnect(false);
    params.setLastSeq(client.lastSeq());
    // The rejected command can already be behind our applied cursor.
    // A successful empty resync also releases the stale-branch posture.
    params.setProjectionSignal((signal) =>
      isTacticalBranchRefusal(signal) ? null : signal,
    );
    // A replace-stream replay that carried no game event still voids
    // the mirror it replaced.
    if (mirrorReplacement.pending) {
      mirrorReplacement.pending = false;
      params.setMirrorLog([]);
    }
  });
  const eventContext = { ...params, client, mirrorReplacement };
  const unsubEvent = client.on('event', (raw) =>
    handleMultiplayerEvent(raw, eventContext),
  );
  const unsubError = client.on('error', (payload) =>
    handleClientError(payload, params),
  );
  const unsubClose = client.on('close', createClientCloseHandler(params));
  // Follows the `close` of a dropped connection: it is not the match's end.
  const unsubReconnect = client.on('reconnect', (payload) => {
    params.setStatus('connecting');
    params.setClosedInfo(null);
    params.setOffersReconnect(
      (payload as { offersButton: boolean }).offersButton,
    );
  });
  const unsubLifecycle = client.on('lifecycle', () => {
    params.setClientLifecycle(client.lifecycle());
  });
  const unsubStreamReplaced = client.on(
    'streamReplaced',
    createStreamReplacedHandler({
      mirrorReplacement,
      setIntentError: params.setIntentError,
    }),
  );

  return () => {
    unsubReady();
    unsubEvent();
    unsubError();
    unsubClose();
    unsubReconnect();
    unsubLifecycle();
    unsubStreamReplaced();
    const ownsConnection = params.clientRef.current === client;
    closeClient(params.clientRef, client);
    if (ownsConnection) useGameplayStore.getState().resetLocalMatchStatus();
  };
}

/**
 * Local-only discriminator for the non-fatal intent notice channel. The
 * server never sends it: a server `Error` frame leaves `kind` unset and
 * is always a refusal; only the client's own handling (a rewind, a host
 * change) marks an informational notice.
 */
export enum IntentNoticeKind {
  Rejection = 'rejection',
  PendingOrdersCleared = 'pending-orders-cleared',
  /** Another player, or this one, took over as host. */
  HostChanged = 'host-changed',
}

/** Shown when a committed rewind dropped commands still awaiting an answer. */
export const PENDING_ORDERS_CLEARED_NOTICE =
  'Match rewound. Pending orders were cleared. Check the current turn before submitting again.';

/**
 * A replace-stream replay (a committed GM rewind) voids every event the
 * mirror was built from; the replayed events that follow replace it.
 * The client also drops unanswered commands issued against the voided
 * stream, and the player is told only when at least one was dropped.
 */
export function createStreamReplacedHandler(context: {
  readonly mirrorReplacement: { pending: boolean };
  readonly setIntentError: MultiplayerSetters['setIntentError'];
}): (payload: unknown) => void {
  return (payload) => {
    context.mirrorReplacement.pending = true;
    const cleared =
      typeof payload === 'object' && payload !== null
        ? Reflect.get(payload, 'clearedPendingIntentCount')
        : undefined;
    if (typeof cleared === 'number' && cleared > 0) {
      context.setIntentError({
        kind: IntentNoticeKind.PendingOrdersCleared,
        reason: PENDING_ORDERS_CLEARED_NOTICE,
      });
    }
  };
}

/**
 * WHAT: Maps a client-emitted error payload onto the tactical projection channel.
 * WHY: handleClientError used to drop every non-rebuild code, so a STALE_BRANCH
 * frame never reached the surface; this is the single admission point.
 */
export function mapClientErrorToProjectionSignal(
  payload: unknown,
): TacticalLifecycleProjectionSignal | null {
  if (typeof payload !== 'object' || payload === null) return null;
  if (payload instanceof Error) return null;
  const code = Reflect.get(payload, 'code');
  if (typeof code !== 'string') return null;
  return projectionSignalFromServerError(code, payload);
}

function handleMultiplayerEvent(
  raw: unknown,
  context: EventHandlerContext,
): void {
  const kind = getEnvelopeKind(raw);

  if (kind === 'LobbyUpdated') {
    handleLobbyUpdated(raw as ILobbyUpdated, context);
    return;
  }
  if (kind === 'OwnPicks') {
    context.setOwnPicks(raw as IOwnPicks);
    return;
  }
  if (kind === 'MatchPaused') {
    handleMatchPaused(raw as IMatchPaused, context);
    return;
  }
  if (kind === 'MatchResumed') {
    handleMatchResumed(context);
    return;
  }
  if (kind === 'SeatTimedOut') {
    handleSeatTimedOut(raw as ISeatTimedOut, context);
    return;
  }
  if (kind === 'HostMigrated') {
    handleHostMigrated(
      raw as Extract<IServerMessage, { readonly kind: 'HostMigrated' }>,
      context,
    );
    return;
  }

  // A projected authoritative match event carries no envelope `kind` -
  // the client emits the inner event, not the `Event` wrapper. That
  // frame is the server saying "here is history again", which is
  // exactly what a rebuild refusal was waiting for. Campaign envelopes
  // reach this line too and deliberately do NOT clear it: they say
  // nothing about this match's tactical stream.
  if (kind === null) context.setProjectionSignal(null);
  appendGameEvent(raw, context);
}

function handleLobbyUpdated(
  lobby: ILobbyUpdated,
  context: EventHandlerContext,
): void {
  context.lobbyStateRef.current = lobby;
  context.setLobbyState(lobby);
}

/**
 * The server moved host privileges: the lobby snapshot takes the new host
 * id, so host-only controls follow it, and the player is told who it is by
 * the name on their seat.
 */
function handleHostMigrated(
  migrated: Extract<IServerMessage, { readonly kind: 'HostMigrated' }>,
  context: EventHandlerContext,
): void {
  const lobby = context.lobbyStateRef.current;
  if (lobby) {
    handleLobbyUpdated(
      { ...lobby, hostPlayerId: migrated.hostPlayerId },
      context,
    );
  }
  const name =
    lobby?.seats.find(
      (seat) => seat.occupant?.playerId === migrated.hostPlayerId,
    )?.occupant?.displayName ?? 'Another player';
  const isMe = migrated.hostPlayerId === context.auth.playerId;
  const returned = migrated.reason === 'first-host-returned';
  context.setIntentError({
    kind: IntentNoticeKind.HostChanged,
    reason: returned
      ? isMe
        ? 'You are back and are the host again.'
        : `${name} is back and is the host again.`
      : isMe
        ? 'You are now the host.'
        : `${name} is now the host.`,
  });
}

function handleMatchPaused(
  paused: IMatchPaused,
  context: EventHandlerContext,
): void {
  const store = useGameplayStore.getState();
  if (store.localMatchStatus === 'aborted') return;
  context.setStatus('paused');
  // Only a pending seat has a reconnect grace. A GM or opponent-fault
  // pause with no pending seat must not invent one, and a snapshot that
  // no longer names a seat drops the earlier peer grace.
  const peerPending =
    paused.reason === 'peer-pending' || paused.pendingSlots.length > 0;
  // A seat without a grace is past it: the match waits with no countdown.
  const remainingMs = paused.graceRemainingMs ?? 0;
  if (peerPending) {
    const isHost =
      context.lobbyStateRef.current?.hostPlayerId != null &&
      context.lobbyStateRef.current.hostPlayerId === context.auth.playerId;
    store.setLocalMatchStatus(isHost ? 'guestPending' : 'hostPending', {
      graceMs: remainingMs,
      nowMs: Date.now(),
    });
    if (paused.pendingExpiresAtMs != null) {
      store.setLocalMatchGraceDeadline(paused.pendingExpiresAtMs);
    }
  } else {
    store.setLocalMatchStatus('live');
  }
  context.setPausedInfo({
    reason: paused.reason,
    pendingSlots: paused.pendingSlots,
    graceRemainingMs: remainingMs,
    pendingExpiresAtMs: peerPending
      ? (paused.pendingExpiresAtMs ?? null)
      : null,
  });
  const remainingSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  context.setError({
    code: 'MATCH_PAUSED',
    reason:
      paused.reason === 'peer-pending'
        ? `Waiting for opponent to reconnect (${remainingSeconds} seconds remaining)...`
        : MATCH_PAUSE_MESSAGES[paused.reason],
  });
}

type MatchLifecycleSetters = Pick<
  MultiplayerSetters,
  'setStatus' | 'setError' | 'setPausedInfo'
>;

function clearMatchPause(
  context: Pick<MatchLifecycleSetters, 'setError' | 'setPausedInfo'>,
): void {
  context.setPausedInfo(null);
  context.setError(null);
}

function handleMatchResumed(context: MatchLifecycleSetters): void {
  const store = useGameplayStore.getState();
  if (store.localMatchStatus === 'aborted') return;
  store.setLocalMatchStatus('live');
  context.setStatus('ready');
  clearMatchPause(context);
}

function handleSeatTimedOut(
  timed: ISeatTimedOut,
  context: EventHandlerContext,
): void {
  context.setStatus('error');
  clearMatchPause(context);
  context.setError({
    code: 'SEAT_TIMED_OUT',
    reason: `Seat ${timed.slotId} timed out.`,
  });
  useGameplayStore.getState().setLocalMatchStatus('aborted');
}

/**
 * Append one delivered payload to the capped events tail and to the
 * mirror log. The first projected game event after a replace-stream
 * replay began replaces the mirror log instead, so the old stream and
 * the replayed one are never mixed and never shown empty in between.
 */
function appendGameEvent(raw: unknown, context: EventHandlerContext): void {
  context.setEvents((prev) => {
    const next = prev.concat([raw]);
    return next.length > MAX_EVENTS_RETAINED
      ? next.slice(next.length - MAX_EVENTS_RETAINED)
      : next;
  });
  const replaces =
    context.mirrorReplacement.pending && getEnvelopeKind(raw) === null;
  if (replaces) context.mirrorReplacement.pending = false;
  context.setMirrorLog((prev) => (replaces ? [raw] : prev.concat([raw])));
  context.setLastSeq(context.client.lastSeq());
}

function handleClientError(
  payload: unknown,
  setters: Pick<
    MultiplayerSetters,
    'setError' | 'setIntentError' | 'setProjectionSignal' | 'setStatus'
  >,
): void {
  const err = payload as { code?: string; reason?: string } | Error;
  if (err instanceof Error) {
    setters.setStatus('error');
    setters.setError({ code: 'CLIENT_ERROR', reason: err.message });
    return;
  }
  if (isReplayFidelityReloadRequired(err)) {
    setters.setStatus('reload-required');
    setters.setError({ code: 'reload-required', reason: err.reason });
    return;
  }
  if (err.code === 'INVALID_HISTORY') {
    setters.setStatus('error');
    setters.setError(err);
    return;
  }
  if (typeof err.code === 'string' && err.code !== 'CLIENT_ERROR') {
    // A projection or branch refusal is BOTH a refusal and a posture.
    // The toast keeps its channel (a player asked for something and did
    // not get it); the signal is what makes the surface stop offering
    // more. An unrelated refusal arriving mid-rebuild must not clear a
    // posture it knows nothing about.
    const signal = mapClientErrorToProjectionSignal(err);
    if (signal !== null) setters.setProjectionSignal(signal);
    setters.setIntentError({ code: err.code, reason: err.reason });
    return;
  }
  setters.setStatus('error');
  setters.setError({ code: err.code, reason: err.reason });
}

function createClientCloseHandler(
  setters: MatchLifecycleSetters &
    Pick<MultiplayerSetters, 'setClosedInfo' | 'setOffersReconnect'>,
): (payload: unknown) => void {
  return (payload) => {
    setters.setStatus('closed');
    setters.setOffersReconnect(false);
    clearMatchPause(setters);
    setters.setClosedInfo(getClosedInfo(payload));
  };
}

function getClosedInfo(payload: unknown): IMatchClosedInfo {
  if (!payload || typeof payload !== 'object') return {};
  const closeInfo = payload as { code?: string; reason?: string };
  return { code: closeInfo.code, reason: closeInfo.reason };
}

function closeClient(
  clientRef: MutableRefObject<IMultiplayerClient | null>,
  client: IMultiplayerClient,
): void {
  try {
    client.close();
  } catch {
    // ignore - already closed
  }
  if (clientRef.current === client) {
    clientRef.current = null;
  }
}

function getEnvelopeKind(raw: unknown): string | null {
  if (typeof raw !== 'object' || raw === null || !('kind' in raw)) {
    return null;
  }
  const kind = (raw as { kind?: unknown }).kind;
  return typeof kind === 'string' ? kind : null;
}
