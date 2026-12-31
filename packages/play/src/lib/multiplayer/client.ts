/**
 * Multiplayer client wrapper.
 *
 * Framework-agnostic connect-and-listen API around a WebSocket. Browser
 * WebSocket and Node `ws.WebSocket` both satisfy the structural
 * `IClientWebSocket` shape used here, so the client works in tests (mock
 * socket), Node (e.g., load test), and the browser without conditional
 * code paths.
 *
 * Behaviour summary:
 *   - On connect, sends `SessionJoin` immediately.
 *   - Buffers `Event` messages received during the initial replay
 *     window. Replay sequence: `ReplayStart` → 0+ `ReplayChunk` →
 *     `ReplayEnd`. Once `ReplayEnd` fires, the `ready` listener gets
 *     the buffered + flushed event stream and subsequent live events.
 *   - On disconnect, keeps trying to reconnect (`reconnector.ts`) until
 *     the caller invokes `close()`, the server gives an answer that
 *     another try cannot change, or the sign-in has expired or is refused.
 *   - All inbound messages are zod-validated; an invalid frame is ignored
 *     without any signal.
 */

import type { IAttackInvalidPayload } from '@/types/gameplay/GameSessionAttackEvents';

import { rulesFingerprint } from '@/constants/appVersion';
import { GameEventType } from '@/types/gameplay/GameSessionCoreTypes';
import {
  REPLAY_FIDELITY_READER_MAX_VERSION,
  ReplayFidelityVersionError,
  isReplayFidelityReloadRequired,
} from '@/types/gameplay/ReplayFidelityVersion';
import {
  encodeTokenForWire,
  type IPlayerToken,
} from '@/types/multiplayer/Player';
import {
  ClientMessageSchema,
  ServerMessageSchema,
  HEARTBEAT_INTERVAL_MS,
  MATCH_LOAD_FAILED,
  MATCH_RECORD_UNREADABLE,
  RETRY_COMMITTED_ORDER,
  RETRY_PENDING_ADMISSION,
  type IClientMessage,
  type IServerMessage,
  type IIntentPayload,
  type IReplayEnd,
  type IWentBackTo,
  nowIso,
} from '@/types/multiplayer/Protocol';
import { attackRefusal } from '@/utils/gameplay/attackRefusal';
import { readClientBattleOpening } from '@/utils/gameplay/battleOpening';
import { beginTiming } from '@/utils/timing';
import { generateUUID } from '@/utils/uuid';

import { credentialExpired } from './credentialExpiry';
import {
  OrderHistory,
  type ILastOrderStore,
  type OrderAnswer,
  type ILastOrder,
} from './lastOrder';
import { isPrivateVote } from './privateVote';
import { createReconnector, type IReconnector } from './reconnector';
import { isLobbySetup } from './server/matchIntentKinds';
import { startOpenDeadline, startSilenceDeadline } from './silenceDeadline';
import {
  credentialProtocols,
  WS_SIGN_IN_REFUSED,
} from './socketCredentialProtocol';

/**
 * Events the client emits to consumers. `event` carries the raw engine
 * event payload (caller casts to the engine's `IGameEvent` type when
 * using).
 */
export type IClientEventName =
  | 'ready' // replay drained — live events follow
  | 'event' // a live game event arrived
  | 'error' // server rejected something
  | 'close' // connection terminated (either side)
  | 'reconnect' // reconnection attempt scheduled
  | 'lifecycle' // public transport/delivery snapshot changed
  | 'wentBackTo' // the last rewind, named at the start of each replay
  | 'streamReplaced' // a replay replaces every event applied so far
  | 'lastOrder'; // what became of an order given before the page or line was lost

/** What `streamReplaced` tells. */
export interface IStreamReplaced {
  readonly matchId: string;
  /** Orders safe to mention on every side of a shared screen. */
  readonly clearedPendingIntentCount: number;
  /** Present when a rewind this page had not heard of was the cause. */
  readonly wentBackTo?: IWentBackTo;
}

export type IClientEventHandler = (payload: unknown) => void;

/** Public lifecycle facts for stateful consumer surfaces. */
export interface IClientLifecycleState {
  readonly blockedBySequenceCollision: boolean;
  readonly pendingIntentCount: number;
  /** Keep the connection gate closed without announcing another board's refusal. */
  readonly backgroundRecovery?: boolean;
  readonly ready: boolean;
  /** From a lost connection until a new one is open. */
  readonly reconnectScheduled: boolean;
  readonly recoveringFromGap: boolean;
  /** Why the server could not load the match; until the next try succeeds. */
  readonly loadFailed?: MatchLoadFailure;
}

/**
 * `damaged` once the server has found the stored match unreadable three times
 * in a row. The client goes on trying either way: the match may be repaired.
 */
export type MatchLoadFailure = 'retrying' | 'damaged' | false;

const UNREADABLE_ANSWERS_BEFORE_DAMAGED = 3;

// Only the session binding sees the unprojected count and vote audiences.
// Take both from one snapshot so a handoff never needs a second socket event.
export interface IClientLifecycleSnapshot extends IClientLifecycleState {
  readonly pendingVoteSides?: readonly string[];
}

export interface IMultiplayerClient {
  send(intent: IIntentPayload): void;
  dismissOrder?(intentId: string): void;
  on(event: IClientEventName, handler: IClientEventHandler): () => void;
  close(): void;
  /** Try now instead of waiting. Does nothing while connected. */
  reconnectNow(): void;
  /**
   * Legacy display high-water, or `-1` before any event carrying
   * `sequence`. It is never used for admission or SessionJoin resume;
   * player projections use delivery-space receipts for both.
   */
  lastSeq(): number;
  /** True after `ReplayEnd` has fired for the current connection. */
  isReady(): boolean;
  /** Current public transport/delivery snapshot for persistent UI posture. */
  lifecycle(): IClientLifecycleSnapshot;
}

/**
 * Structural type for the WebSocket the client manages. Browser
 * `WebSocket` and Node `ws.WebSocket` both satisfy this. We avoid
 * importing the `ws` types so this module ships cleanly into the
 * browser bundle.
 */
export interface IClientWebSocket {
  send(data: string): void;
  close(): void;
  readyState: number;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onclose: ((ev: unknown) => void) | null;
}

/**
 * Factory the consumer can override in tests to inject a mock socket.
 * Defaults to the global `WebSocket` constructor in environments where
 * it exists.
 */
export type WebSocketFactory = (
  url: string,
  protocols?: string[],
) => IClientWebSocket;

/** The `close` code when the drop finds the player's sign-in expired. */
export const SIGN_IN_EXPIRED = 'SIGN_IN_EXPIRED';
/** The `close` code when the server does not accept the sign-in. */
export const SIGN_IN_REFUSED = 'SIGN_IN_REFUSED';

export interface IConnectOptions {
  /** Override the WebSocket factory (tests). */
  socketFactory?: WebSocketFactory;
  /** Disable auto-reconnect (tests, controlled shutdown). */
  reconnect?: boolean;
  /** Keeps outstanding orders and unread answers across reloads and token renewal. */
  lastOrder?: ILastOrderStore;
}

// Internal state

interface IClientState {
  socket: IClientWebSocket | null;
  closedByCaller: boolean;
  ready: boolean;
  /** The server said it could not load the match, and it has not been ready since. */
  loadFailed: boolean;
  /** How often in a row the server found the stored match unreadable. */
  unreadableAnswers: number;
  // Live events wait here until the replay ends.
  pendingLiveEvents: IQueuedInboundEvent[];
  /**
   * Commands sent but not yet answered, keyed by the id they went out
   * with. Lobby setup can be retried. Battle orders are checked by id.
   */
  pendingIntents: Map<
    string,
    {
      readonly envelope: IClientMessage;
      awaitingPublication: boolean;
      endTiming?: () => void;
    }
  >;
  readonly orders: OrderHistory;
  historyChanged: boolean;
  /** Which server history the applied delivery numbers and orders name. */
  streamGeneration?: string;
  /** When the last rewind this page knows of happened. */
  wentBackAt?: string;
  replayBuffer: IQueuedInboundEvent[];
  /**
   * Identity and projection digest of recently applied DELIVERY
   * numbers. This is the only numbered admission key.
   */
  appliedIdentityByDelivery: Map<number, string>;
  /**
   * Recently applied event identities, for ReplayChunk items that carry
   * neither a delivery number nor `event.sequence`. Arrival order in
   * the chunk is the ordering; this set is the exactly-once check.
   */
  appliedIdentities: Map<string, true>;
  /**
   * Set once a sequence collision was seen. The stream forked, so
   * nothing after it can be trusted and application stops.
   */
  blockedBySequenceCollision: boolean;
  lastSeq: number;
  /**
   * Highest delivery number this client has applied, or `-1` before the
   * first numbered live frame.
   */
  lastAppliedDelivery: number;
  readonly reconnector: IReconnector;
  // The client's half of the bidirectional heartbeat. Kept on the
  // state rather than closed over, because it has to be cleared from
  // both the close paths and a reconnect starts a fresh one.
  heartbeatTimer: ReturnType<typeof setInterval> | null;
  // The other half: the deadline by which the SERVER must have said
  // something. Re-armed by valid inbound traffic, never by our own
  // sends - a keepalive we wrote proves nothing about the peer.
  cancelLiveness: (() => void) | null;
  /**
   * Last per-viewer delivery sequence seen on this connection, or null
   * before the first numbered frame. Reset per socket: a reconnect is a
   * fresh stream, so the previous connection's number says nothing
   * about the next one's.
   */
  lastDeliverySequence: number | null;
  /**
   * The delivery sequence a resync may quote: the last one with NOTHING
   * MISSING BEFORE IT.
   *
   * Deliberately not the same number as `lastDeliverySequence`. That one
   * is the highest frame SEEN and is what gap detection compares
   * against; this one is what the client may honestly claim to hold. A
   * hole moves the first and pins the second, which is the entire
   * difference between a cursor that can describe a loss and one that
   * cannot.
   */
  deliveryResumeCursor: number | null;
  /**
   * The AUTHORITY sequence of the frame that revealed the newest hole
   * still pinning `deliveryResumeCursor`, or null when nothing is
   * pinned. Used when `ReplayEnd` has no delivery-space bound (old
   * servers).
   */
  deliveryHoleRevealSeq: number | null;
  /**
   * The DELIVERY sequence of the frame that revealed the newest hole
   * still pinning `deliveryResumeCursor`, or null when nothing is
   * pinned. `ReplayEnd.toDeliverySequence >= this` is the evidence
   * that the missing frame was inside the answer.
   */
  deliveryHoleRevealDelivery: number | null;
  /**
   * True while a gap recovery is in flight. Without it a burst of lost
   * frames would fire one resync each, and every resync is a full
   * replay - turning a small loss into a stampede.
   */
  recoveringFromGap: boolean;
  /** Heartbeats in a row at which this client did not hold what it should. */
  beatsLacking: number;
  /** Highest contiguous sequence this client has successfully receipted. */
  highestAcknowledgedDelivery: number;
  suppressNextSocketCloseEvent: boolean;
}

interface IQueuedInboundEvent {
  readonly event: unknown;
  readonly deliverySequence: number | undefined;
}

type ClientEmit = (name: IClientEventName, payload: unknown) => boolean;
type LastSeqUpdater = (event: unknown) => void;
type ServerMessageHandlerContext = {
  readonly message: IServerMessage;
  readonly state: IClientState;
  readonly emit: ClientEmit;
  readonly updateLastSeq: LastSeqUpdater;
  /** Re-send `SessionJoin` to pull the tail this client is missing. */
  readonly requestResync: () => void;
  /** Acknowledge the contiguous delivery cursor after projection succeeds. */
  readonly acknowledgeDelivery: () => void;
  /** Replay checks orders and retries lobby setup. Heartbeats also check lost replies. */
  readonly resendPending: (scope?: 'committed') => void;
  /** Send the server's own `Heartbeat` back to it. */
  readonly answerHeartbeat: (ts: string) => void;
};
type ServerMessageHandler = (context: ServerMessageHandlerContext) => void;

/**
 * Whether the server closed for a passing reason: it could not read or load
 * something, or this client was slow to join. Every other answer (the match
 * ended, no seat, unknown match) stays the same on the next try.
 */
function anotherTryMayHelp(
  close: Extract<IServerMessage, { kind: 'Close' }>,
): boolean {
  return (
    close.code === 'INTERNAL_ERROR' || close.reason === 'session-join-timeout'
  );
}

/** Hands the frame to `event` listeners as it arrived. */
const forwardFrame: ServerMessageHandler = ({ message, emit }) => {
  emit('event', message);
};

const SERVER_MESSAGE_HANDLERS: Record<
  IServerMessage['kind'],
  ServerMessageHandler
> = {
  ReplayStart: ({ message, state, emit }) => {
    const start = message as Extract<IServerMessage, { kind: 'ReplayStart' }>;
    // A rewind invalidates the mirror and unanswered orders, including
    // when its push was missed. Rebuilding delivery numbering on the
    // same known branch invalidates only the mirror.
    const sameGeneration =
      state.streamGeneration !== undefined &&
      state.streamGeneration === start.streamGeneration;
    // The first marked replay can also replace a projection received
    // from a legacy host. A brand-new client has nothing to discard.
    const changedGeneration =
      state.streamGeneration !== start.streamGeneration &&
      (state.streamGeneration !== undefined ||
        state.lastAppliedDelivery >= 0 ||
        state.appliedIdentities.size > 0 ||
        state.pendingIntents.size > 0);
    state.streamGeneration = start.streamGeneration;
    const { wentBackTo } = start;
    // Hidden information replaces a stream without a rewind, so only another
    // time says that the battle went back since this page last heard.
    const wentBack =
      wentBackTo !== undefined && wentBackTo.at !== state.wentBackAt;
    state.wentBackAt = wentBackTo?.at;
    if (wentBackTo) emit('wentBackTo', wentBackTo);
    if (start.replacesStream === true || changedGeneration) {
      forgetAppliedStream(state);
      let clearedPendingIntentCount = 0;
      if (!sameGeneration) {
        // Votes get side-specific answers. Even the generic warning would
        // tell the next side that somebody had given an order.
        for (const { envelope, endTiming } of state.pendingIntents.values()) {
          endTiming?.();
          if (envelope.kind !== 'Intent' || !isPrivateVote(envelope.intent))
            clearedPendingIntentCount++;
        }
        state.pendingIntents.clear();
        state.historyChanged = true;
      }
      emit('streamReplaced', {
        matchId: start.matchId,
        clearedPendingIntentCount,
        ...(wentBack ? { wentBackTo } : {}),
      } satisfies IStreamReplaced);
    }

    state.replayBuffer = [];
    state.ready = false;
  },
  ReplayChunk: ({ message, state }) => {
    const replay = message as Extract<IServerMessage, { kind: 'ReplayChunk' }>;
    // Through the SAME admission as live traffic, so duplicate
    // suppression and collision blocking apply to both inbound paths.
    // Replay is fog-filtered per viewer too, so it is sparse for the
    // same reason live traffic is and no contiguity is asserted here.
    const deliverySequences = replay.deliverySequences;
    for (let index = 0; index < replay.events.length; index += 1) {
      const evt = replay.events[index];
      const stamped = deliverySequences?.[index];
      const deliverySequence =
        typeof stamped === 'number' ? stamped : itemDeliverySequence(evt);
      const event = withoutItemDeliverySequence(evt);
      for (const admitted of admitLiveEvent(
        state,
        event,
        deliverySequence,
        'replay',
      )) {
        state.replayBuffer.push({ event: admitted, deliverySequence });
      }
    }
  },
  ReplayEnd: ({
    message,
    state,
    emit,
    updateLastSeq,
    requestResync,
    acknowledgeDelivery,
    resendPending,
  }) => {
    const end = message as Extract<IServerMessage, { kind: 'ReplayEnd' }>;
    const completesNumberedReplay =
      !state.ready && typeof end.toDeliverySequence === 'number';
    // Preserve identity and receipt evidence for this drain even when a long
    // replay evicts an overlapping delivery from the bounded live cache.
    const replayAppliedIdentityByDelivery = completesNumberedReplay
      ? new Map(state.appliedIdentityByDelivery)
      : undefined;
    // Whatever asked for this replay has been served - including a gap
    // recovery, so the next hole is allowed to ask again.
    const answeredGapRecovery = state.recoveringFromGap;
    const cursorBeforeReplay = state.deliveryResumeCursor;
    state.recoveringFromGap = false;
    if (completesNumberedReplay && state.lastDeliverySequence === null) {
      // The first replayed item may be a late reveal with a high stamp.
      // Only a contiguous receipt can establish this connection's cursor.
      state.lastDeliverySequence = cursorBeforeReplay ?? -1;
    }
    // Legacy bound-only recovery retains its envelope evidence. A numbered
    // replay must instead prove receipt from successful applications after
    // both queues drain; its upper bound alone cannot prove a hole filled.
    if (answeredGapRecovery && !completesNumberedReplay) {
      releaseDeliveryPin(state, end);
    }
    const replay = state.replayBuffer;
    state.replayBuffer = [];
    if (
      !applyQueuedEvents({
        state,
        emit,
        updateLastSeq,
        requestResync,
        acknowledgeDelivery,
        replayAppliedIdentityByDelivery,
        queued: replay,
      })
    ) {
      return;
    }
    state.ready = true;
    state.loadFailed = false;
    state.unreadableAnswers = 0;
    state.reconnector.stop();
    emit('ready', { lastSeq: state.lastSeq });
    const pending = state.pendingLiveEvents;
    state.pendingLiveEvents = [];
    if (
      !applyQueuedEvents({
        state,
        emit,
        updateLastSeq,
        requestResync,
        acknowledgeDelivery,
        replayAppliedIdentityByDelivery,
        queued: pending,
      })
    ) {
      return;
    }
    if (replayAppliedIdentityByDelivery !== undefined) {
      reconcileAppliedDeliveryReceipts(
        state,
        acknowledgeDelivery,
        replayAppliedIdentityByDelivery,
      );
      // Authority order can interleave delivery numbers. Request a tail
      // only for a real hole after both queues drain. An incomplete reply
      // to the same request must not start an endless cycle of joins.
      if (
        state.recoveringFromGap &&
        (!answeredGapRecovery ||
          state.deliveryResumeCursor !== cursorBeforeReplay)
      ) {
        reportDeliveryGap(emit, requestResync);
      }
    }
    // Only after catch-up can the host answer for the current history.
    resendPending();
  },
  Event: ({
    message,
    state,
    emit,
    updateLastSeq,
    requestResync,
    acknowledgeDelivery,
  }) => {
    const eventMessage = message as Extract<IServerMessage, { kind: 'Event' }>;
    const wasBlocked = state.blockedBySequenceCollision;
    for (const event of admitLiveEvent(
      state,
      eventMessage.event,
      eventMessage.deliverySequence,
    )) {
      // An event can also record an invalid attack. Only the private
      // decision tells an order's outcome.
      const { type, payload } = event as {
        type?: unknown;
        payload?: Partial<IAttackInvalidPayload> & { intentId?: unknown };
      };
      const id = payload?.intentId;
      settlePendingIntent(state, id);
      if (
        type === GameEventType.AttackInvalid &&
        typeof id === 'string' &&
        state.orders.orderFor(id)?.intent.kind === 'Attack' &&
        payload
      ) {
        state.orders.answer(
          id,
          {
            result: 'refused',
            code: 'INVALID_INTENT',
            reason: attackRefusal(payload),
          },
          (item) => emit('lastOrder', item),
        );
      }
      if (!state.ready) {
        state.pendingLiveEvents.push({
          event,
          deliverySequence: eventMessage.deliverySequence,
        });
        continue;
      }
      applyQueuedEvents({
        state,
        emit,
        updateLastSeq,
        requestResync,
        acknowledgeDelivery,
        queued: [{ event, deliverySequence: eventMessage.deliverySequence }],
      });
    }
    if (!wasBlocked && state.blockedBySequenceCollision) {
      emitSequenceCollision(emit);
    }
  },
  OrderStatus: ({ message, state, emit }) => {
    if (message.kind !== 'OrderStatus') return;
    const { intentId, result, reason } = message;
    finishOrderInquiry(
      state,
      intentId,
      result === 'refused'
        ? { result, reason, code: 'INVALID_INTENT' }
        : { result },
      (item) => emit('lastOrder', item),
    );
  },
  IntentAck: ({ message, state, emit }) => {
    if (message.kind !== 'IntentAck') return;
    settlePendingIntent(state, message.intentId);
    state.orders.answer(message.intentId, { result: 'accepted' }, (item) =>
      emit('lastOrder', item),
    );
  },
  Heartbeat: (context) => {
    const { message, state, resendPending, answerHeartbeat } = context;
    // Before the answer, which tells the server that receipts sent earlier
    // have all been read.
    checkHeldStream(context);
    answerHeartbeat(message.ts);
    if (
      state.ready &&
      !state.recoveringFromGap &&
      !state.blockedBySequenceCollision &&
      !state.closedByCaller
    ) {
      resendPending('committed');
    }
  },
  Error: ({ message, state, emit, requestResync }) => {
    const error = message as Extract<IServerMessage, { kind: 'Error' }>;
    if (isReplayFidelityReloadRequired(error)) {
      terminateForReplayReload(state, emit);
      return;
    }
    // A receipt awaiting publication is still pending. Keep the original
    // envelope through a temporary admission refusal. A late notice cannot
    // re-create a settled order, even after a rewind.
    const pending = error.intentId && state.pendingIntents.get(error.intentId);
    if (
      error.code === 'STORE_FAILURE' &&
      error.recoveryAction === RETRY_COMMITTED_ORDER
    ) {
      if (pending) pending.awaitingPublication = true;
      return;
    }
    if (
      pending &&
      pending.awaitingPublication &&
      (error.code === 'RATE_LIMITED' ||
        error.code === 'PROJECTION_REBUILDING' ||
        error.code === 'MATCH_PAUSED' ||
        (error.code === 'INTERNAL_ERROR' &&
          error.recoveryAction === RETRY_PENDING_ADMISSION))
    )
      return;
    // Other refusals are final, including a failure before commit.
    const original = error.intentId
      ? state.orders.orderFor(error.intentId)
      : undefined;
    settlePendingIntent(state, error.intentId);
    emit('error', {
      // Trust the order sent from this tab, even if the board has changed hands.
      ...(original &&
        isPrivateVote(original.intent) && { privateVote: original }),
      code: error.code,
      reason: error.reason,
      conflictHead: error.conflictHead,
      recoveryAction: error.recoveryAction,
    });
    if (error.intentId)
      state.orders.answer(
        error.intentId,
        { result: 'refused', code: error.code, reason: error.reason },
        (item) => emit('lastOrder', item),
      );
    // A late refusal can arrive after a replacement already cleared the
    // order. Refresh the projection in either case, once per replay.
    if (error.code === 'STALE_BRANCH' && error.intentId && state.ready) {
      state.ready = false;
      requestResync();
    }
  },
  Close: ({ message, state, emit }) => {
    const close = message as Extract<IServerMessage, { kind: 'Close' }>;
    if (anotherTryMayHelp(close)) {
      const unreadable = close.reason === MATCH_RECORD_UNREADABLE;
      state.loadFailed = unreadable || close.reason === MATCH_LOAD_FAILED;
      state.unreadableAnswers = unreadable ? state.unreadableAnswers + 1 : 0;
      state.socket?.close();
      return;
    }
    state.closedByCaller = true;
    state.reconnector.stop();
    state.suppressNextSocketCloseEvent = true;
    emit('close', { code: close.code, reason: close.reason });
    try {
      state.socket?.close();
    } catch {
      // ignore
    }
  },
  LobbyUpdated: ({ message, state, emit }) => {
    settlePendingIntent(
      state,
      (message as Extract<IServerMessage, { kind: 'LobbyUpdated' }>).intentId,
    );
    emit('event', message);
  },
  OwnPicks: forwardFrame,
  MatchPaused: forwardFrame,
  MatchResumed: forwardFrame,
  HostMigrated: forwardFrame,
  CampaignSnapshot: forwardFrame,
  CampaignEvent: forwardFrame,
  CampaignProposal: forwardFrame,
  CampaignDecision: forwardFrame,
  CampaignParticipation: forwardFrame,
  // Grant-channel frames: emit as events so a replica client
  // can apply via applyCampaignGrantDelivery. No room-code lastSeq.
  CampaignGrantDelivery: forwardFrame,
  CampaignGrantRebaseline: forwardFrame,
  CampaignGrantSnapshot: forwardFrame,
  // Bare notices: no sequence, so nothing to apply or acknowledge.
  CampaignRulesChanged: forwardFrame,
  CampaignForcesChanged: forwardFrame,
  GameMasterActed: forwardFrame,
};

interface IApplyQueuedEventsContext {
  readonly state: IClientState;
  readonly emit: ClientEmit;
  readonly updateLastSeq: LastSeqUpdater;
  readonly requestResync: () => void;
  readonly acknowledgeDelivery: () => void;
  readonly replayAppliedIdentityByDelivery?: Map<number, string>;
  readonly queued: readonly IQueuedInboundEvent[];
}

/**
 * Dispatch queued projected events and receipt only successful reducer
 * applications. A listener is the client projection boundary: if it
 * throws, the existing SessionJoin-tail recovery path is requested
 * without remembering or acknowledging the failed application.
 */
function applyQueuedEvents({
  state,
  emit,
  updateLastSeq,
  requestResync,
  acknowledgeDelivery,
  replayAppliedIdentityByDelivery,
  queued,
}: IApplyQueuedEventsContext): boolean {
  for (const current of queued) {
    if (state.blockedBySequenceCollision) return false;
    // Replay and live queues may overlap. Check again at application,
    // after earlier items have actually reached the projection.
    if (
      isAlreadyApplied(
        state,
        current.event,
        current.deliverySequence,
        replayAppliedIdentityByDelivery,
      )
    ) {
      if (state.blockedBySequenceCollision) {
        emitSequenceCollision(emit);
        return false;
      }
      continue;
    }
    const outbound = withLocalSequence(current.event, current.deliverySequence);
    if (!emit('event', outbound)) {
      emit('error', {
        code: 'PROTOCOL_VIOLATION',
        reason: 'delivery-apply-failed',
      });
      if (!state.recoveringFromGap || replayAppliedIdentityByDelivery) {
        state.recoveringFromGap = true;
        requestResync();
      }
      return false;
    }
    rememberApplied(
      state,
      current.event,
      current.deliverySequence,
      replayAppliedIdentityByDelivery,
    );
    updateLastSeq(current.event);
    completeDeliveryApplication({
      state,
      event: current.event,
      deliverySequence: current.deliverySequence,
      reconcilingReplay: replayAppliedIdentityByDelivery !== undefined,
      emit,
      requestResync,
      acknowledgeDelivery,
    });
  }
  return true;
}

/**
 * Compare what this client holds with what the server's heartbeat says it
 * should. Everything the connection was handed came before the heartbeat, so
 * a difference is a loss, unless a replay is under way. That one has until the
 * next heartbeat; then it was lost itself, or the request for it.
 *
 * A number below ours is a loss too: a battle that went back is numbered from
 * its start again. The server replaces the stream when it reads our cursor and
 * generation, and otherwise sends only what is missing.
 *
 * If nothing is missing the receipt goes out again, since the last one may be
 * what was lost. The server also catches up a connection it holds back then.
 */
function checkHeldStream({
  message,
  state,
  requestResync,
  acknowledgeDelivery,
}: ServerMessageHandlerContext): void {
  if (message.kind !== 'Heartbeat') return;
  const { deliverySequence: handed, streamGeneration } = message;
  // A server from before heartbeats said this.
  if (handed === undefined && streamGeneration === undefined) return;
  const sameStream = streamGeneration === state.streamGeneration;
  // Two events under one number: within one stream asking cannot settle that.
  // Of another stream, the second one is what follows the lost replay.
  if (state.blockedBySequenceCollision && sameStream) return;
  const held = state.deliveryResumeCursor ?? -1;
  if (state.ready && sameStream && (handed ?? held) === held) {
    state.beatsLacking = 0;
    if (held >= 0) acknowledgeDelivery();
    return;
  }
  state.beatsLacking += 1;
  const underWay = !state.ready || state.recoveringFromGap;
  if (underWay && state.beatsLacking < 2) return;
  state.beatsLacking = 0;
  state.recoveringFromGap = true;
  requestResync();
}

function emitSequenceCollision(emit: ClientEmit): void {
  emit('error', {
    code: 'PROTOCOL_VIOLATION',
    reason: 'sequence-collision',
  });
}

function reportDeliveryGap(emit: ClientEmit, requestResync?: () => void): void {
  emit('error', { code: 'PROTOCOL_VIOLATION', reason: 'delivery-gap' });
  requestResync?.();
}

function completeDeliveryApplication({
  state,
  event,
  deliverySequence,
  reconcilingReplay,
  emit,
  requestResync,
  acknowledgeDelivery,
}: {
  readonly state: IClientState;
  readonly event: unknown;
  readonly deliverySequence: number | undefined;
  readonly reconcilingReplay: boolean;
  readonly emit: ClientEmit;
  readonly requestResync: () => void;
  readonly acknowledgeDelivery: () => void;
}): void {
  if (noteDeliveryGap(state, deliverySequence, sequenceOf(event))) {
    const requested = state.recoveringFromGap;
    state.recoveringFromGap = true;
    if (!reconcilingReplay)
      reportDeliveryGap(emit, requested ? undefined : requestResync);
  }
  acknowledgeAppliedDelivery(state, acknowledgeDelivery);
}

/**
 * Replay follows authority order, which can differ from delivery numbering.
 * Walk receipts only: a backfill can connect to later deliveries that already
 * applied. Never reorder or re-emit events, and stop at any unapplied number.
 */
function reconcileAppliedDeliveryReceipts(
  state: IClientState,
  acknowledgeDelivery: () => void,
  replayAppliedIdentityByDelivery: ReadonlyMap<number, string>,
): void {
  // Both queues succeeded. The per-drain index records only successful
  // applications and outlives eviction from the bounded collision cache.
  let cursor = state.deliveryResumeCursor ?? -1;
  while (
    replayAppliedIdentityByDelivery.has(cursor + 1) ||
    state.appliedIdentityByDelivery.has(cursor + 1)
  )
    cursor += 1;
  state.deliveryResumeCursor = cursor >= 0 ? cursor : null;
  if (cursor >= 0) {
    // Already-applied replay items may not have advanced this socket's head.
    // The next live frame must follow the reconciled receipt, not a backfill.
    state.lastDeliverySequence = Math.max(
      state.lastDeliverySequence ?? -1,
      cursor,
    );
  }
  state.recoveringFromGap = cursor < state.lastAppliedDelivery;
  if (!state.recoveringFromGap) {
    state.deliveryHoleRevealSeq = null;
    state.deliveryHoleRevealDelivery = null;
  }
  acknowledgeAppliedDelivery(state, acknowledgeDelivery);
}

function acknowledgeAppliedDelivery(
  state: IClientState,
  acknowledgeDelivery: () => void,
): void {
  const cursor = state.deliveryResumeCursor;
  if (cursor === null || cursor <= state.highestAcknowledgedDelivery) return;
  state.highestAcknowledgedDelivery = cursor;
  acknowledgeDelivery();
}

interface IClientRuntime {
  readonly url: string;
  readonly matchId: string;
  readonly auth: IClientAuth;
  readonly wireToken: string;
  readonly options: IConnectOptions;
  readonly factory: WebSocketFactory;
  readonly listeners: Map<IClientEventName, Set<IClientEventHandler>>;
  readonly state: IClientState;
}

// Connect

/**
 * Auth blob accepted by `connect`. A structured `IPlayerToken` (signed
 * Ed25519 bearer) is preferred; a raw `string` is still accepted for
 * backward compatibility with older fixtures and unit tests that don't
 * want to mint a real signature.
 */
export type IClientAuth =
  | { playerId: string; token: IPlayerToken }
  | { playerId: string; token: string };

/**
 * Connect to a multiplayer server and return a client handle.
 *
 * @param url      Full WebSocket URL (`ws://host/api/multiplayer/socket`)
 * @param matchId  Match identifier; appended as `?matchId=` query param
 * @param auth     Auth blob with `playerId` + token. Token is a signed
 *                 `IPlayerToken` in production; a raw string is still
 *                 accepted for legacy/test paths.
 * @param options  Reconnect / factory overrides for tests.
 */
export function connect(
  url: string,
  matchId: string,
  auth: IClientAuth,
  options: IConnectOptions = {},
): IMultiplayerClient {
  // Pre-encode the token to its wire form ONCE so every URL/SessionJoin
  // sees the same bytes. Structured tokens become base64-of-JSON; raw
  // strings pass through (legacy/test path).
  const wireToken: string = encodeMatchSocketToken(auth.token);
  const listeners = new Map<IClientEventName, Set<IClientEventHandler>>();

  const state: IClientState = {
    socket: null,
    closedByCaller: false,
    ready: false,
    loadFailed: false,
    unreadableAnswers: 0,
    pendingLiveEvents: [],
    pendingIntents: new Map(),
    orders: new OrderHistory(options.lastOrder),
    historyChanged: false,
    replayBuffer: [],
    appliedIdentityByDelivery: new Map(),
    appliedIdentities: new Map(),
    blockedBySequenceCollision: false,
    lastSeq: -1,
    lastAppliedDelivery: -1,
    reconnector: createReconnector(() => replaceSocket(runtime)),
    heartbeatTimer: null,
    cancelLiveness: null,
    lastDeliverySequence: null,
    deliveryResumeCursor: null,
    deliveryHoleRevealSeq: null,
    deliveryHoleRevealDelivery: null,
    recoveringFromGap: false,
    beatsLacking: 0,
    highestAcknowledgedDelivery: -1,
    suppressNextSocketCloseEvent: false,
  };

  const factory = options.socketFactory ?? defaultWebSocketFactory();
  const runtime: IClientRuntime = {
    url,
    matchId,
    auth,
    wireToken,
    options,
    factory,
    listeners,
    state,
  };

  // Kick the connection now so the caller can attach listeners
  // synchronously after `connect()` returns.
  openSocket(runtime);

  return {
    send: (intent) => sendClientIntent(runtime, intent),
    dismissOrder: (id) => state.orders.dismiss(id),
    on: (event, handler) => addClientListener(runtime, event, handler),
    close: () => closeClient(runtime),
    reconnectNow: () => state.reconnector.now(),
    lastSeq: () => state.lastSeq,
    isReady: () => state.ready,
    lifecycle: () => lifecycleState(state),
  };
}

function emitClientEvent(
  runtime: IClientRuntime,
  name: IClientEventName,
  payload: unknown,
): boolean {
  const handlers = runtime.listeners.get(name);
  if (!handlers) return true;
  let succeeded = true;
  for (const handler of Array.from(handlers)) {
    try {
      handler(payload);
    } catch {
      // Event handlers are projected reducers. Keep the socket pump
      // alive, but let delivery acknowledgement wait for recovery.
      succeeded = false;
    }
  }
  return succeeded;
}

function encodeMatchSocketToken(token: IPlayerToken | string): string {
  return typeof token === 'string' ? token : encodeTokenForWire(token);
}

function buildSocketUrl(runtime: IClientRuntime): string {
  const sep = runtime.url.includes('?') ? '&' : '?';
  // No `token` here. The credential rides in the subprotocol header
  // (`credentialProtocols`) so it stays out of access and proxy logs.
  // matchId and playerId are routing hints, not secrets, and the server
  // trusts neither - it derives the principal from the token alone.
  const params = new URLSearchParams({
    matchId: runtime.matchId,
    playerId: runtime.auth.playerId,
  });
  return `${runtime.url}${sep}${params.toString()}`;
}

/** Open a new socket, giving up one that is still connecting. */
function replaceSocket(runtime: IClientRuntime): void {
  const previous = runtime.state.socket;
  // Open and catching up: that try has worked.
  if (previous?.readyState === 1) return;
  openSocket(runtime);
  previous?.close();
}

function openSocket(runtime: IClientRuntime): void {
  const socket = runtime.factory(
    buildSocketUrl(runtime),
    credentialProtocols(runtime.wireToken),
  );
  runtime.state.socket = socket;
  // From its creation on, so a socket that never opens is given up too.
  armLiveness(runtime, socket, startOpenDeadline);

  socket.onopen = () => {
    if (runtime.state.socket !== socket) return;
    // Gap DETECTION restarts here; the quotable CURSOR deliberately
    // does not.
    //
    // `lastDeliverySequence` resets because the frames the server wrote
    // to the dying socket consumed their numbers, so the first frame of
    // the new connection would otherwise read as a hole - one the
    // `SessionJoin` below has already asked about.
    //
    // `deliveryResumeCursor` survives, and that is the whole point of
    // it. The server does not renumber a viewer's stream because they
    // reconnect, so the record this cursor indexes into is still there
    // to resume against; given another stream, they get it whole.
    // Clearing it would make every reconnect quote no delivery cursor
    // at all and the server would fall back to `lastSeq` - the
    // authority high-water this change exists to stop resuming from -
    // which turns a hole that was open when the socket died into one
    // nobody can ever ask about again.
    runtime.state.lastDeliverySequence = null;
    runtime.state.beatsLacking = 0;
    sendSessionJoin(runtime, socket);
    startHeartbeat(runtime, socket);
    armLiveness(runtime, socket);
    emitLifecycle(runtime);
  };
  socket.onmessage = (ev: { data: unknown }) => {
    if (runtime.state.socket !== socket) return;
    handleSocketMessage(runtime, ev);
  };
  socket.onclose = (ev) => {
    if (runtime.state.socket !== socket) return;
    handleSocketClose(runtime, (ev as { code?: number }).code);
  };
}

function terminateForReplayReload(
  state: IClientState,
  emit: ServerMessageHandlerContext['emit'],
  failure = new ReplayFidelityVersionError('reload-required'),
): void {
  state.closedByCaller = true;
  state.suppressNextSocketCloseEvent = true;
  state.ready = false;
  state.replayBuffer = [];
  state.pendingLiveEvents = [];
  state.reconnector.stop();
  stopHeartbeat(state);
  stopLiveness(state);
  emit('error', {
    code:
      failure.code === 'reload-required'
        ? 'PROTOCOL_VIOLATION'
        : 'INVALID_HISTORY',
    reason: failure.message,
  });
  try {
    state.socket?.close();
  } catch {
    /* Already closed. */
  }
}

function sendSessionJoin(
  runtime: IClientRuntime,
  socket: IClientWebSocket,
): void {
  const join = {
    kind: 'SessionJoin' as const,
    matchId: runtime.matchId,
    ts: nowIso(),
    playerId: runtime.auth.playerId,
    token: runtime.wireToken,
    streamGeneration: runtime.state.streamGeneration,
    replayFidelityReaderMaxVersion: REPLAY_FIDELITY_READER_MAX_VERSION,
    rulesFingerprint: rulesFingerprint(),
    // Slice B resumes only from the viewer's own delivery numbering.
    // Older clients that omit this field still use the server's legacy
    // lastSeq fallback; this client no longer sends authority hints.
    // The LAST CONTIGUOUS one, never the highest seen. Quoting the
    // highest is how a resume silently skips the frame it lost.
    ...(runtime.state.deliveryResumeCursor !== null
      ? { deliveryCursor: runtime.state.deliveryResumeCursor }
      : {}),
  };
  const parsed = ClientMessageSchema.safeParse(join);
  if (!parsed.success) {
    emitClientEvent(
      runtime,
      'error',
      new Error('SessionJoin failed local validation'),
    );
    return;
  }
  try {
    socket.send(JSON.stringify(parsed.data));
  } catch (e) {
    emitClientEvent(runtime, 'error', e);
  }
}

function sendDeliveryAck(runtime: IClientRuntime): void {
  const deliverySequence = runtime.state.highestAcknowledgedDelivery;
  if (deliverySequence < 0 || runtime.state.socket === null) return;
  const ack = {
    kind: 'DeliveryAck' as const,
    matchId: runtime.matchId,
    ts: nowIso(),
    deliverySequence,
    streamGeneration: runtime.state.streamGeneration,
  };
  const parsed = ClientMessageSchema.safeParse(ack);
  if (!parsed.success) return;
  try {
    runtime.state.socket.send(JSON.stringify(parsed.data));
  } catch (error) {
    emitClientEvent(runtime, 'error', error);
  }
}

function handleSocketMessage(
  runtime: IClientRuntime,
  ev: { data: unknown },
): void {
  if (runtime.state.closedByCaller) return;
  const raw = typeof ev.data === 'string' ? ev.data : String(ev.data);
  let parsed;
  try {
    parsed = ServerMessageSchema.safeParse(JSON.parse(raw));
  } catch {
    return;
  }
  if (!parsed.success) return;
  if (parsed.data.matchId !== runtime.matchId) return;
  // Re-armed HERE rather than on raw receipt, because the spec asks
  // liveness to reset only on valid protocol traffic: a peer emitting
  // garbage is not a peer that is still speaking the protocol.
  const socket = runtime.state.socket;
  if (socket !== null) armLiveness(runtime, socket);
  handleServerMessage(runtime, parsed.data);
}

function handleSocketClose(runtime: IClientRuntime, code?: number): void {
  runtime.state.socket = null;
  runtime.state.ready = false;

  // The replacement socket replays from the last applied cursor. Neither
  // an unfinished replay nor live traffic queued behind it has applied.
  runtime.state.replayBuffer = [];
  runtime.state.pendingLiveEvents = [];
  stopHeartbeat(runtime.state);
  stopLiveness(runtime.state);
  if (runtime.state.suppressNextSocketCloseEvent) {
    runtime.state.suppressNextSocketCloseEvent = false;
  } else {
    emitClientEvent(runtime, 'close', null);
  }
  if (!runtime.state.closedByCaller && (runtime.options.reconnect ?? true)) {
    const expired = credentialExpired(runtime.wireToken);
    if (expired || code === WS_SIGN_IN_REFUSED) {
      // The server would refuse it on every try.
      runtime.state.closedByCaller = true;
      runtime.state.reconnector.stop();
      emitClientEvent(runtime, 'close', {
        code: expired ? SIGN_IN_EXPIRED : SIGN_IN_REFUSED,
        reason: expired
          ? 'Your sign-in has expired.'
          : 'The server did not accept your sign-in.',
      });
    } else {
      const delayMs = runtime.state.reconnector.lost();
      emitClientEvent(runtime, 'reconnect', {
        attempt: runtime.state.reconnector.attempt(),
        delayMs,
        offersButton: runtime.state.reconnector.offersButton(),
      });
    }
  }
  if (runtime.state.closedByCaller || runtime.options.reconnect === false)
    endOrderWaits(runtime.state);
  emitLifecycle(runtime);
}

function handleServerMessage(
  runtime: IClientRuntime,
  message: IServerMessage,
): void {
  // Validate every creation on ingress, including live events queued behind a
  // replay. The later React mirror cannot prevent receipts or a ready signal.
  const incoming =
    message.kind === 'Event'
      ? [message.event]
      : message.kind === 'ReplayChunk'
        ? message.events
        : [];
  try {
    for (const event of incoming) {
      if (
        typeof event === 'object' &&
        event !== null &&
        Reflect.get(event, 'type') === GameEventType.GameCreated
      )
        readClientBattleOpening(Reflect.get(event, 'payload'));
    }
  } catch (error) {
    if (!(error instanceof ReplayFidelityVersionError)) throw error;
    terminateForReplayReload(
      runtime.state,
      (name, payload) => emitClientEvent(runtime, name, payload),
      error,
    );
    emitLifecycle(runtime);
    return;
  }
  let endUpdate: (() => void) | undefined;
  const context: ServerMessageHandlerContext = {
    message,
    state: runtime.state,
    emit: (name, payload) => {
      // Only an admitted update starts the receiving screen's clock.
      // Heartbeats and duplicate deliveries never reach this point.
      endUpdate ??= beginTiming('update');
      return emitClientEvent(runtime, name, payload);
    },
    updateLastSeq: (event) => updateLastSeq(runtime.state, event),
    resendPending: (scope) => resendPendingIntents(runtime, scope),
    requestResync: () => {
      const socket = runtime.state.socket;
      if (socket === null) return;
      // The same frame a fresh connection sends. Its delivery cursor
      // names the first viewer frame this client still needs.
      sendSessionJoin(runtime, socket);
    },
    acknowledgeDelivery: () => sendDeliveryAck(runtime),
    answerHeartbeat: (ts) => {
      const { socket } = runtime.state;
      if (socket !== null) sendHeartbeat(runtime, socket, ts);
    },
  };
  try {
    SERVER_MESSAGE_HANDLERS[message.kind]?.(context);
    emitLifecycle(runtime);
  } finally {
    endUpdate?.();
  }
}

/**
 * Decide what a newly-arrived event lets the client apply. Both inbound
 * paths use it - live `Event` frames and `ReplayChunk` frames - so
 * duplicate suppression and collision blocking apply to each.
 *
 * Slice B delivery-first admission:
 *
 *   - frames with `deliverySequence` admit solely on the delivery number;
 *   - frames without a delivery number use event identity only;
 *   - neither number: arrival order plus event identity, so a
 *     sequence-stripped recovery tail still applies exactly-once.
 *
 * No authority sequence participates in admission: player projections
 * intentionally do not expose one. The number that CAN be checked for
 * holes is the per-viewer `deliverySequence`, which `noteDeliveryGap`
 * tracks separately.
 */
/**
 * Stamp the viewer's delivery number onto a sequence-less wire event
 * before it leaves the client. Inside THIS client's mirror, `sequence`
 * means "position in the local log" - the same meaning hydration gives
 * its own locally-appended events - and the delivery number is exactly
 * that position. This is not an authority number and must never be
 * treated as one; it exists so downstream consumers (`isGameEvent`,
 * the mirror builder, hydration's sort) keep working when player
 * frames stop carrying the authority sequence. An event that already
 * has a sequence (an authority stream, or an old server) is passed
 * through untouched.
 */
export function withLocalSequence(
  event: unknown,
  deliverySequence?: number,
): unknown {
  if (typeof deliverySequence !== 'number') return event;
  if (typeof event !== 'object' || event === null) return event;
  if (typeof (event as { sequence?: unknown }).sequence === 'number') {
    return event;
  }
  return { ...event, sequence: deliverySequence };
}

function admitLiveEvent(
  state: IClientState,
  event: unknown,
  deliverySequence?: number,
  source: 'live' | 'replay' = 'live',
): readonly unknown[] {
  if (state.blockedBySequenceCollision) return [];
  if (isAlreadyApplied(state, event, deliverySequence)) return [];
  if (typeof deliverySequence === 'number') {
    return admitByDelivery(state, event, deliverySequence);
  }
  return admitByIdentity(state, event, source);
}

/** Check applied identities without rejecting an admitted gap-recovery item. */
function isAlreadyApplied(
  state: IClientState,
  event: unknown,
  deliverySequence?: number,
  replayAppliedIdentityByDelivery?: ReadonlyMap<number, string>,
): boolean {
  const identity = identityOf(event);
  if (typeof deliverySequence === 'number') {
    const known =
      replayAppliedIdentityByDelivery?.get(deliverySequence) ??
      state.appliedIdentityByDelivery.get(deliverySequence);
    if (known === undefined) return false;
    if (known !== identity) state.blockedBySequenceCollision = true;
    return true;
  }
  return identity.length > 0 && state.appliedIdentities.has(identity);
}

function admitByDelivery(
  state: IClientState,
  event: unknown,
  deliverySequence: number,
): readonly unknown[] {
  if (deliverySequence <= state.lastAppliedDelivery) {
    if (!state.recoveringFromGap) return [];
    if (
      state.lastAppliedDelivery - deliverySequence >=
      APPLIED_IDENTITY_WINDOW
    ) {
      return [];
    }
  }
  return [event];
}

function admitByIdentity(
  state: IClientState,
  event: unknown,
  source: 'live' | 'replay' = 'live',
): readonly unknown[] {
  // Sequence-free ReplayChunk. ReplayStart/End bounds number the
  // span, not individual items, so arrival order in the chunk is the
  // ordering and identity is the exactly-once key.
  const identity = identityOf(event);
  // Conservative arm for an UNSTAMPED, id-less replay item arriving
  // after this client already holds numbered frames: under fog the
  // viewer's authority stream is legitimately sparse, so such an item
  // may be a frame that was WITHHELD, not lost - and outside a gap
  // recovery nothing asked for it. Initial hydration (nothing numbered
  // applied yet) and recovery drains still admit; a modern server
  // stamps its replays and never enters this arm.
  if (source === 'replay' && identity.length === 0) {
    const sequence = sequenceOf(event);
    if (
      sequence !== null &&
      !state.recoveringFromGap &&
      state.lastAppliedDelivery >= 0
    ) {
      return [];
    }
    // During recovery the opening is bounded by the identity window:
    // past it, "not remembered" means EVICTED rather than never
    // applied, and re-admitting would apply an old event twice. The
    // legacy display high-water is the only ordering an unstamped
    // item offers; only un-migrated replays ever reach this line.
    if (
      sequence !== null &&
      state.recoveringFromGap &&
      state.lastSeq - sequence >= APPLIED_IDENTITY_WINDOW
    ) {
      return [];
    }
  }
  return [event];
}

/**
 * How many applied numbers the client remembers, for collision detection and
 * for what gap recovery admits. Short: a fork shows up at once or not at all.
 * Per client: it survives a reconnect, and a replaced stream clears it.
 */
const APPLIED_IDENTITY_WINDOW = 256;

/**
 * Return the delivery admission state to the values `connect()` starts
 * a client with, because a replace-stream replay supersedes every frame
 * applied so far. Live frames queued before the marker belong to the
 * superseded stream and are dropped with it. The socket, its timers and
 * an in-flight gap recovery (the replay's own ReplayEnd answers it) are
 * kept. ReplayStart decides whether the pending orders still belong to
 * this generation.
 */
function forgetAppliedStream(state: IClientState): void {
  state.pendingLiveEvents = [];
  state.appliedIdentityByDelivery.clear();
  state.appliedIdentities.clear();
  state.blockedBySequenceCollision = false;
  state.lastSeq = -1;
  state.lastAppliedDelivery = -1;
  state.lastDeliverySequence = null;
  state.deliveryResumeCursor = null;
  state.deliveryHoleRevealSeq = null;
  state.deliveryHoleRevealDelivery = null;
  state.highestAcknowledgedDelivery = -1;
}

/** Remember an applied event so a later repeat can be checked. */
function rememberApplied(
  state: IClientState,
  event: unknown,
  deliverySequence?: number,
  replayAppliedIdentityByDelivery?: Map<number, string>,
): void {
  const identity = identityOf(event);
  if (typeof deliverySequence === 'number') {
    state.appliedIdentityByDelivery.set(deliverySequence, identity);
    replayAppliedIdentityByDelivery?.set(deliverySequence, identity);
    if (deliverySequence > state.lastAppliedDelivery) {
      state.lastAppliedDelivery = deliverySequence;
    }
    evictOldest(state.appliedIdentityByDelivery);
  }
  if (identity.length > 0) {
    state.appliedIdentities.set(identity, true);
    evictOldest(state.appliedIdentities);
  }
}

function evictOldest<K>(map: Map<K, unknown>): void {
  while (map.size > APPLIED_IDENTITY_WINDOW) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

/**
 * An event's `id`, else ''. No id means NO identity: a type-based key would
 * silently collapse two different events of one type.
 */
function identityOf(event: unknown): string {
  if (typeof event !== 'object' || event === null) return '';
  const record = event as { id?: unknown };
  if (typeof record.id === 'string' && record.id.length > 0) return record.id;
  return '';
}

/** An event's sequence, or null when it carries none. */
function sequenceOf(event: unknown): number | null {
  if (
    typeof event === 'object' &&
    event !== null &&
    typeof (event as { sequence?: unknown }).sequence === 'number'
  ) {
    return (event as { sequence: number }).sequence;
  }
  return null;
}

function itemDeliverySequence(event: unknown): number | undefined {
  if (typeof event !== 'object' || event === null) return undefined;
  const value = (event as { deliverySequence?: unknown }).deliverySequence;
  return typeof value === 'number' ? value : undefined;
}

function withoutItemDeliverySequence(event: unknown): unknown {
  if (typeof event !== 'object' || event === null) return event;
  if (!('deliverySequence' in event)) return event;
  const copy = { ...(event as Record<string, unknown>) };
  delete copy.deliverySequence;
  return copy;
}

/**
 * Track this connection's delivery sequence and report a hole exactly
 * once per occurrence.
 *
 * Returns true when the frame skipped ahead of the expected next value.
 * Frames without a delivery sequence are pre-rollout frames and are NOT
 * a gap - they simply carry no information about ordering.
 */
function noteDeliveryGap(
  state: IClientState,
  deliverySequence: number | undefined,
  authoritySequence: number | null,
): boolean {
  if (typeof deliverySequence !== 'number') return false;
  const previous = state.lastDeliverySequence;
  if (previous !== null && deliverySequence <= previous) {
    // BACKFILL - a recovered frame below the stream head. The head does
    // not move backwards and an old number is not a new hole; treating
    // it as one both corrupted the head (so the next live frame looked
    // discontiguous) and re-pinned a cursor the release had just moved.
    // If it fills exactly the delivery the cursor waits on, the cursor
    // steps across it; anything else about it is already recorded.
    if ((state.deliveryResumeCursor ?? -1) === deliverySequence - 1) {
      state.deliveryResumeCursor = deliverySequence;
    }
    return false;
  }
  state.lastDeliverySequence = deliverySequence;
  if (previous === null) {
    // First numbered frame of THIS connection - and it arrives behind
    // this connection's own `SessionJoin` replay, on the same socket,
    // so it is ordered after it. That join quoted whatever cursor was
    // pinned, so the server has already resumed this viewer from the
    // hole and everything before this frame has been served. The cursor
    // is honest here, which is what stops a reconnect from dragging an
    // old pin forward for the rest of the match.
    state.deliveryResumeCursor = deliverySequence;
    state.deliveryHoleRevealSeq = null;
    state.deliveryHoleRevealDelivery = null;
    return false;
  }
  if (deliverySequence === previous + 1) {
    // A contiguous step - but the cursor follows it ONLY when it was
    // already sitting on `previous`.
    //
    // That condition is the whole difference between "nothing missing
    // before it" and "nothing missing since the last thing that went
    // missing". A cursor pinned behind an unfilled hole must not leap
    // forward just because the stream downstream of the loss runs
    // contiguously again: those in-between frames were never received,
    // and quoting past them tells the server to resume after events
    // this client does not hold. Un-pinning is evidence-based instead
    // and happens when the requested replay has successfully drained.
    if ((state.deliveryResumeCursor ?? -1) === previous) {
      state.deliveryResumeCursor = deliverySequence;
    }
    return false;
  }
  // A HOLE, so the resume cursor STAYS BEHIND IT - and that is the
  // whole fix. The server resolves `deliveryCursor` through this
  // viewer's delivery record and replays from the first frame it
  // LACKS, so a cursor that had advanced to the frame AFTER the loss
  // asked for the tail past the hole: the missing frame was excluded
  // from the very replay fetched to recover it. Leaving the cursor at
  // the last frame with nothing missing before it is what makes the
  // hole askable.
  //
  // The revealing frame's AUTHORITY sequence is remembered because a
  // later `ReplayEnd` is checked against it: the hole sits strictly
  // earlier in the stream than the frame that exposed it, so a replay
  // reaching that sequence covered the hole too. Frames carrying no
  // authority sequence fall back to the high-water, the most recent
  // thing known to be held.
  state.deliveryHoleRevealSeq = Math.max(
    state.deliveryHoleRevealSeq ?? Number.NEGATIVE_INFINITY,
    authoritySequence ?? state.lastSeq,
  );
  state.deliveryHoleRevealDelivery = Math.max(
    state.deliveryHoleRevealDelivery ?? Number.NEGATIVE_INFINITY,
    deliverySequence,
  );
  return true;
}

function emitLifecycle(runtime: IClientRuntime): void {
  emitClientEvent(runtime, 'lifecycle', lifecycleState(runtime.state));
}

function lifecycleState(state: IClientState): IClientLifecycleSnapshot {
  const pendingVoteSides: string[] = [];
  for (const { envelope } of state.pendingIntents.values()) {
    if (envelope.kind === 'Intent' && isPrivateVote(envelope.intent))
      pendingVoteSides.push(envelope.intent.side);
  }
  return {
    ...(pendingVoteSides.length > 0 && { pendingVoteSides }),
    blockedBySequenceCollision: state.blockedBySequenceCollision,
    pendingIntentCount: state.pendingIntents.size,
    ready: state.ready,
    reconnectScheduled:
      state.reconnector.attempt() > 0 && state.socket?.readyState !== 1,
    recoveringFromGap: state.recoveringFromGap,
    loadFailed:
      state.loadFailed &&
      (state.unreadableAnswers >= UNREADABLE_ANSWERS_BEFORE_DAMAGED
        ? 'damaged'
        : 'retrying'),
  };
}

/**
 * Un-pin the delivery cursor for legacy bound-only recovery. Numbered
 * replay windows reconcile successful applications instead.
 *
 * Prefers `ReplayEnd.toDeliverySequence` against the revealing frame's
 * delivery number. An old server that does not send that field falls
 * back to `toSeq` against the revealing authority sequence (or lastSeq
 * when the revealing frame carried none).
 */
function releaseDeliveryPin(state: IClientState, end: IReplayEnd): void {
  if (state.lastDeliverySequence === null) return;
  if (typeof end.toDeliverySequence === 'number') {
    const revealedDelivery = state.deliveryHoleRevealDelivery;
    if (revealedDelivery === null) return;
    if (end.toDeliverySequence < revealedDelivery) return;
  } else if (typeof end.toSeq === 'number') {
    const revealed = state.deliveryHoleRevealSeq;
    if (revealed === null) return;
    if (end.toSeq < revealed) return;
  } else {
    return;
  }
  state.deliveryResumeCursor = state.lastDeliverySequence;
  state.deliveryHoleRevealSeq = null;
  state.deliveryHoleRevealDelivery = null;
}

function updateLastSeq(state: IClientState, event: unknown): void {
  // The high-water of authority events only. Delivery numbers are another
  // space (`lastAppliedDelivery`) and never go into `lastSeq`.
  const seq = sequenceOf(event);
  if (seq !== null && seq > state.lastSeq) state.lastSeq = seq;
}

/**
 * Start the client's half of the heartbeat.
 *
 * The server reaps a socket after `HEARTBEAT_TIMEOUT_MS` without
 * INBOUND traffic, and a player who is watching rather than acting -
 * a spectator, or anyone waiting out an opponent's turn - sends
 * nothing at all. Without this, a healthy connection was closed for
 * being quiet, and the client reconnected into the same silence.
 *
 * Sent at the server's own interval, so a single dropped frame still
 * leaves two more inside the timeout.
 */
function startHeartbeat(
  runtime: IClientRuntime,
  socket: IClientWebSocket,
): void {
  stopHeartbeat(runtime.state);
  stopLiveness(runtime.state);
  runtime.state.heartbeatTimer = setInterval(
    () => sendHeartbeat(runtime, socket, nowIso()),
    HEARTBEAT_INTERVAL_MS,
  );
}

/**
 * The timer sends one with its own time, and each one of the server goes
 * back with the server's. That answer leaves after the receipts for all that
 * came before it, so the server can tell a busy page from lost receipts.
 */
function sendHeartbeat(
  runtime: IClientRuntime,
  socket: IClientWebSocket,
  ts: string,
): void {
  // Only while this socket is still the live one AND open. A
  // reconnect swaps the socket out; writing to the old one would
  // throw on every tick forever.
  if (runtime.state.socket !== socket || socket.readyState !== 1) return;
  try {
    socket.send(
      JSON.stringify({
        kind: 'Heartbeat' as const,
        matchId: runtime.matchId,
        ts,
      }),
    );
  } catch {
    // A failed keepalive is not worth surfacing: the socket is
    // already dying and `onclose` reports that properly.
  }
}

/**
 * Arm the deadline by which the server must have said something.
 *
 * `startHeartbeat` keeps the SERVER from reaping us for being quiet. Without
 * this deadline a server that stops talking looks like an idle one.
 *
 * The drop is handled here and now: closing a socket whose peer is gone can
 * take a minute to fire `onclose`, and that late event is then ignored,
 * because the socket is no longer the one in use.
 *
 * An open socket is held to the SERVER's own timeout rather than a number of
 * our own, so the two halves cannot drift apart and start disagreeing about
 * when a connection is dead.
 */
function armLiveness(
  runtime: IClientRuntime,
  socket: IClientWebSocket,
  startDeadline: typeof startOpenDeadline = startSilenceDeadline,
): void {
  stopLiveness(runtime.state);
  runtime.state.cancelLiveness = startDeadline(() => {
    // A reconnect swaps the socket out; closing the old one would drop
    // a connection that is already healthy.
    if (runtime.state.socket !== socket) return;
    try {
      socket.close();
    } catch {
      // Already dying.
    }
    if (runtime.state.socket === socket) handleSocketClose(runtime);
  });
}

/** Idempotent, and called from every path that ends a connection. */
function stopLiveness(state: IClientState): void {
  state.cancelLiveness?.();
  state.cancelLiveness = null;
}

/** Idempotent, and called from every path that ends a connection. */
function stopHeartbeat(state: IClientState): void {
  if (state.heartbeatTimer === null) return;
  clearInterval(state.heartbeatTimer);
  state.heartbeatTimer = null;
}

function sendClientIntent(
  runtime: IClientRuntime,
  intent: IIntentPayload,
): void {
  if (!runtime.state.socket) return;
  const envelope = {
    kind: 'Intent' as const,
    matchId: runtime.matchId,
    ts: nowIso(),
    playerId: runtime.auth.playerId,
    intent,
    // The server dedupes on this id and skips the check when it is absent.
    // Minted per send: two identical commands are two commands, and one id
    // would have the second refused as a replay. Inquiries use this id again.
    intentId: generateUUID(),
    ...(runtime.state.streamGeneration === undefined
      ? {}
      : {
          expectedHead: {
            streamGeneration: runtime.state.streamGeneration,
            deliveryCursor: runtime.state.deliveryResumeCursor ?? -1,
          },
        }),
  };
  const parsed = ClientMessageSchema.safeParse(envelope);
  if (!parsed.success) {
    emitClientEvent(
      runtime,
      'error',
      new Error('Intent failed local validation'),
    );
    return;
  }
  // Remembered BEFORE the write, because a send that throws is exactly
  // the case this exists for: the command is pending either way, and
  // only a receipt says otherwise.
  if (
    parsed.data.kind === 'Intent' &&
    !isLobbySetup(intent.kind) &&
    !runtime.state.orders.remember(parsed.data)
  )
    return;
  runtime.state.pendingIntents.set(envelope.intentId, {
    envelope: parsed.data,
    awaitingPublication: false,
    endTiming: beginTiming('server'),
  });
  emitLifecycle(runtime);
  try {
    runtime.state.socket.send(JSON.stringify(parsed.data));
  } catch (e) {
    emitClientEvent(runtime, 'error', e);
  }
}

/**
 * Ask about battle orders by id. Only a host-confirmed commit waiting
 * for publication can retry its exact envelope on a heartbeat.
 */
function resendPendingIntents(
  runtime: IClientRuntime,
  scope?: 'committed',
): void {
  const socket = runtime.state.socket;
  if (socket === null) return;
  const { orders, historyChanged } = runtime.state;
  const tell = (item: ILastOrder) =>
    emitClientEvent(runtime, 'lastOrder', item);
  const ids = scope
    ? orders.onHeartbeat((id) => {
        finishOrderInquiry(runtime.state, id, { result: 'unconfirmed' }, tell);
      })
    : orders.recover(historyChanged, tell, runtime.state.streamGeneration);
  if (!scope) runtime.state.historyChanged = false;
  for (const intentId of ids) {
    try {
      socket.send(
        JSON.stringify({
          kind: 'OrderInquiry',
          matchId: runtime.matchId,
          ts: nowIso(),
          intentId,
        }),
      );
    } catch (error) {
      emitClientEvent(runtime, 'error', error);
      return;
    }
  }
  for (const { envelope, awaitingPublication } of Array.from(
    runtime.state.pendingIntents.values(),
  )) {
    if (scope === 'committed' && !awaitingPublication) continue;
    if (
      envelope.kind === 'Intent' &&
      !isLobbySetup(envelope.intent.kind) &&
      !scope
    )
      continue;
    try {
      socket.send(JSON.stringify(envelope));
    } catch (e) {
      emitClientEvent(runtime, 'error', e);
      // Stop at the first failure: the socket is dying, and the rest
      // stay pending for the next reconnect rather than being dropped.
      return;
    }
  }
}

/** A join can finish while the journal is still offline. An inconclusive
 * inquiry cannot cancel a publication the host already confirmed. A new
 * history clears pending envelopes before recovery starts. */
function finishOrderInquiry(
  state: IClientState,
  id: string,
  answer: OrderAnswer,
  tell: (item: ILastOrder) => void,
): void {
  if (
    answer.result !== 'unconfirmed' ||
    !state.pendingIntents.get(id)?.awaitingPublication
  )
    settlePendingIntent(state, id);
  state.orders.answer(id, answer, tell);
}

/**
 * A command has been answered. Clears ONLY that one.
 *
 * Authority stamps the id onto the first event or lobby update a
 * command produces, and a refusal correlates its Error
 * frame with it. Anything else - another player's events, an
 * unrelated error - leaves this command pending, which is the whole
 * point of keying on the id rather than clearing on any traffic.
 */
function settlePendingIntent(state: IClientState, intentId: unknown): void {
  if (typeof intentId !== 'string') return;
  state.pendingIntents.get(intentId)?.endTiming?.();
  state.pendingIntents.delete(intentId);
}

/** A final disconnect ends the wait without changing any pending order. */
function endOrderWaits(state: IClientState): void {
  for (const pending of state.pendingIntents.values()) {
    pending.endTiming?.();
    pending.endTiming = undefined;
  }
}

function addClientListener(
  runtime: IClientRuntime,
  event: IClientEventName,
  handler: IClientEventHandler,
): () => void {
  let set = runtime.listeners.get(event);
  if (!set) {
    set = new Set();
    runtime.listeners.set(event, set);
  }
  set.add(handler);
  return () => {
    set?.delete(handler);
  };
}

function closeClient(runtime: IClientRuntime): void {
  runtime.state.closedByCaller = true;
  endOrderWaits(runtime.state);
  stopHeartbeat(runtime.state);
  stopLiveness(runtime.state);
  runtime.state.reconnector.stop();
  try {
    runtime.state.socket?.close();
  } catch {
    // ignore
  }
}

// Default factory

/**
 * Resolve the global WebSocket constructor lazily. Browser code paths
 * use `window.WebSocket`; Node + jsdom in tests bring their own (or the
 * caller injects a mock). Throws at connect time if no global is
 * available — callers can pass an explicit `socketFactory` to bypass.
 */
function defaultWebSocketFactory(): WebSocketFactory {
  return (url: string, protocols?: string[]) => {
    const Ctor = (
      globalThis as {
        WebSocket?: new (url: string, protocols?: string[]) => IClientWebSocket;
      }
    ).WebSocket;
    if (!Ctor) {
      throw new Error(
        'No WebSocket constructor available; pass options.socketFactory',
      );
    }
    return new Ctor(url, protocols);
  };
}
