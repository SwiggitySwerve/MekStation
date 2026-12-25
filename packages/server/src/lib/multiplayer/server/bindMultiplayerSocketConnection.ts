import { intentRefusalMessage } from '@/lib/multiplayer/server/intentRefusal';
import {
  ClientMessageSchema,
  HEARTBEAT_TIMEOUT_MS,
  intentHasForbiddenDiceField,
  nowIso,
  type IClientMessage,
  type IErrorCode,
  type IServerMessage,
} from '@/types/multiplayer/Protocol';

import type { ServerMatchHost } from './ServerMatchHost';
import type { IMatchSocket } from './ServerMatchSocketTypes';

import {
  getMatchHostRegistry,
  type MatchHostRegistry,
} from './MatchHostRegistry';

export interface IWireMatchSocket extends IMatchSocket {
  on(event: 'message', listener: (data: unknown) => void): this;
  on(event: 'close' | 'error', listener: () => void): this;
}

type HostLike = Pick<
  ServerMatchHost,
  | 'admitSocket'
  | 'attachSocket'
  | 'detachSocket'
  | 'handleSessionJoin'
  | 'handleDeliveryAck'
  | 'handleIntent'
  | 'noteInbound'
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
}

export interface IBindMultiplayerSocketConnectionDeps {
  socket: IWireMatchSocket;
  matchId: string;
  verifiedPlayerId: string;
  diceSeed?: number;
  connectionKey?: string;
  registry?:
    | Pick<MatchHostRegistry, 'getOrCreate' | 'isQuarantined'>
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
      .catch(() => {
        // Binding already failed and the socket has been closed.
      });
  });
  const cleanupBoundSocket = (): void => {
    boundContext?.cleanup();
  };
  socket.on('close', cleanupBoundSocket);
  socket.on('error', cleanupBoundSocket);

  const options = diceSeed != null ? { diceSeed } : {};
  const host = await registry.getOrCreate(matchId, options);
  if (!host) {
    const refusal = refusalForMissingHost(registry, matchId);
    send(socket, errorFrame(matchId, refusal.code, refusal.reason));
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

  // Authority-audit PR 2: membership-gated admission. No baseline,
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
    send(socket, errorFrame(matchId, 'BAD_ENVELOPE', parsedJson.reason));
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
    send(socket, errorFrame(matchId, 'BAD_ENVELOPE', 'malformed-envelope'));
    return;
  }

  const envelope = parsedEnvelope.data;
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
    logger.error('[mp-socket] dispatch failed', error);
    closeWithTypedError({
      socket,
      matchId,
      cleanup,
      code: 'INTERNAL_ERROR',
      reason: 'dispatch-failed',
    });
  }
}

interface IDispatchEnvelopeDeps {
  envelope: IClientMessage;
  socket: IWireMatchSocket;
  host: HostLike;
  matchId: string;
  verifiedPlayerId: string;
  connectionKey: string;
  cleanup: () => void;
  finishJoin: () => void;
  logger: Pick<Console, 'error' | 'warn' | 'log'>;
}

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
      logger.log(
        `[mp-socket] intent dispatched matchId=${matchId} playerId=${verifiedPlayerId} intent=${envelope.intent.kind}`,
      );
      return;
  }
}

/**
 * WHAT: picks MATCH_QUARANTINED or UNKNOWN_MATCH when getOrCreate is null.
 * WHY: null used to mean only "unknown"; a quarantined match is known
 * and must not be described as missing.
 */
function refusalForMissingHost(
  registry: IBindMultiplayerSocketConnectionDeps['registry'],
  matchId: string,
): { readonly code: IErrorCode; readonly reason: string } {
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

function parseJsonPayload(
  data: unknown,
): { ok: true; value: unknown } | { ok: false; reason: string } {
  const text = payloadToString(data);
  if (text == null) {
    return { ok: false, reason: 'unsupported-payload' };
  }
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, reason: 'malformed-json' };
  }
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

function payloadToString(data: unknown): string | null {
  if (typeof data === 'string') return data;
  if (data instanceof Buffer) return data.toString('utf8');
  if (data instanceof ArrayBuffer) return Buffer.from(data).toString('utf8');
  if (Array.isArray(data) && data.every((item) => item instanceof Buffer)) {
    return Buffer.concat(data).toString('utf8');
  }
  return null;
}

function closeWithTypedError({
  socket,
  matchId,
  cleanup,
  code,
  reason,
}: {
  socket: IWireMatchSocket;
  matchId: string;
  cleanup: () => void;
  code: IErrorCode;
  reason: string;
}): void {
  send(socket, errorFrame(matchId, code, reason));
  send(socket, closeFrame(matchId, code, reason));
  socket.close(1008, reason);
  cleanup();
}

function errorFrame(
  matchId: string,
  code: IErrorCode,
  reason: string,
  intentId?: string,
): Extract<IServerMessage, { kind: 'Error' }> {
  return intentRefusalMessage(
    matchId,
    code,
    reason,
    intentId != null && intentId.length > 0 ? intentId : undefined,
  );
}

function closeFrame(
  matchId: string,
  code: IErrorCode,
  reason: string,
): Extract<IServerMessage, { kind: 'Close' }> {
  return {
    kind: 'Close',
    matchId,
    ts: nowIso(),
    code,
    reason,
  };
}

function send(socket: IMatchSocket, message: IServerMessage): void {
  if (socket.readyState !== 1) return;
  socket.send(JSON.stringify(message));
}
