import type { Dispatch, MutableRefObject, SetStateAction } from 'react';

import type {
  IClientAuth,
  IClientLifecycleSnapshot,
  IClientLifecycleState,
  IConnectOptions,
  IMultiplayerClient,
} from '@/lib/multiplayer/client';
import type { TacticalLifecycleProjectionSignal } from '@/lib/multiplayer/tacticalLifecycleState';
import type {
  IIntent,
  ILobbyUpdated,
  IMatchPaused,
  IOwnPicks,
  IServerMessage,
  IWentBackTo,
} from '@/types/multiplayer/Protocol';

import { connect } from '@/lib/multiplayer/client';
import { lastOrderStore, type ILastOrder } from '@/lib/multiplayer/lastOrder';
import { MATCH_PAUSE_MESSAGES } from '@/lib/multiplayer/matchPauseCopy';
import { isPrivateVote } from '@/lib/multiplayer/privateVote';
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

import {
  createStreamReplacedHandler,
  IntentNoticeKind,
} from './multiplayerNotices';

/**
 * Cap the consumer-facing `events` tail so a long match doesn't unbound
 * React state. The mirror keeps its own uncapped log.
 */
const MAX_EVENTS_RETAINED = 200;

export interface IProjectionNotice {
  readonly signal: TacticalLifecycleProjectionSignal;
  readonly side?: string;
}

interface MultiplayerSetters {
  readonly setClosedInfo: Dispatch<SetStateAction<IMatchClosedInfo | null>>;
  readonly setClientLifecycle: Dispatch<
    SetStateAction<IClientLifecycleSnapshot>
  >;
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
    SetStateAction<IProjectionNotice | null>
  >;
  readonly setStatus: Dispatch<SetStateAction<MultiplayerStatus>>;
  readonly setWentBackTo: Dispatch<SetStateAction<IWentBackTo | null>>;
}

interface ConnectionOptions extends MultiplayerSetters {
  readonly onOrder: (order: ILastOrder) => void;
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

/** A client that is not connected yet, and has nothing under way. */
export const EMPTY_CLIENT_LIFECYCLE: IClientLifecycleState = {
  blockedBySequenceCollision: false,
  pendingIntentCount: 0,
  ready: false,
  reconnectScheduled: false,
  recoveringFromGap: false,
};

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
    | 'setWentBackTo'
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
  setters.setClientLifecycle(EMPTY_CLIENT_LIFECYCLE);
  setters.setMirrorLog([]);
  setters.setWentBackTo(null);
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
    lastOrder: lastOrderStore(params.matchId, params.auth.playerId),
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
    params.setProjectionSignal((notice) =>
      isTacticalBranchRefusal(notice?.signal ?? null) ? null : notice,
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
  const unsubWentBack = client.on('wentBackTo', (to) =>
    params.setWentBackTo(to as IWentBackTo),
  );
  const unsubLastOrder = client.on('lastOrder', (last) =>
    params.onOrder(last as ILastOrder),
  );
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
    unsubWentBack();
    unsubLastOrder();
    unsubStreamReplaced();
    const ownsConnection = params.clientRef.current === client;
    closeClient(params.clientRef, client);
    if (ownsConnection) useGameplayStore.getState().resetLocalMatchStatus();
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
  const { hostPlayerId } = migrated;
  const lobby = context.lobbyStateRef.current;
  if (lobby) handleLobbyUpdated({ ...lobby, hostPlayerId }, context);
  const seat = lobby?.seats.find((s) => s.occupant?.playerId === hostPlayerId);
  const [who, be] =
    hostPlayerId === context.auth.playerId
      ? ['You', 'are']
      : [seat?.occupant?.displayName ?? 'Another player', 'is'];
  context.setIntentError({
    kind: IntentNoticeKind.HostChanged,
    reason:
      migrated.reason === 'first-host-returned'
        ? `${who} ${be} back and ${be} the host again.`
        : `${who} ${be} now the host.`,
  });
}

function handleMatchPaused(
  paused: IMatchPaused,
  context: EventHandlerContext,
): void {
  const store = useGameplayStore.getState();
  if (store.localMatchStatus === 'aborted') return;
  context.setStatus('paused');
  // Only a pending seat of a co-op mission has a reconnect grace. A GM or opponent-fault
  // pause with no pending seat must not invent one, and a snapshot that
  // no longer names a seat drops the earlier peer grace.
  const peerPending =
    paused.reason === 'peer-pending' || paused.pendingSlots.length > 0;
  // Without a grace the match waits with no countdown.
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
  context.setError({
    code: 'MATCH_PAUSED',
    reason:
      paused.reason === 'peer-pending'
        ? 'Waiting for a player to come back.'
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
  > &
    Pick<ConnectionOptions, 'onOrder'>,
): void {
  const err = payload as
    | { code?: string; reason?: string; privateVote?: IIntent }
    | Error;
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
    if (signal !== null) {
      const vote = err.privateVote?.intent;
      const side = vote && isPrivateVote(vote) ? vote.side : undefined;
      // A private refusal cannot replace a recovery everyone already sees.
      setters.setProjectionSignal((prior) =>
        side && prior && !prior.side
          ? prior
          : { signal, ...(side && { side }) },
      );
    }
    if (err.privateVote) {
      setters.onOrder({
        order: err.privateVote,
        answer: { result: 'refused', code: err.code, reason: err.reason },
      });
    } else setters.setIntentError({ code: err.code, reason: err.reason });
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
