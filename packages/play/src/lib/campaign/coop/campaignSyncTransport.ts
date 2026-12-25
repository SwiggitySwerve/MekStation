import type { GmDecision, IGuestProposal } from '@/types/campaign/CoopCampaign';
import type {
  ICampaignClientMessage,
  ICampaignParticipationPayload,
  IServerMessage,
} from '@/types/multiplayer/Protocol';

import {
  readCoopCampaignToken,
  readHostedCoopMatch,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { reconnectDelayMs } from '@/lib/multiplayer/reconnectDelay';
import { startSilenceDeadline } from '@/lib/multiplayer/silenceDeadline';
import { credentialProtocols } from '@/lib/multiplayer/socketCredentialProtocol';
import {
  isCampaignWireEvent,
  type CampaignHostCommand,
  type ICampaignEvent,
  type ICampaignReconcileBattleIntent,
} from '@/types/campaign/CampaignSync';
import {
  decodeTokenFromWire,
  encodeTokenForWire,
  type IPlayerToken,
} from '@/types/multiplayer/Player';
import {
  ClientMessageSchema,
  ServerMessageSchema,
  HEARTBEAT_INTERVAL_MS,
  nowIso,
} from '@/types/multiplayer/Protocol';
import { logger } from '@/utils/logger';

import { markCoopSessionEnded } from './coopSessionEnded';

export type CampaignSyncFrameHandler = (message: IServerMessage) => void;

export interface ICampaignSyncTransport {
  readonly matchId: string;
  readonly playerId: string;
  readonly role: 'host' | 'guest';
  readonly campaignId?: string;
  sendProposal(proposal: IGuestProposal): void;
  sendDecision(proposalId: string, decision: GmDecision): void;
  sendHostIntent(
    intent: CampaignHostCommand | ICampaignReconcileBattleIntent,
  ): void;
  /**
   * `forPlayerId`: the game master picks for that player. `asDefault`: keep
   * the pick that stands, if there is one.
   */
  sendParticipation(
    participation: ICampaignParticipationPayload,
    options?: { readonly forPlayerId?: string; readonly asDefault?: boolean },
  ): void;
  onFrame(handler: CampaignSyncFrameHandler): () => void;
  onError(handler: (error: unknown) => void): () => void;
  /**
   * Called once when the transport is closed for good; late subscribers are
   * called immediately. A dropped connection that is being retried is not it.
   */
  onClose?(handler: () => void): () => void;
  /**
   * True when the connection drops and is being retried, false when a new
   * socket opens. A subscriber that arrives during a retry is told at once.
   */
  onReconnecting?(handler: (reconnecting: boolean) => void): () => void;
  close(): void;
  lastSeq(): number;
}

export interface ICampaignSyncWebSocket {
  send(data: string): void;
  close(): void;
  readyState: number;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onclose: ((ev: unknown) => void) | null;
}

export type CampaignSyncSocketFactory = (
  url: string,
  protocols?: string[],
) => ICampaignSyncWebSocket;

export interface IConnectCampaignSyncOptions {
  readonly expectedCampaignId?: string;
  readonly matchId: string;
  readonly role: 'host' | 'guest';
  readonly playerId: string;
  readonly wireToken: string | IPlayerToken;
  readonly roomCode?: string;
  readonly lastSeq?: number;
  readonly url?: string;
  readonly socketFactory?: CampaignSyncSocketFactory;
}

export interface IConnectStoredCampaignSyncOptions {
  readonly expectedCampaignId?: string;
  readonly matchId: string | null | undefined;
  readonly role: 'host' | 'guest';
  readonly roomCode?: string;
  readonly lastSeq?: number;
  readonly url?: string;
  readonly socketFactory?: CampaignSyncSocketFactory;
}

const activeTransports = new Map<string, ICampaignSyncTransport>();
const activeObservers = new Map<string, Set<() => void>>();
/** Server refusals, by `code:reason`, that joining again cannot change. */
const FINAL_REFUSALS: ReadonlySet<string> = new Set([
  'AUTH_REJECTED:membership-revoked',
  'AUTH_REJECTED:no-active-membership',
  'AUTH_REJECTED:campaign-gm-seat-taken',
  'AUTH_REJECTED:campaign-tactical-seats-full',
  'AUTH_REJECTED:player-mismatch',
  'AUTH_REJECTED:missing-verified-player',
  'UNKNOWN_MATCH:unknown-campaign-match',
  'UNKNOWN_MATCH:wrong-match',
  'UNKNOWN_MATCH:missing-match',
]);
/**
 * Join refusals the server sends without closing the socket, which a later
 * join can get past (the host is not back yet).
 */
const RETRY_JOIN_REFUSALS: ReadonlySet<string> = new Set([
  'UNKNOWN_MATCH:unknown-room-code',
  'UNKNOWN_MATCH:resync-unavailable',
  'INTERNAL_ERROR:campaign-session-unavailable',
]);

export function connectCampaignSyncTransport(
  options: IConnectCampaignSyncOptions,
): ICampaignSyncTransport {
  options = { ...options };
  const listeners = new Set<CampaignSyncFrameHandler>();
  const errorListeners = new Set<(error: unknown) => void>();
  const closeListeners = new Set<() => void>();
  const pendingOutbound: ICampaignClientMessage[] = [];
  let lastSeq = options.lastSeq ?? -1;
  // Where a rejoin resumes: `lastSeq`, or a baseline's revision if higher.
  let resumeAfter = lastSeq;
  let closed = false;
  let reconnecting = false;
  // Set between a drop and the first frame the server answers a rejoin with.
  let rejoining = false;
  let refusedForGood = false;
  let retries = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  const reconnectListeners = new Set<(reconnecting: boolean) => void>();
  const setReconnecting = (next: boolean): void => {
    if (reconnecting === next) return;
    reconnecting = next;
    [...reconnectListeners].forEach((listener) => listener(next));
  };
  const stopRetry = (): void => {
    if (retryTimer !== null) clearTimeout(retryTimer);
    retryTimer = null;
  };
  const notifyClosed = (): void => {
    if (closed) return;
    closed = true;
    [...closeListeners].forEach((listener) => listener());
    closeListeners.clear();
  };
  let wireToken = encodeCampaignSocketToken(options.wireToken);
  // A bearer stored since (renewed here or in another window) replaces this
  // one on the next socket, if it is this player's and expires later.
  const adoptRenewedBearer = (): void => {
    const stored = readCoopCampaignToken(options.matchId);
    if (
      stored?.playerId === options.playerId &&
      credentialExpiry(stored.wireToken) > credentialExpiry(wireToken)
    )
      wireToken = stored.wireToken;
  };
  // Another window can renew the host's sign-in, so an expired one is waited
  // on; anyone else's ends the transport.
  const outOfCredential = (): boolean =>
    credentialExpired(wireToken) &&
    options.playerId !== readHostedCoopMatch(options.matchId);
  const createSocket = (): ICampaignSyncWebSocket =>
    (options.socketFactory ?? defaultSocketFactory())(
      buildCampaignSyncSocketUrl(options),
      credentialProtocols(wireToken),
    );
  let socket = createSocket();
  // The campaign socket participates in the same liveness policy as the
  // match socket (the server reaps idle connections after
  // HEARTBEAT_TIMEOUT_MS), so a quiet channel - a GM reading the screen
  // between commands - must carry heartbeats or be reaped for silence.
  // Same cadence as the match client: several beats fit inside one
  // timeout window, so a single dropped frame costs nothing.
  let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  const stopHeartbeat = (): void => {
    if (heartbeatTimer !== null) clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  };
  const startHeartbeat = (): void => {
    stopHeartbeat();
    heartbeatTimer = setInterval(() => {
      if (closed || socket.readyState !== 1) return;
      sendParsedEnvelope({
        kind: 'Heartbeat',
        matchId: options.matchId,
        ts: nowIso(),
      });
    }, HEARTBEAT_INTERVAL_MS);
  };

  // Cancels the silence deadline of the socket in use.
  let cancelSilence: (() => void) | null = null;
  const stopSilence = (): void => {
    cancelSilence?.();
    cancelSilence = null;
  };

  const emitError = (error: unknown): void => {
    errorListeners.forEach((handler) => handler(error));
  };
  const sendEnvelope = (message: ICampaignClientMessage): boolean => {
    if (closed) return false;
    const parsed = ClientMessageSchema.safeParse(message);
    if (!parsed.success) {
      emitError(new Error('Campaign sync frame failed local validation'));
      return false;
    }
    if (socket.readyState !== 1) {
      pendingOutbound.push(parsed.data as ICampaignClientMessage);
      return false;
    }
    sendParsedEnvelope(parsed.data as ICampaignClientMessage);
    return true;
  };
  const sendParsedEnvelope = (message: ICampaignClientMessage): void => {
    socket.send(JSON.stringify(message));
  };

  const transport: ICampaignSyncTransport = {
    matchId: options.matchId,
    playerId: options.playerId,
    role: options.role,
    campaignId: options.expectedCampaignId,
    sendProposal: (proposal) => {
      sendEnvelope({
        kind: 'CampaignProposal',
        matchId: options.matchId,
        ts: nowIso(),
        playerId: options.playerId,
        proposal,
      });
    },
    sendDecision: (proposalId, decision) => {
      sendEnvelope({
        kind: 'CampaignDecision',
        matchId: options.matchId,
        ts: nowIso(),
        playerId: options.playerId,
        proposalId,
        decision,
      });
    },
    sendHostIntent: (
      intent: CampaignHostCommand | ICampaignReconcileBattleIntent,
    ) => {
      sendEnvelope({
        kind: 'CampaignHostIntent',
        matchId: options.matchId,
        ts: nowIso(),
        playerId: options.playerId,
        intent,
      });
    },
    sendParticipation: (participation, extra = {}) => {
      sendEnvelope({
        kind: 'CampaignParticipation',
        matchId: options.matchId,
        ts: nowIso(),
        playerId: options.playerId,
        ...extra,
        participation,
      });
    },
    onFrame: (handler) => {
      listeners.add(handler);
      return () => {
        listeners.delete(handler);
      };
    },
    onError: (handler) => {
      errorListeners.add(handler);
      return () => {
        errorListeners.delete(handler);
      };
    },
    onClose: (handler) => {
      if (closed) {
        handler();
        return () => undefined;
      }
      closeListeners.add(handler);
      return () => {
        closeListeners.delete(handler);
      };
    },
    onReconnecting: (handler) => {
      reconnectListeners.add(handler);
      if (reconnecting) handler(true);
      return () => {
        reconnectListeners.delete(handler);
      };
    },
    close: () => {
      notifyClosed();
      stopRetry();
      stopHeartbeat();
      stopSilence();
      releaseActiveTransport(transport);
      socket.close();
    },
    lastSeq: () => lastSeq,
  };

  const attach = (current: ICampaignSyncWebSocket): void => {
    // Every handler ignores a socket that has since been replaced or given up.
    let abandoned = false;
    const stale = (): boolean => abandoned || current !== socket;
    // What the end of this socket does, whether it closed or went silent.
    const lost = (): void => {
      stopSilence();
      stopHeartbeat();
      adoptRenewedBearer();
      if (closed || refusedForGood || outOfCredential()) {
        finish();
        return;
      }
      rejoining = true;
      if (!reconnecting) {
        setReconnecting(true);
        // Whoever waits for an answer to something already sent will not get it.
        emitError(new Error('Campaign connection lost; reconnecting'));
      }
      scheduleRetry();
    };
    // Started at the socket's creation, so one that never opens is covered. A
    // silent socket's close() may not fire onclose for a long time, so it is
    // not waited for.
    const expectFrame = (): void => {
      stopSilence();
      cancelSilence = startSilenceDeadline(() => {
        abandoned = true;
        current.close();
        lost();
      });
    };
    current.onopen = () => {
      if (stale() || closed) return;
      // The server beats every socket, so silence from here on means it died.
      expectFrame();
      setReconnecting(false);
      startHeartbeat();
      sendEnvelope({
        kind: 'CampaignJoin',
        matchId: options.matchId,
        ts: nowIso(),
        playerId: options.playerId,
        role: options.role,
        token: wireToken,
        roomCode: options.roomCode,
        ...(resumeAfter >= 0 ? { lastSeq: resumeAfter } : {}),
      });
      while (pendingOutbound.length > 0 && socket.readyState === 1) {
        const next = pendingOutbound.shift();
        if (next) sendParsedEnvelope(next);
      }
    };
    current.onmessage = (ev) => {
      if (stale() || closed) return;
      const message = parseServerMessage(ev.data);
      // Any frame counts, whether or not it parses.
      expectFrame();
      if (!message) return;
      let retryJoin = false;
      if (message.kind === 'Error' || message.kind === 'Close') {
        const refusal = `${message.code}:${message.reason ?? ''}`;
        if (message.code === 'CAMPAIGN_SESSION_ENDED') {
          markCoopSessionEnded(options.matchId);
          refusedForGood = true;
        }
        if (FINAL_REFUSALS.has(refusal)) refusedForGood = true;
        retryJoin = rejoining && RETRY_JOIN_REFUSALS.has(refusal);
      } else {
        rejoining = false;
        retries = 0;
      }
      updateLastSeq(message, (sequence) => {
        lastSeq = Math.max(lastSeq, sequence);
      });
      resumeAfter = Math.max(resumeAfter, lastSeq, baselineRevision(message));
      listeners.forEach((handler) => handler(message));
      if (
        (message.kind === 'CampaignEvent' ||
          message.kind === 'CampaignSnapshot') &&
        isCampaignWireEvent(message.event)
      ) {
        // Numeric observation, never durable application proof. A
        // committed snapshot - the live host adopting a record save - rides
        // CampaignSnapshot at its log sequence (campaignEventWireFrame) and is
        // applied like any event; a -1 baseline on that kind acks nothing.
        const ackRevision =
          message.event.sequence >= 0
            ? message.event.sequence
            : message.kind === 'CampaignEvent'
              ? snapshotAckRevision(message.event)
              : null;
        if (ackRevision !== null) {
          sendEnvelope({
            kind: 'CampaignAck',
            matchId: options.matchId,
            ts: nowIso(),
            playerId: options.playerId,
            campaignId: message.event.campaignId,
            revision: ackRevision,
          });
        }
      }
      if (retryJoin) current.close();
    };
    // A failed retry is not news: the drop was already reported.
    current.onerror = (ev) => {
      if (!stale() && !reconnecting) emitError(ev);
    };
    current.onclose = () => {
      if (!stale()) lost();
    };
    expectFrame();
  };
  const finish = (): void => {
    stopRetry();
    notifyClosed();
    releaseActiveTransport(transport);
  };
  const scheduleRetry = (): void => {
    // An error listener may have closed the transport.
    if (closed || retryTimer !== null) return;
    retries += 1;
    retryTimer = setTimeout(() => {
      retryTimer = null;
      if (closed) return;
      adoptRenewedBearer();
      // No socket while the bearer is expired: the server would refuse it.
      if (credentialExpired(wireToken)) {
        if (outOfCredential()) finish();
        else scheduleRetry();
        return;
      }
      try {
        socket = createSocket();
      } catch (error) {
        logger.warn('Campaign reconnect could not open a socket', error);
        scheduleRetry();
        return;
      }
      attach(socket);
    }, reconnectDelayMs(retries));
  };
  attach(socket);

  setActiveTransport(options.matchId, transport);
  return transport;
}

export function getActiveCampaignSyncTransport(
  matchId: string | null | undefined,
): ICampaignSyncTransport | null {
  if (!matchId) return null;
  return activeTransports.get(matchId) ?? null;
}

export function connectStoredCampaignSyncTransport(
  options: IConnectStoredCampaignSyncOptions,
): ICampaignSyncTransport | null {
  if (!options.matchId) return null;
  const existing = getActiveCampaignSyncTransport(options.matchId);
  if (existing)
    return options.expectedCampaignId !== undefined &&
      existing.campaignId !== options.expectedCampaignId
      ? null
      : existing;
  const token = readCoopCampaignToken(options.matchId);
  if (!token) return null;
  return connectCampaignSyncTransport({
    expectedCampaignId: options.expectedCampaignId,
    matchId: options.matchId,
    role: options.role,
    playerId: token.playerId,
    wireToken: token.wireToken,
    roomCode: options.roomCode,
    lastSeq: options.lastSeq,
    url: options.url,
    socketFactory: options.socketFactory,
  });
}

export function registerCampaignSyncTransport(
  transport: ICampaignSyncTransport,
): () => void {
  setActiveTransport(transport.matchId, transport);
  return () => releaseActiveTransport(transport);
}

/**
 * G2-RESEAT-1: notifies after the active transport for `matchId` changes
 * identity. An invalidation signal only, never seat or receipt authority:
 * re-read the getter on every use.
 */
export function subscribeActiveCampaignSyncTransport(
  matchId: string,
  onChange: () => void,
): () => void {
  const observers = activeObservers.get(matchId) ?? new Set<() => void>();
  activeObservers.set(matchId, observers);
  const observer = (): void => onChange();
  observers.add(observer);
  return () => {
    observers.delete(observer);
  };
}

function setActiveTransport(
  matchId: string,
  next: ICampaignSyncTransport | null,
): void {
  if ((activeTransports.get(matchId) ?? null) === next) return;
  if (next) activeTransports.set(matchId, next);
  else activeTransports.delete(matchId);
  [...(activeObservers.get(matchId) ?? [])].forEach((observer) => {
    try {
      observer();
    } catch (error) {
      logger.warn('Campaign transport observer failed', error);
    }
  });
}

/** Only the active object itself may clear its slot (late A never drops B). */
function releaseActiveTransport(transport: ICampaignSyncTransport): void {
  if (activeTransports.get(transport.matchId) === transport)
    setActiveTransport(transport.matchId, null);
}

function encodeCampaignSocketToken(token: string | IPlayerToken): string {
  return typeof token === 'string' ? token : encodeTokenForWire(token);
}

function buildCampaignSyncSocketUrl(
  options: IConnectCampaignSyncOptions,
): string {
  const base = options.url ?? defaultCampaignSocketUrl();
  // No `token` here - it travels in the subprotocol header instead, so
  // the credential stays out of access and proxy logs. `channel` and
  // the ids are routing hints; the server derives the principal from
  // the token alone and trusts neither.
  const params = new URLSearchParams({
    matchId: options.matchId,
    playerId: options.playerId,
    channel: 'campaign',
  });
  return `${base}${base.includes('?') ? '&' : '?'}${params.toString()}`;
}

function defaultCampaignSocketUrl(): string {
  if (typeof window === 'undefined') {
    return 'ws://localhost:3000/api/multiplayer/socket';
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/api/multiplayer/socket`;
}

function defaultSocketFactory(): CampaignSyncSocketFactory {
  return (url: string, protocols?: string[]) => {
    const Ctor =
      typeof globalThis !== 'undefined'
        ? (
            globalThis as {
              WebSocket?: new (
                url: string,
                protocols?: string[],
              ) => ICampaignSyncWebSocket;
            }
          ).WebSocket
        : undefined;
    if (!Ctor) {
      throw new Error(
        'No WebSocket constructor available; pass options.socketFactory',
      );
    }
    return new Ctor(url, protocols);
  };
}

function parseServerMessage(data: unknown): IServerMessage | null {
  const raw = typeof data === 'string' ? data : String(data);
  try {
    const parsed = ServerMessageSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * The revision a snapshot baseline entitles the client to acknowledge,
 * or null when the frame is not an ack-able snapshot. Only a
 * CampaignSnapshotPublished carrying a non-negative integer revision
 * qualifies - anything else acks nothing rather than guessing.
 */
function snapshotAckRevision(event: {
  readonly type: string;
  readonly payload?: unknown;
}): number | null {
  if (event.type !== 'CampaignSnapshotPublished') return null;
  const payload = event.payload;
  if (typeof payload !== 'object' || payload === null) return null;
  const revision = Reflect.get(payload, 'revision');
  return typeof revision === 'number' &&
    Number.isInteger(revision) &&
    revision >= 0
    ? revision
    : null;
}

/** The expiry the credential names, in epoch ms; NaN when it names none. */
function credentialExpiry(wireToken: string): number {
  return Date.parse(decodeTokenFromWire(wireToken)?.expiresAt ?? '');
}

/** Whether the credential names an expiry that has passed. */
function credentialExpired(wireToken: string): boolean {
  return credentialExpiry(wireToken) <= Date.now();
}

/** The log revision a baseline frame includes, or -1 for any other frame. */
function baselineRevision(message: IServerMessage): number {
  const event = campaignEventFromMessage(message);
  return event?.type === 'CampaignSnapshotPublished'
    ? ((event.payload as { revision?: number } | undefined)?.revision ?? -1)
    : -1;
}

function updateLastSeq(
  message: IServerMessage,
  setSequence: (sequence: number) => void,
): void {
  if (
    (message.kind === 'CampaignSnapshot' || message.kind === 'CampaignEvent') &&
    isCampaignWireEvent(message.event)
  ) {
    setSequence(message.event.sequence);
  }
}

export function campaignEventFromMessage(
  message: IServerMessage,
): ICampaignEvent | null {
  if (
    (message.kind === 'CampaignSnapshot' || message.kind === 'CampaignEvent') &&
    isCampaignWireEvent(message.event)
  ) {
    return message.event;
  }
  return null;
}

export function campaignSnapshotFromMessage(
  message: IServerMessage,
): ICampaignEvent<'CampaignSnapshotPublished'> | null {
  const event = campaignEventFromMessage(message);
  return event?.type === 'CampaignSnapshotPublished' ? event : null;
}

export function _resetCampaignSyncTransportsForTest(): void {
  activeTransports.forEach((transport) => transport.close());
  activeTransports.clear();
  activeObservers.clear();
}
