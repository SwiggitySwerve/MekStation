import { isPrivateVote } from '@/lib/multiplayer/privateVote';
import {
  intentRefusalMessage,
  SETTLING_REFUSAL,
} from '@/lib/multiplayer/server/intentRefusal';
import {
  ClientMessageSchema,
  HEARTBEAT_TIMEOUT_MS,
  intentHasForbiddenDiceField,
  type IClientMessage,
  type IErrorCode,
  MATCH_LOAD_FAILED,
  MATCH_RECORD_UNREADABLE,
} from '@/types/multiplayer/Protocol';

import type { ServerMatchHost } from './ServerMatchHost';
import type { IMatchSocket } from './ServerMatchSocketTypes';

import {
  closeFrame,
  parseJsonPayload,
  send,
  typedCloser,
} from './campaignSocketFrames';
import {
  getMatchHostRegistry,
  isUnreadableRecord,
  type MatchHostRegistry,
} from './MatchHostRegistry';

export interface IWireMatchSocket extends IMatchSocket {
  on(event: 'message' | 'pong', listener: (data: unknown) => void): this;
  on(event: 'close' | 'error', listener: () => void): this;
}

type HostLike = Pick<
  ServerMatchHost,
  | 'admitSocket'
  | 'attachSocket'
  | 'detachSocket'
  | 'handleSessionJoin'
  | 'handleDeliveryAck'
  | 'handleOrderInquiry'
  | 'handleIntent'
  | 'noteHeartbeat'
  | 'noteInbound'
  | 'notePong'
  | 'recordIsClosed'
  | 'releaseConnection'
>;

export interface IMatchHostRegistryLike {
  getOrCreate(
    matchId: string,
    options?: { diceSeed?: number },
  ): Promise<HostLike | null>;
  /**
   * WHAT: reports a recovery-time quarantine for this match id.
   * WHY: a null host is otherwise UNKNOWN_MATCH; a quarantined session
   * is known and must close with MATCH_QUARANTINED.
   */
  isQuarantined?(matchId: string): boolean;
  /** Whether the server is fighting this battle itself. */
  isSettling?(matchId: string): boolean;
}

export interface IBindMultiplayerSocketConnectionDeps {
  socket: IWireMatchSocket;
  matchId: string;
  verifiedPlayerId: string;
  diceSeed?: number;
  connectionKey?: string;
  registry?:
    | Pick<MatchHostRegistry, 'getOrCreate' | 'isQuarantined' | 'isSettling'>
    | IMatchHostRegistryLike;
  logger?: Pick<Console, 'error' | 'warn' | 'log'>;
}

export interface IBoundMultiplayerSocketConnection {
  host: HostLike;
  connectionKey: string;
}

interface IBoundSocketContext {
  readonly host: HostLike;
  readonly cleanup: () => void;
  readonly finishJoin: () => void;
}

let connectionCounter = 0;

// This binder's Error frames carry the public refusal text, not the reason.
const closeWithTypedError = typedCloser(intentRefusalMessage);

/**
 * Bind one authenticated WebSocket to the authoritative match host.
 *
 * The HTTP upgrade handler already verified the wire token and placed
 * the derived player id on the request. This adapter owns the remaining
 * wire concerns: registry lookup, frame parsing, envelope validation,
 * dispatch to `ServerMatchHost`, and connection cleanup.
 */
export async function bindMultiplayerSocketConnection({
  socket,
  matchId,
  verifiedPlayerId,
  diceSeed,
  connectionKey = nextConnectionKey(matchId, verifiedPlayerId),
  registry = getMatchHostRegistry(),
  logger = console,
}: IBindMultiplayerSocketConnectionDeps): Promise<IBoundMultiplayerSocketConnection | null> {
  let boundContext: IBoundSocketContext | null = null;
  let resolveReady!: (context: IBoundSocketContext) => void;
  const ready = new Promise<IBoundSocketContext>((resolve) => {
    resolveReady = resolve;
  });

  socket.on('message', (data) => {
    void ready
      .then(({ host, cleanup, finishJoin }) =>
        handleInbound({
          data,
          socket,
          host,
          matchId,
          verifiedPlayerId,
          connectionKey,
          cleanup,
          finishJoin,
          logger,
        }),
      )
      .catch((error: unknown) => {
        // `ready` never rejects (a failed bind leaves it pending), so this
        // is a throw while handling the message. Caught here so it does not
        // go unhandled.
        logger.error(
          `[mp-socket] inbound handling failed matchId=${matchId}`,
          error,
        );
      });
  });
  socket.on('pong', (data) => boundContext?.host.notePong(socket, data));
  const cleanupBoundSocket = (): void => {
    boundContext?.cleanup();
  };
  socket.on('close', cleanupBoundSocket);
  socket.on('error', cleanupBoundSocket);

  const options = diceSeed != null ? { diceSeed } : {};
  let host: HostLike | null;
  try {
    host = await registry.getOrCreate(matchId, options);
  } catch (error) {
    // No Error frame: the page says itself that it tries again.
    logger.error(`[mp-socket] could not load matchId=${matchId}`, error);
    const reason = isUnreadableRecord(error)
      ? MATCH_RECORD_UNREADABLE
      : MATCH_LOAD_FAILED;
    send(socket, closeFrame(matchId, 'INTERNAL_ERROR', reason));
    socket.close(1011, reason);
    return null;
  }
  if (!host) {
    const refusal = refusalForMissingHost(registry, matchId);
    send(socket, intentRefusalMessage(matchId, refusal.code, refusal.reason));
    send(socket, closeFrame(matchId, refusal.code, refusal.reason));
    socket.close(1008, refusal.reason);
    return null;
  }

  let cleanedUp = false;
  let joinDeadline: ReturnType<typeof setTimeout> | undefined;
  const cleanup = (): void => {
    if (cleanedUp) return;
    cleanedUp = true;
    clearTimeout(joinDeadline);
    joinDeadline = undefined;
    host.detachSocket(socket);
    host.releaseConnection(connectionKey);
  };

  // Membership-gated admission. No baseline,
  // replay, or event payload flows before the resolver returns an
  // active viewer; refusal already sent typed AUTH_REJECTED + Close.
  const viewer = await host.admitSocket(
    socket,
    verifiedPlayerId,
    connectionKey,
    true,
  );
  if (viewer === null) {
    host.releaseConnection(connectionKey);
    return null;
  }
  const finishJoin = (): void => {
    clearTimeout(joinDeadline);
    joinDeadline = undefined;
  };
  boundContext = { host, cleanup, finishJoin };
  // Until SessionJoin admits its reader, this socket has no host heartbeat
  // and cannot receive live fan-out. Bound that handshake window as well.
  joinDeadline = setTimeout(() => {
    closeWithTypedError({
      socket,
      matchId,
      cleanup,
      code: 'PROTOCOL_VIOLATION',
      reason: 'session-join-timeout',
    });
  }, HEARTBEAT_TIMEOUT_MS);
  (joinDeadline as NodeJS.Timeout).unref?.();
  resolveReady(boundContext);

  return { host, connectionKey };
}

interface IHandleInboundDeps {
  data: unknown;
  socket: IWireMatchSocket;
  host: HostLike;
  matchId: string;
  verifiedPlayerId: string;
  connectionKey: string;
  cleanup: () => void;
  finishJoin: () => void;
  logger: Pick<Console, 'error' | 'warn' | 'log'>;
}

async function handleInbound({
  data,
  socket,
  host,
  matchId,
  verifiedPlayerId,
  connectionKey,
  cleanup,
  finishJoin,
  logger,
}: IHandleInboundDeps): Promise<void> {
  host.noteInbound(socket);

  const parsedJson = parseJsonPayload(data);
  if (!parsedJson.ok) {
    logger.warn(
      `[mp-socket] bad envelope matchId=${matchId} reason=${parsedJson.reason}`,
    );
    send(
      socket,
      intentRefusalMessage(matchId, 'BAD_ENVELOPE', parsedJson.reason),
    );
    return;
  }

  const clientRollsRefusal = rawClientRollsRefusal(parsedJson.value);
  if (clientRollsRefusal !== null) {
    logger.warn(
      `[mp-socket] refused intent matchId=${matchId} reason=client-rolls-forbidden`,
    );
    send(
      socket,
      intentRefusalMessage(
        matchId,
        'INVALID_INTENT',
        'client-rolls-forbidden',
        clientRollsRefusal.intentId,
      ),
    );
    return;
  }

  const parsedEnvelope = ClientMessageSchema.safeParse(parsedJson.value);
  if (!parsedEnvelope.success) {
    logger.warn(`[mp-socket] malformed envelope matchId=${matchId}`);
    send(
      socket,
      intentRefusalMessage(matchId, 'BAD_ENVELOPE', 'malformed-envelope'),
    );
    return;
  }

  const envelope = parsedEnvelope.data;
  // Neither orders nor their acknowledgements and inquiries should expose private activity.
  if (
    envelope.kind !== 'Intent' &&
    envelope.kind !== 'DeliveryAck' &&
    envelope.kind !== 'OrderInquiry'
  )
    logger.log(`[mp-socket] inbound ${envelope.kind} matchId=${matchId}`);
  if (envelope.matchId !== matchId) {
    closeWithTypedError({
      socket,
      matchId,
      cleanup,
      code: 'UNKNOWN_MATCH',
      reason: 'wrong-match',
    });
    return;
  }

  try {
    await dispatchEnvelope({
      envelope,
      socket,
      host,
      matchId,
      verifiedPlayerId,
      connectionKey,
      cleanup,
      finishJoin,
      logger,
    });
  } catch (error) {
    // A thrown receipt error can quote the private id. The host can read this log.
    if (
      envelope.kind === 'OrderInquiry' ||
      (envelope.kind === 'Intent' && isPrivateVote(envelope.intent))
    )
      logger.error('[mp-socket] dispatch failed');
    else logger.error('[mp-socket] dispatch failed', error);
    closeWithTypedError({
      socket,
      matchId,
      cleanup,
      code: 'INTERNAL_ERROR',
      reason: 'dispatch-failed',
    });
  }
}

type IDispatchEnvelopeDeps = Omit<IHandleInboundDeps, 'data'> & {
  envelope: IClientMessage;
};

async function dispatchEnvelope({
  envelope,
  socket,
  host,
  matchId,
  verifiedPlayerId,
  connectionKey,
  cleanup,
  finishJoin,
  logger,
}: IDispatchEnvelopeDeps): Promise<void> {
  switch (envelope.kind) {
    case 'Heartbeat':
      host.noteHeartbeat(socket, envelope.ts);
      return;
    case 'OrderInquiry':
      await host.handleOrderInquiry(
        connectionKey,
        verifiedPlayerId,
        envelope.intentId,
      );
      return;
    case 'DeliveryAck':
      // The receipt moves only the VERIFIED principal's own row - the
      // frame deliberately carries no player field to spoof.
      await host.handleDeliveryAck(
        verifiedPlayerId,
        envelope.deliverySequence,
        envelope.streamGeneration,
      );
      return;
    case 'SessionJoin':
      if (envelope.playerId !== verifiedPlayerId) {
        closeWithTypedError({
          socket,
          matchId,
          cleanup,
          code: 'AUTH_REJECTED',
          reason: 'player-mismatch',
        });
        return;
      }
      await host.handleSessionJoin(
        socket,
        verifiedPlayerId,
        envelope.lastSeq,
        envelope.matchId,
        envelope.deliveryCursor,
        envelope.replayFidelityReaderMaxVersion,
        envelope.streamGeneration,
        // A page from before builds named their rules has other ones.
        envelope.rulesFingerprint ?? '',
      );
      finishJoin();
      logger.log(
        `[mp-socket] session joined matchId=${matchId} playerId=${verifiedPlayerId}`,
      );
      return;
    case 'Intent':
      if (envelope.playerId !== verifiedPlayerId) {
        closeWithTypedError({
          socket,
          matchId,
          cleanup,
          code: 'AUTH_REJECTED',
          reason: 'player-mismatch',
        });
        return;
      }
      // Bind the command path to this connection's admitted principal,
      // never the envelope's client-supplied playerId.
      await host.handleIntent(
        envelope,
        connectionKey,
        verifiedPlayerId,
        'socket',
      );
      // A team can discuss conceding even in an otherwise public battle.
      if (isPrivateVote(envelope.intent)) return;
      // The hosting player can read this log, so in a battle with hidden
      // information it does not say what the other side does.
      logger.log(
        `[mp-socket] intent dispatched matchId=${matchId} playerId=${verifiedPlayerId}${
          (await host.recordIsClosed()) ? '' : ` intent=${envelope.intent.kind}`
        }`,
      );
      return;
  }
}

/**
 * WHAT: picks MATCH_SETTLING, MATCH_QUARANTINED or UNKNOWN_MATCH when getOrCreate is null.
 * WHY: a quarantined match is known and must not be described as missing.
 */
function refusalForMissingHost(
  registry: IBindMultiplayerSocketConnectionDeps['registry'],
  matchId: string,
): { readonly code: IErrorCode; readonly reason: string } {
  if (registry?.isSettling?.(matchId) === true) return SETTLING_REFUSAL;
  const check = registry?.isQuarantined;
  if (typeof check === 'function' && check(matchId)) {
    return { code: 'MATCH_QUARANTINED', reason: 'match-quarantined' };
  }
  return { code: 'UNKNOWN_MATCH', reason: 'unknown-match' };
}

function nextConnectionKey(matchId: string, playerId: string): string {
  connectionCounter += 1;
  return `${matchId}:${playerId}:${connectionCounter}`;
}

/**
 * WHAT: a client-rolls refusal payload from the RAW envelope, or null.
 * WHY: schema parse strips unknown keys, so the wire defence must read
 * the raw envelope; the host-level check stays as defence in depth for
 * callers that reach handleIntent directly.
 */
function rawClientRollsRefusal(
  raw: unknown,
): { readonly intentId?: string } | null {
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const view = raw as {
    kind?: unknown;
    intent?: unknown;
    intentId?: unknown;
  };
  if (view.kind !== 'Intent' || !intentHasForbiddenDiceField(view.intent)) {
    return null;
  }
  if (typeof view.intentId === 'string' && view.intentId.length > 0) {
    return { intentId: view.intentId };
  }
  return {};
}
