import type { GmDecision, IGuestProposal } from '@/types/campaign/CoopCampaign';
import type {
  ICampaignClientMessage,
  ICampaignParticipationPayload,
  IServerMessage,
  MissionHostChoices,
} from '@/types/multiplayer/Protocol';

import {
  readCoopCampaignToken,
  readHostedCoopMatch,
} from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import {
  credentialExpired,
  credentialExpiry,
} from '@/lib/multiplayer/credentialExpiry';
import { createReconnector } from '@/lib/multiplayer/reconnector';
import {
  startOpenDeadline,
  startSilenceDeadline,
} from '@/lib/multiplayer/silenceDeadline';
import { credentialProtocols } from '@/lib/multiplayer/socketCredentialProtocol';
import {
  isCampaignWireEvent,
  type CampaignHostCommand,
  type ICampaignEvent,
} from '@/types/campaign/CampaignSync';
import {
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

import { trackCampaignGmAway } from './campaignGmAway';
import {
  CampaignGuestViewReceiver,
  type ApplyGuestView,
  type GuestDelivery,
} from './campaignGuestViewReceiver';
import { markCoopSessionEnded, setCoopAccessEnded } from './coopSessionEnded';

export type CampaignSyncFrameHandler = (message: IServerMessage) => void;

export interface ICampaignSyncTransport {
  readonly matchId: string;
  readonly playerId: string;
  readonly role: 'host' | 'guest';
  readonly campaignId?: string;
  sendProposal(proposal: IGuestProposal): void;
  sendDecision(proposalId: string, decision: GmDecision): void;
  sendHostIntent(intent: CampaignHostCommand): void;
  /**
   * `forPlayerId`: the game master picks for that player. `asDefault`: keep
   * the pick that stands, if there is one. The rest is
   * what the game master chose for the battle, sent with their own pick.
   */
  sendParticipation(
    participation: ICampaignParticipationPayload,
    options?: {
      readonly forPlayerId?: string;
      readonly asDefault?: boolean;
    } & MissionHostChoices,
  ): void;
  onFrame(handler: CampaignSyncFrameHandler): () => void;
  /** Only a successfully installed view permits the next one on this socket. */
  installGuestViewApplier?(handler: ApplyGuestView): void;
  /** A page may bind after its opening view arrived during join. */
  hasGuestView?(): boolean;
  /** Whether what this connection was sent is installed. */
  guestDelivery?(): GuestDelivery;
  /** Tells `handler` the present answer and every change. */
  onGuestDelivery?(handler: (delivery: GuestDelivery) => void): () => void;
  /**
   * A rejoin names what `held` says the page has installed, not the last frame
   * heard. Below 0 it names nothing, and is sent a full baseline.
   */
  resumeFrom?(held: () => number): void;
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
  /** The join page loads before the application consumer is mounted. */
  readonly guestViews?: true;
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

// Only the first full baseline on an authenticated socket can replace a mirror
// that is as far as it or further, or start one while the guest is elsewhere.
const guestOpenings = new WeakSet<IServerMessage>();
let joinedGuest: ICampaignSyncTransport | undefined;

export function isGuestOpeningSnapshot(message: IServerMessage): boolean {
  return guestOpenings.has(message);
}

/** The source has declined to open this campaign. Reconnecting cannot fix it. */
export function campaignOpeningRefusal(message: IServerMessage): string | null {
  return (message.kind === 'Error' || message.kind === 'Close') &&
    message.code === 'MATCH_QUARANTINED'
    ? message.reason ||
        'Co-op paused. Check the saved campaign before joining again.'
    : null;
}

const activeTransports = new Map<string, ICampaignSyncTransport>();
const activeObservers = new Map<string, Set<() => void>>();
/** Final refusals that say the host took this player's access away. */
const ACCESS_ENDED_REFUSALS: ReadonlySet<string> = new Set([
  'AUTH_REJECTED:membership-revoked',
  'AUTH_REJECTED:no-active-membership',
]);
/** Server refusals, by `code:reason`, that joining again cannot change. */
const FINAL_REFUSALS: ReadonlySet<string> = new Set([
  ...Array.from(ACCESS_ENDED_REFUSALS),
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
  let applyGuestView: ApplyGuestView | undefined;
  let receiver: CampaignGuestViewReceiver | undefined;
  const errorListeners = new Set<(error: unknown) => void>();
  const closeListeners = new Set<() => void>();
  const pendingOutbound: ICampaignClientMessage[] = [];
  let lastSeq = options.lastSeq ?? -1;
  // Where a rejoin resumes: `lastSeq`, or a baseline's revision if higher.
  let resumeAfter = lastSeq;
  // A verified opening says where the source stands. Its history may have gone
  // back, and a cursor left past it would skip what is committed there next.
  const advanceResume = (message: IServerMessage): void => {
    const baseline = baselineRevision(message);
    resumeAfter = isGuestOpeningSnapshot(message)
      ? baseline
      : Math.max(
          resumeAfter,
          campaignEventFromMessage(message)?.sequence ?? -1,
          baseline,
        );
  };
  let installed: (() => number) | undefined;
  let closed = false;
  let reconnecting = false;
  // Set between a drop and the first frame the server answers a rejoin with.
  let rejoining = false;
  let refusedForGood = false;
  const guestDelivery = (): GuestDelivery =>
    receiver?.delivery() ?? 'unconfirmed';
  const deliveryListeners = new Set<(delivery: GuestDelivery) => void>();
  let toldDelivery: GuestDelivery | undefined;
  const tellDelivery = (): void => {
    const next = guestDelivery();
    if (next === toldDelivery) return;
    toldDelivery = next;
    [...deliveryListeners].forEach((listener) => listener(next));
  };
  const reconnectListeners = new Set<(reconnecting: boolean) => void>();
  const setReconnecting = (next: boolean): void => {
    if (reconnecting === next) return;
    reconnecting = next;
    [...reconnectListeners].forEach((listener) => listener(next));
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
  const sendEnvelope = (message: ICampaignClientMessage): void => {
    if (closed) return;
    const parsed = ClientMessageSchema.safeParse(message);
    if (!parsed.success) {
      emitError(new Error('Campaign sync frame failed local validation'));
      return;
    }
    if (socket.readyState !== 1) {
      pendingOutbound.push(parsed.data as ICampaignClientMessage);
      return;
    }
    sendParsedEnvelope(parsed.data as ICampaignClientMessage);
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
    sendHostIntent: (intent: CampaignHostCommand) => {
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
    hasGuestView: () => receiver?.hasView() ?? false,
    guestDelivery,
    onGuestDelivery: (handler) => {
      deliveryListeners.add(handler);
      handler(guestDelivery());
      return () => {
        deliveryListeners.delete(handler);
      };
    },
    installGuestViewApplier: (handler) => {
      // The seat owns this handler across route changes and socket replacements.
      // Another page can ask it to retry an outstanding view of the same seat.
      applyGuestView ??= handler;
      void receiver?.apply();
    },
    onFrame: (handler) => {
      listeners.add(handler);
      return () => {
        listeners.delete(handler);
      };
    },
    resumeFrom: (held) => {
      installed = held;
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
      reconnector.stop();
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
    let opened = false;
    let heardGuestEvent = false;
    const campaignId = options.expectedCampaignId;
    const guestViews =
      campaignId !== undefined
        ? new CampaignGuestViewReceiver(
            () =>
              !stale() &&
              !closed &&
              !refusedForGood &&
              current.readyState === 1 &&
              activeTransports.get(options.matchId) === transport,
            () => applyGuestView,
            (view, repeated) => {
              // Only the frame installed by the consumer can advance a rejoin.
              if (!repeated) {
                advanceResume(view);
                lastSeq = resumeAfter;
              }
              if (view.viewId)
                sendEnvelope({
                  kind: 'CampaignViewApplied',
                  viewId: view.viewId,
                  matchId: options.matchId,
                  campaignId,
                  playerId: options.playerId,
                  ts: nowIso(),
                });
              tellDelivery();
            },
          )
        : undefined;
    receiver = guestViews;
    tellDelivery();
    // What the end of this socket does: it closed, went silent or, `unsent`,
    // never opened, so that everything still waits to be sent on the next one.
    const lost = (unsent = false): void => {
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
        if (!unsent)
          emitError(new Error('Campaign connection lost; reconnecting'));
      }
      // An error listener may have closed the transport.
      if (!closed) reconnector.lost();
    };
    // Started at the socket's creation, so one that never opens is covered; it
    // is given up sooner. A silent socket's close() may not fire onclose for a
    // long time, so it is not waited for.
    const expectFrame = (startDeadline = startSilenceDeadline): void => {
      stopSilence();
      cancelSilence = startDeadline(() => {
        abandoned = true;
        current.close();
        lost(!opened);
      });
    };
    current.onopen = () => {
      if (stale() || closed) return;
      opened = true;
      // The server beats every socket, so silence from here on means it died.
      expectFrame();
      setReconnecting(false);
      startHeartbeat();
      const resume = installed?.() ?? resumeAfter;
      guestViews?.joined(resume >= 0);
      sendEnvelope({
        kind: 'CampaignJoin',
        matchId: options.matchId,
        ts: nowIso(),
        playerId: options.playerId,
        role: options.role,
        token: wireToken,
        roomCode: options.roomCode,
        ...(guestViews &&
          (options.guestViews || applyGuestView) && { guestViews: true }),
        ...(resume >= 0 ? { lastSeq: resume } : {}),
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
        if (campaignOpeningRefusal(message) || FINAL_REFUSALS.has(refusal))
          refusedForGood = true;
        if (ACCESS_ENDED_REFUSALS.has(refusal))
          setCoopAccessEnded(options.matchId, true);
        retryJoin = rejoining && RETRY_JOIN_REFUSALS.has(refusal);
      } else {
        rejoining = false;
        reconnector.stop();
      }
      const event = campaignEventFromMessage(message);
      if (
        options.role === 'guest' &&
        event &&
        !heardGuestEvent &&
        event.campaignId === campaignId &&
        message.matchId === options.matchId &&
        activeTransports.get(options.matchId) === transport
      ) {
        heardGuestEvent = true;
        if (
          message.kind === 'CampaignSnapshot' &&
          event.type === 'CampaignSnapshotPublished' &&
          event.sequence < 0 &&
          event.payload.matchId === options.matchId &&
          event.payload.state?.campaignId === campaignId &&
          !refusedForGood &&
          current.readyState === 1
        ) {
          guestOpenings.add(message);
          // A pending or refused join never displaces the tab's existing seat.
          const previous = joinedGuest;
          joinedGuest = transport;
          if (previous && previous.campaignId !== campaignId) previous.close();
        }
      }
      if ('viewId' in message && message.viewId !== undefined) {
        if (
          message.matchId !== options.matchId ||
          (message.kind !== 'CampaignForcesChanged' &&
            event?.campaignId !== campaignId)
        )
          return;
        const first = guestViews?.receive(message);
        tellDelivery();
        if (!first) return;
      } else {
        // Older servers do not wait for application receipts.
        advanceResume(message);
        guestViews?.heard(message);
        tellDelivery();
      }
      if (event) {
        if (!('viewId' in message && message.viewId))
          lastSeq = Math.max(lastSeq, event.sequence);
        // The server serves this player (again).
        setCoopAccessEnded(options.matchId, false);
      }
      listeners.forEach((handler) => handler(message));
      if (
        (message.kind === 'CampaignEvent' ||
          message.kind === 'CampaignSnapshot') &&
        !message.viewId &&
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
    expectFrame(startOpenDeadline);
  };
  const finish = (): void => {
    reconnector.stop();
    notifyClosed();
    releaseActiveTransport(transport);
  };
  const reconnector = createReconnector(() => {
    const previous = socket;
    // Open and rejoining: that try has worked.
    if (previous.readyState === 1) return;
    adoptRenewedBearer();
    // No socket while the bearer is expired: the server would refuse it.
    if (credentialExpired(wireToken)) {
      if (outOfCredential()) finish();
      else reconnector.lost();
      return;
    }
    try {
      socket = createSocket();
    } catch (error) {
      logger.warn('Campaign reconnect could not open a socket', error);
      reconnector.lost();
      return;
    }
    attach(socket);
    // One that was still connecting is given up.
    if (previous.readyState === 0) previous.close();
  });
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
  if (next) {
    activeTransports.set(matchId, next);
    trackCampaignGmAway(next);
  } else activeTransports.delete(matchId);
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
  if (joinedGuest === transport) joinedGuest = undefined;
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
    const Ctor = (
      globalThis as {
        WebSocket?: new (
          url: string,
          protocols?: string[],
        ) => ICampaignSyncWebSocket;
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

/** The log revision a baseline frame includes, or -1 for any other frame. */
function baselineRevision(message: IServerMessage): number {
  const event = campaignEventFromMessage(message);
  return event?.type === 'CampaignSnapshotPublished'
    ? ((event.payload as { revision?: number } | undefined)?.revision ?? -1)
    : -1;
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
  joinedGuest = undefined;
}
