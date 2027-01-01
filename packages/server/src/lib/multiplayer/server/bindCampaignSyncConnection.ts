import { isDeepStrictEqual } from 'node:util';

import type { ICampaignGrantLiveSource } from '@/lib/campaign/delivery/campaignGrantChannelSession';
import type { ICampaignGrantSigner } from '@/lib/campaign/grants/ICampaignGrantStore';
import type { CampaignArtifactUseReader } from '@/lib/interventions/GmCampaignArtifactUseDurable';
import type { ICampaignHostBatchDoors } from '@/lib/multiplayer/server/campaignHostDoors';
import type {
  CampaignHostCommand,
  CampaignIntentResult,
  ICampaignEvent,
} from '@/types/campaign/CampaignSync';
import type {
  GuestProposalResult,
  IGuestProposal,
} from '@/types/campaign/CoopCampaign';
import type {
  ICampaignClientMessage,
  IServerMessage,
} from '@/types/multiplayer/Protocol';

import { isCampaignNotOpened } from '@/lib/campaign/authority/campaignHealth';
import { campaignStreamRef } from '@/lib/campaign/authority/campaignLaunchHead';
import { reconcileCoopBattle } from '@/lib/campaign/coop/reconcileCoopBattle';
import { readDurableCampaignArtifactUse } from '@/lib/interventions/GmCampaignArtifactUseDurable';
import {
  participationConnectionRefusal,
  captureCampaignConnectionBaseline,
} from '@/lib/multiplayer/server/authorizeCampaignParticipation';
import { campaignEventWireFrame } from '@/lib/multiplayer/server/campaignEventWireFrame';
import { campaignNoticeHub } from '@/lib/multiplayer/server/campaignNotices';
import { savedCampaignStaysHome } from '@/lib/multiplayer/server/campaignParticipationFreshness';
import {
  formatCampaignProgressionRefusalReason,
  PROGRESSION_BLOCKED_BEHIND,
} from '@/lib/multiplayer/server/CampaignProgressionGate';
import { ServerMatchBroadcaster } from '@/lib/multiplayer/server/ServerMatchBroadcaster';
import { ServerMatchSocketLifecycle } from '@/lib/multiplayer/server/ServerMatchSocketLifecycle';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import {
  CAMPAIGN_STALE_HEAD,
  INVALID_CAMPAIGN_INTENT,
} from '@/types/campaign/CampaignSync';
import {
  assertKnownCampaignSyncFrameKind,
  ClientMessageSchema,
  isCampaignClientMessage,
  nowIso,
} from '@/types/multiplayer/Protocol';
import { logger as serverLogger } from '@/utils/logger';

import type {
  CampaignHostRegistry,
  ICampaignHostRegistryEntry,
} from './CampaignHostRegistry';
import type { IMatchSocket } from './ServerMatchSocketTypes';

import { createCampaignGrantChannelDepsFromSqlite } from './campaignGrantChannelDeps';
import {
  CampaignGuestViews,
  guestViewApplied,
  usesGuestViews,
} from './campaignGuestViews';
import { getCampaignHostRegistry } from './CampaignHostRegistry';
import {
  errorFrame,
  parseJsonPayload,
  send,
  typedCloser,
} from './campaignSocketFrames';
import { refusedWhileCampaignRebuilding } from './campaignSyncRebuildAdmission';
import { getDefaultMatchStore } from './getDefaultMatchStore';
import {
  handleCampaignGrantAck,
  type IBoundGrantSession,
} from './handleCampaignGrantAck';
import {
  handleCampaignGrantJoin,
  type ICampaignGrantChannelDeps,
} from './handleCampaignGrantJoin';
import {
  handleRoomCodeGuestJoin,
  roomCodeAdmitsGuest,
} from './handleRoomCodeGuestJoin';
import { getMatchHostRegistry } from './MatchHostRegistry';

export interface IWireCampaignSocket extends IMatchSocket {
  on(event: 'message', listener: (data: unknown) => void): this;
  on(event: 'close' | 'error', listener: () => void): this;
}

export interface ICampaignHostRegistryLike {
  get(matchId: string | undefined): ICampaignHostRegistryEntry | null;
  getOrCreate?(
    matchId: string | undefined,
  ): Promise<ICampaignHostRegistryEntry | null>;
  hasEnded?(matchId: string): Promise<boolean>;
}

/** What the socket layer may ask of the seat store, and nothing else of it. */
export interface ICampaignSessionMembershipPort {
  readonly isActive: (
    campaignId: string,
    sessionId: string,
    participantId: string,
  ) => boolean;
  readonly isRevoked: (
    campaignId: string,
    sessionId: string,
    participantId: string,
  ) => boolean;
  readonly bind: (input: {
    readonly campaignId: string;
    readonly sessionId: string;
    readonly participantId: string;
    readonly seat: 'gm' | 'player';
  }) => ICampaignSeatBindOutcome;
  /** Idempotent durable revocation applied from a committed audit event. */
  readonly revoke: (input: {
    readonly campaignId: string;
    readonly sessionId: string;
    readonly participantId: string;
    readonly revokedAt: string;
  }) => boolean;
}

/** The seat store's answer, narrowed to what this layer acts on. */
export interface ICampaignSeatBindOutcome {
  readonly kind:
    | 'bound'
    | 'already-bound'
    | 'gm-seat-taken'
    | 'tactical-seats-full'
    | 'revoked';
}

export interface IBindCampaignSyncConnectionDeps {
  socket: IWireCampaignSocket;
  matchId: string;
  verifiedPlayerId: string;
  registry?:
    | Pick<CampaignHostRegistry, 'get' | 'getOrCreate' | 'hasEnded'>
    | ICampaignHostRegistryLike;
  logger?: Pick<Console, 'error' | 'warn' | 'log'>;
  /**
   * Grant-channel projection/auth deps. Omitted sockets still accept
   * room-code CampaignJoin. A CampaignGrantJoin without a working
   * store closes as infrastructure, not as an auth refusal.
   */
  grantChannel?: ICampaignGrantChannelDeps | null;
  /**
   * Live wakeup for grant sockets. Defaults to the campaign host's
   * post-append subscriber set so fan-out cannot precede durable write.
   */
  grantLiveSource?: ICampaignGrantLiveSource;
  /**
   * Durable session membership. Present in production; a socket bound
   * WITHOUT it decides admission from the room code alone.
   */
  membership?: ICampaignSessionMembershipPort | null;
  /**
   * Issuer pinned on auto-issued room-code grants. Omitted joins mint
   * a process-local keypair once.
   */
  roomCodeGrantIssuer?: ICampaignGrantSigner;
  /**
   * Later-use consult for ReconcileBattle. Absent means the durable reader,
   * bound here: a module the browser imports may not load SQLite.
   */
  artifactUse?: CampaignArtifactUseReader;
}

export interface IBoundCampaignSyncConnection {
  entry: ICampaignHostRegistryEntry;
}

const SESSION_ENDED = {
  code: 'CAMPAIGN_SESSION_ENDED',
  reason: 'host-ended-session',
} as const;
const UNKNOWN_CAMPAIGN_MATCH = {
  code: 'UNKNOWN_MATCH',
  reason: 'unknown-campaign-match',
} as const;

// This binder's Error frames carry the reason as given.
const closeWithTypedError = typedCloser(errorFrame);
/** Settles once every join sent on the socket so far has been answered. */
const joinsBySocket = new WeakMap<object, Promise<unknown>>();
/** An earlier join still being answered attaches later than a newer one. */
const trackJoin = (socket: object, join: Promise<void>): void => {
  joinsBySocket.set(socket, Promise.all([joinsBySocket.get(socket), join]));
};
const socketsByMatch = new Map<string, Set<IWireCampaignSocket>>();
const timeoutOutcomeArmed = new WeakSet<ICampaignHostRegistryEntry>();
/** How each guest proposal stands, by id, for its own player to ask again. */
const askedProposals = new WeakMap<
  ICampaignHostRegistryEntry,
  Map<
    string,
    { playerId: string; proposal: unknown; result: GuestProposalResult }
  >
>();
const takenOverRemovalsArmed = new WeakSet<ICampaignHostRegistryEntry>();
const campaignSocketLifecycles = new WeakMap<
  ICampaignHostRegistryEntry,
  {
    readonly lifecycle: ServerMatchSocketLifecycle;
    readonly broadcaster: ServerMatchBroadcaster;
  }
>();
/**
 * What each entry's heal pass has read of its log: the next unread sequence
 * and every ParticipantRemoved event read so far.
 */
const healedLogs = new WeakMap<
  ICampaignHostRegistryEntry,
  { nextSequence: number; readonly removals: ICampaignEvent[] }
>();

/**
 * Campaign sockets use the match socket lifecycle. Campaign-specific
 * presence remains the binder's responsibility: a liveness reap closes the
 * socket, then invokes the existing GM/guest cleanup handlers.
 */
function campaignSocketLifecycle(
  entry: ICampaignHostRegistryEntry,
  matchId: string,
) {
  const existing = campaignSocketLifecycles.get(entry);
  if (existing) return existing;

  const broadcaster = new ServerMatchBroadcaster();
  const pair = {
    broadcaster,
    lifecycle: new ServerMatchSocketLifecycle({
      matchId,
      broadcaster,
      onLastSocketDropped: () => undefined,
    }),
  };
  campaignSocketLifecycles.set(entry, pair);
  return pair;
}

export async function bindCampaignSyncConnection({
  socket,
  matchId,
  verifiedPlayerId,
  registry = getCampaignHostRegistry(),
  logger = console,
  grantChannel,
  grantLiveSource,
  roomCodeGrantIssuer,
  membership,
  artifactUse,
}: IBindCampaignSyncConnectionDeps): Promise<IBoundCampaignSyncConnection | null> {
  const find = async () =>
    registry.getOrCreate
      ? registry.getOrCreate(matchId)
      : registry.get(matchId);
  let entry: ICampaignHostRegistryEntry | null;
  try {
    entry = await find();
    // A settlement may release an unattended host between lookup and attach.
    // Retry once. A second closed host cannot notify this socket of its end.
    if (entry?.host.isClosed()) entry = await find();
  } catch (error) {
    if (!isCampaignNotOpened(error)) throw error;
    closeWithTypedError({
      socket,
      matchId,
      code: 'MATCH_QUARANTINED',
      reason: error.message,
      cleanup: () => undefined,
    });
    return null;
  }
  if (!entry || entry.host.isClosed()) {
    const ended = (await registry.hasEnded?.(matchId)) ?? false;
    closeWithTypedError({
      socket,
      matchId,
      ...(ended ? SESSION_ENDED : UNKNOWN_CAMPAIGN_MATCH),
      cleanup: () => undefined,
    });
    return null;
  }

  armTimeoutOutcomeBroadcast(entry, matchId);
  if (membership) armTakenOverRemovals(entry, membership);

  const cleanupFns = new Set<() => void>();
  /**
   * Grants THIS socket authenticated, keyed by grantId. Per-socket on
   * purpose: an acknowledgement may only move a cursor the connection
   * proved a token for, so one authenticated client cannot advance
   * another participant's place in the stream by naming their grant.
   */
  const boundGrants = new Map<string, IBoundGrantSession>();
  const pendingGrantJoins = new Map<string, symbol>();
  const connectionChannel = connectionGrantChannel(grantChannel);
  const cleanup = (): void => {
    cleanupFns.forEach((fn) => fn());
    cleanupFns.clear();
    boundGrants.clear();
    pendingGrantJoins.clear();
    const sockets = socketsByMatch.get(matchId);
    sockets?.delete(socket);
    if (sockets?.size === 0) socketsByMatch.delete(matchId);
  };
  const { lifecycle } = campaignSocketLifecycle(entry, matchId);
  lifecycle.attach(socket, verifiedPlayerId);
  cleanupFns.add(() => lifecycle.detach(socket));
  cleanupFns.add(entry.connect());
  cleanupFns.add(
    entry.subscribeEnded((refusal) =>
      closeWithTypedError({
        socket,
        matchId,
        cleanup,
        ...(refusal
          ? { code: 'MATCH_QUARANTINED', reason: refusal }
          : SESSION_ENDED),
      }),
    ),
  );

  socket.on('message', (data) => {
    void handleInbound({
      data,
      socket,
      lifecycle,
      entry,
      matchId,
      verifiedPlayerId,
      cleanup,
      cleanupFns,
      boundGrants,
      pendingGrantJoins,
      logger,
      grantChannel: connectionChannel,
      grantLiveSource,
      roomCodeGrantIssuer,
      membership,
      artifactUse,
    });
  });
  // A join still being answered registers its live attach after this runs,
  // so the socket is cleaned up again once that join has settled.
  const gone = (): void => {
    cleanup();
    void joinsBySocket.get(socket)?.then(cleanup);
  };
  socket.on('close', gone);
  socket.on('error', gone);

  return { entry };
}

interface IHandleInboundDeps {
  data: unknown;
  socket: IWireCampaignSocket;
  lifecycle: ServerMatchSocketLifecycle;
  entry: ICampaignHostRegistryEntry;
  matchId: string;
  verifiedPlayerId: string;
  cleanup: () => void;
  cleanupFns: Set<() => void>;
  boundGrants: Map<string, IBoundGrantSession>;
  pendingGrantJoins: Map<string, symbol>;
  logger: Pick<Console, 'error' | 'warn' | 'log'>;
  grantChannel: () => ICampaignGrantChannelDeps | null;
  grantLiveSource?: ICampaignGrantLiveSource;
  roomCodeGrantIssuer?: ICampaignGrantSigner;
  membership?: ICampaignSessionMembershipPort | null;
  artifactUse?: CampaignArtifactUseReader;
}

async function handleInbound({
  data,
  socket,
  lifecycle,
  entry,
  matchId,
  verifiedPlayerId,
  cleanup,
  cleanupFns,
  boundGrants,
  pendingGrantJoins,
  logger,
  grantChannel,
  grantLiveSource,
  roomCodeGrantIssuer,
  membership,
  artifactUse,
}: IHandleInboundDeps): Promise<void> {
  // Keep the campaign path aligned with the match binder: any inbound
  // frame refreshes the connection before it reaches intent dispatch.
  lifecycle.noteInbound(socket);

  const parsedJson = parseJsonPayload(data);
  if (!parsedJson.ok) {
    logger.warn(
      `[campaign-sync] bad envelope matchId=${matchId} reason=${parsedJson.reason}`,
    );
    send(socket, errorFrame(matchId, 'BAD_ENVELOPE', parsedJson.reason));
    return;
  }

  try {
    const kind = readKind(parsedJson.value);
    if (typeof kind === 'string' && kind.startsWith('Campaign')) {
      assertKnownCampaignSyncFrameKind(kind);
    }
  } catch (error) {
    logger.warn(`[campaign-sync] unknown frame kind matchId=${matchId}`);
    send(
      socket,
      errorFrame(
        matchId,
        'BAD_ENVELOPE',
        error instanceof Error ? error.message : 'unknown-campaign-kind',
      ),
    );
    return;
  }

  const parsedEnvelope = ClientMessageSchema.safeParse(parsedJson.value);
  if (!parsedEnvelope.success) {
    logger.warn(`[campaign-sync] malformed envelope matchId=${matchId}`);
    send(socket, errorFrame(matchId, 'BAD_ENVELOPE', 'malformed-envelope'));
    return;
  }

  const envelope = parsedEnvelope.data;
  if (!isCampaignClientMessage(envelope)) {
    send(socket, errorFrame(matchId, 'BAD_ENVELOPE', 'not-campaign-sync'));
    return;
  }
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
  if (envelope.kind === 'Heartbeat') {
    // Protocol plumbing only. The lifecycle recorded the inbound frame
    // above and sends the matching server heartbeat on its normal cadence.
    return;
  }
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

  let joinSettled = (): void => undefined;
  if (envelope.kind === 'CampaignJoin') {
    trackJoin(
      socket,
      new Promise((resolve) => {
        joinSettled = resolve;
      }),
    );
  }
  // A page sends its opening pick or a proposal right behind its join, and
  // only a settled join has seated the player.
  if (
    envelope.kind === 'CampaignParticipation' ||
    envelope.kind === 'CampaignProposal'
  )
    await joinsBySocket.get(socket);

  try {
    if (
      membership &&
      (envelope.kind === 'CampaignJoin' ||
        envelope.kind === 'CampaignHostIntent')
    ) {
      await healCommittedParticipantRemovals(entry, membership).catch(
        (error: unknown) => {
          // An order is answered from the same log once it can be read. The
          // next frame heals.
          if (
            envelope.kind !== 'CampaignHostIntent' ||
            !entry.host.isCatchingUp()
          )
            throw error;
        },
      );
    }
    // A reconnect is still routed through CampaignJoin so it receives the
    // established non-closing membership-revoked refusal. A socket that was
    // already admitted is detached before it can issue any further frame.
    if (
      envelope.kind !== 'CampaignJoin' &&
      membership?.isRevoked(entry.campaignId, matchId, verifiedPlayerId)
    ) {
      closeWithTypedError({
        socket,
        matchId,
        cleanup,
        code: 'AUTH_REJECTED',
        reason: 'membership-revoked',
      });
      return;
    }
    await dispatchCampaignEnvelope({
      envelope,
      socket,
      entry,
      matchId,
      verifiedPlayerId,
      cleanup,
      cleanupFns,
      boundGrants,
      pendingGrantJoins,
      logger,
      grantChannel,
      grantLiveSource,
      roomCodeGrantIssuer,
      membership,
      artifactUse,
    });
  } catch (error) {
    logger.error('[campaign-sync] dispatch failed', error);
    closeWithTypedError({
      socket,
      matchId,
      cleanup,
      code: 'INTERNAL_ERROR',
      reason: 'dispatch-failed',
    });
  } finally {
    joinSettled();
  }
}

type IDispatchCampaignEnvelopeDeps = Omit<
  IHandleInboundDeps,
  'data' | 'lifecycle'
> & { envelope: Exclude<ICampaignClientMessage, { kind: 'Heartbeat' }> };

async function dispatchCampaignEnvelope({
  envelope,
  socket,
  entry,
  matchId,
  verifiedPlayerId,
  cleanup,
  cleanupFns,
  boundGrants,
  pendingGrantJoins,
  logger,
  grantChannel,
  grantLiveSource,
  roomCodeGrantIssuer,
  membership,
  artifactUse,
}: IDispatchCampaignEnvelopeDeps): Promise<void> {
  // Knowing the match id is not a seat: only an admitted member proposes.
  const refusedWithoutSeat = (correlationId?: string): boolean => {
    if (!membership) return false;
    const seat = [entry.campaignId, matchId, verifiedPlayerId] as const;
    const reason = membership.isRevoked(...seat)
      ? 'membership-revoked'
      : envelope.kind === 'CampaignProposal' && !membership.isActive(...seat)
        ? 'campaign-not-a-member'
        : null;
    if (reason === null) return false;
    send(socket, errorFrame(matchId, 'AUTH_REJECTED', reason, correlationId));
    return true;
  };
  // Asked before a command is handled, and again under the host's lock that
  // commits it: all of this can change in the queue. A paused session answers
  // before a rebuilding one.
  const refusedNow = (correlationId?: string): boolean =>
    refusedWithoutSeat(correlationId) ||
    refusedWhilePaused(entry, socket, matchId, correlationId) ||
    refusedWhileCampaignRebuilding(
      entry.campaignId,
      matchId,
      (message) => send(socket, message),
      correlationId,
    );
  switch (envelope.kind) {
    case 'CampaignJoin':
      await handleCampaignJoin({
        envelope,
        socket,
        entry,
        matchId,
        verifiedPlayerId,
        cleanup,
        cleanupFns,
        grantChannel,
        roomCodeGrantIssuer,
        membership,
      });
      return;
    case 'CampaignGrantJoin': {
      const join = Symbol();
      pendingGrantJoins.set(envelope.grantId, join);
      const isCurrent = () => pendingGrantJoins.get(envelope.grantId) === join;
      try {
        await handleCampaignGrantJoin({
          isCurrent,
          membershipRevoked: () =>
            membership?.isRevoked(
              entry.campaignId,
              matchId,
              verifiedPlayerId,
            ) ?? false,
          envelope,
          entry,
          matchId,
          verifiedPlayerId,
          cleanupFns,
          grantChannel: grantChannel(),
          liveSource: grantLiveSource ?? hostAppendLiveSource(entry),
          send: (message) => send(socket, message),
          closeTyped: (code, reason) =>
            closeWithTypedError({
              socket,
              matchId,
              cleanup,
              code,
              reason,
            }),
          onBound: (grantId, session) => {
            boundGrants.get(grantId)?.delivery.stop();
            boundGrants.set(grantId, session);
          },
        });
      } finally {
        if (isCurrent()) pendingGrantJoins.delete(envelope.grantId);
      }
      return;
    }
    case 'CampaignGrantAck': {
      const channel = grantChannel();
      const database = channel?.database;
      if (database === undefined) return;
      // Deliberately no reply frame and no close on refusal: a rejected
      // cursor claim is a bookkeeping disagreement, and dropping the
      // socket over one would turn it into a reconnect storm.
      await handleCampaignGrantAck({
        envelope,
        boundGrants,
        projectDeps: channel?.projectDeps,
        database,
        nowIso: () => channel?.nowIso() ?? nowIso(),
        logger,
      });
      return;
    }
    case 'CampaignProposal': {
      const proposalId =
        readStringField(envelope.proposal, 'proposalId') ?? undefined;
      // Names the proposal, so the guest's page can send it again when the
      // game master is back. Refused before dispatch so that a proposal cannot
      // commit into a rebuilding stream. A repeated one commits nothing.
      if (
        refusedWithoutSeat(proposalId) ||
        answeredAgain(envelope, socket, entry) ||
        refusedNow(proposalId)
      ) {
        return;
      }
      await handleCampaignProposal({
        envelope,
        socket,
        entry,
        matchId,
        refusedNow,
      });
      return;
    }
    case 'CampaignDecision':
      if (refusedNow(envelope.proposalId)) return;
      await handleCampaignDecision({
        envelope,
        socket,
        entry,
        matchId,
        membership,
        refusedNow,
      });
      return;
    case 'CampaignHostIntent':
      if (refusedNow(envelope.intent.intentId)) return;
      await handleCampaignHostIntent({
        envelope,
        socket,
        entry,
        matchId,
        cleanupFns,
        membership,
        artifactUse,
        refusedNow,
      });
      return;
    case 'CampaignParticipation':
      await handleCampaignParticipation({
        envelope,
        socket,
        entry,
        matchId,
        verifiedPlayerId,
        membership,
      });
      return;
    case 'CampaignViewApplied': {
      if (envelope.campaignId !== entry.campaignId) return;
      // Only the outstanding frame supplies its revision. A matching bare
      // record notice releases a wait without advancing the event cursor.
      const sequence = guestViewApplied(socket, envelope.viewId);
      if (sequence !== undefined)
        entry.syncSession.noteGuestViewApplied(verifiedPlayerId, sequence);
      return;
    }
    case 'CampaignAck':
      if (usesGuestViews(socket)) return;
      // envelope.playerId is the verified principal: handleInbound
      // already closed the socket on player-mismatch.
      entry.syncSession.noteParticipantAcknowledged(
        envelope.playerId,
        envelope.revision,
      );
      return;
    default: {
      const exhaustive: never = envelope;
      void exhaustive;
    }
  }
}

/**
 * Refuses a state-changing command while the session is paused for GM loss.
 * Only the three mutating kinds call this: joining and receipts stay open, so
 * that a participant and the game master can return.
 */
function refusedWhilePaused(
  entry: ICampaignHostRegistryEntry,
  socket: IWireCampaignSocket,
  matchId: string,
  correlationId?: string,
): boolean {
  if (!entry.syncSession.isPaused()) return false;
  send(
    socket,
    errorFrame(
      matchId,
      'MATCH_PAUSED',
      'campaign-paused-gm-absent',
      correlationId,
    ),
  );
  return true;
}

/** Answers a sender without a seat, or while the session takes no command. */
type RefusedNow = (correlationId?: string) => boolean;

function pendingProposal(
  entry: ICampaignHostRegistryEntry,
  proposalId: string,
): IGuestProposal | undefined {
  return entry.arbiter
    .getPendingProposals()
    .find((row) => row.proposal.proposalId === proposalId)?.proposal;
}

/** How an order commits whose player has lost their seat: it does not. */
const rejectUnseated = async (): Promise<CampaignIntentResult> => ({
  ok: false,
  code: INVALID_CAMPAIGN_INTENT,
  reason: 'not-a-participant',
});

function readProposalIntentKind(proposal: unknown): string | null {
  if (typeof proposal !== 'object' || proposal === null) return null;
  const intent = Reflect.get(proposal, 'intent');
  if (typeof intent !== 'object' || intent === null) return null;
  const kind = Reflect.get(intent, 'kind');
  return typeof kind === 'string' && kind.length > 0 ? kind : null;
}

/**
 * Refuses AdvanceDay when the N+1 gate is closed. Sends
 * CAMPAIGN_NOT_CONVERGED on the same Error frame for every reason
 * (behind, correction-pending, unverified artifacts, inactive branch);
 * returns true when the commit must not happen. Progression only -
 * other intent kinds are deliberately never gated, so delivery
 * to healthy clients keeps flowing while someone lags. A behind verdict
 * first waits for acknowledgements already in flight
 * (`evaluateProgression`, shared with the guarded door), unless `atOnce`: for
 * a duplicate the arbiter answers without committing, and under the host's
 * lock, where a wait would hold up every other command. A host command that
 * already committed never comes here: its replay progresses nothing.
 *
 * Every day is judged twice: here with the wait, and at once under the lock
 * that commits it, because what this proved can change in the queue.
 */
async function refuseUnconvergedProgression(
  entry: ICampaignHostRegistryEntry,
  socket: IWireCampaignSocket,
  matchId: string,
  correlationId: string | undefined,
  atOnce = false,
): Promise<boolean> {
  const gate = await entry.syncSession.evaluateProgression(
    entry.syncSession.evaluateScenarioLaunch,
    (verdict) =>
      !verdict.ok && verdict.reason === PROGRESSION_BLOCKED_BEHIND
        ? verdict.behind.map((row) => row.participantId)
        : null,
    atOnce,
  );
  if (gate.ok) return false;
  send(
    socket,
    errorFrame(
      matchId,
      'CAMPAIGN_NOT_CONVERGED',
      formatCampaignProgressionRefusalReason(gate),
      correlationId,
    ),
  );
  return true;
}

/** What the log says about an order whose own save gave no answer. */
const ORDER_NOT_SAVED: CampaignIntentResult = {
  ok: false,
  code: INVALID_CAMPAIGN_INTENT,
  reason: 'not-saved',
};

/**
 * Whether the host has read its log again: false when it stopped trying, null
 * when the sender left first, who is not answered any more.
 */
const hostCaughtUp = (
  entry: ICampaignHostRegistryEntry,
  socket: IWireCampaignSocket,
  cleanupFns: Set<() => void>,
): Promise<boolean | null> =>
  new Promise((resolve) => {
    if (socket.readyState !== 1) {
      resolve(null);
      return;
    }
    const stop = entry.host.onceCaughtUp((caughtUp) => {
      cleanupFns.delete(left);
      resolve(caughtUp);
    });
    const left = (): void => {
      stop?.();
      resolve(null);
    };
    if (stop) cleanupFns.add(left);
    else resolve(false);
  });

/**
 * Commits the game master's order and gives its answer, or null when the
 * sender has had one or left. A save that threw may have worked, so the log
 * decides, never the error; while it cannot be read nobody is told anything,
 * because the page takes every refusal as final and would order again under a
 * new id. See `campaignProposalLifecycle.RULES.md`. Any other failure throws.
 */
async function commitAnsweredOrder({
  entry,
  socket,
  matchId,
  intent,
  membership,
  cleanupFns,
  refused,
}: {
  entry: ICampaignHostRegistryEntry;
  socket: IWireCampaignSocket;
  matchId: string;
  intent: CampaignHostCommand;
  membership?: ICampaignSessionMembershipPort | null;
  cleanupFns: Set<() => void>;
  refused: (atOnce: boolean) => Promise<boolean>;
}): Promise<CampaignIntentResult | null> {
  /** Under the host's lock. Throws while the log cannot be read. */
  const readBack = async (): Promise<CampaignIntentResult> => {
    const saved = await entry.host.committedAnswer(intent);
    if (saved?.ok)
      applyCommittedParticipantRemovals(entry, saved.events, membership);
    return saved ?? ORDER_NOT_SAVED;
  };
  let saveThrew = false;
  try {
    if (await refused(false)) return null;
    return await entry.host.runBatchExclusive(async (doors) => {
      if (await refused(true)) return null;
      try {
        return await commitUnderLock(entry, doors, intent, membership);
      } catch (error) {
        // The lock opened on a log that was read. What is unheard now came up
        // during this order, and may be the order itself.
        if (!entry.host.isCatchingUp()) throw error;
        saveThrew = true;
        serverLogger.error(
          `[campaign-sync] an order failed, asking the log matchId=${matchId}`,
          error,
        );
        return readBack();
      }
    });
  } catch (error) {
    if (!saveThrew && !entry.host.isCatchingUp()) throw error;
    serverLogger.warn(
      `[campaign-sync] an order waits for the log matchId=${matchId}`,
      error,
    );
  }
  const caughtUp = await hostCaughtUp(entry, socket, cleanupFns);
  if (caughtUp === null) return null;
  if (caughtUp) {
    try {
      return await entry.host.runBatchExclusive(readBack);
    } catch (error) {
      serverLogger.error(
        `[campaign-sync] an order stays unconfirmed matchId=${matchId}`,
        error,
      );
    }
  }
  send(
    socket,
    errorFrame(
      matchId,
      'STORE_FAILURE',
      'order-save-unconfirmed',
      intent.intentId,
    ),
  );
  return null;
}

async function handleCampaignHostIntent({
  envelope,
  socket,
  entry,
  matchId,
  cleanupFns,
  membership,
  artifactUse,
  refusedNow,
}: {
  envelope: Extract<ICampaignClientMessage, { kind: 'CampaignHostIntent' }>;
  socket: IWireCampaignSocket;
  entry: ICampaignHostRegistryEntry;
  matchId: string;
  cleanupFns: Set<() => void>;
  membership?: ICampaignSessionMembershipPort | null;
  artifactUse?: CampaignArtifactUseReader;
  refusedNow: RefusedNow;
}): Promise<void> {
  if (envelope.playerId !== entry.hostPlayerId) {
    send(
      socket,
      errorFrame(
        matchId,
        'AUTH_REJECTED',
        'campaign-host-intent-requires-host',
        envelope.intent.intentId,
      ),
    );
    return;
  }

  if (envelope.intent.kind === 'SetHouseRules') {
    const { intent, playerId } = envelope;
    try {
      const { sharedCampaignRules, SharedRulesForbidden } =
        await import('@/lib/campaign/authority/sharedCampaignRules');
      if (intent.campaignId !== entry.campaignId)
        throw new SharedRulesForbidden();
      await sharedCampaignRules(entry, playerId, {
        kind: intent.kind,
        commandId: intent.intentId,
        ...intent.payload,
      });
    } catch (error) {
      serverLogger.error(
        `[campaign-sync] battle rules change failed matchId=${matchId} campaignId=${entry.campaignId}`,
        error,
      );
      send(
        socket,
        errorFrame(
          matchId,
          'INVALID_INTENT',
          'campaign-rules-review-required',
          intent.intentId,
        ),
      );
    }
    return;
  }
  const { intent } = envelope;
  if (intent.kind === 'ReconcileBattle') {
    const battleMatchId = intent.payload.matchId;
    // Salvage's artifactId is the combat matchId. Asked before the outcome is
    // applied or recorded, so a stale battle writes nothing, and again under
    // the lock: it can be sealed while the result waits.
    const refusedAsSealed = (): boolean => {
      const refused = (artifactUse ?? readDurableCampaignArtifactUse)(
        campaignStreamRef(entry.campaignId),
        { artifactKind: 'salvage', artifactId: battleMatchId },
      );
      if (refused === null) return false;
      send(socket, {
        ...errorFrame(
          matchId,
          'INVALID_INTENT',
          'invalidated-artifact',
          intent.intentId,
        ),
        artifactKind: refused.artifactKind,
        artifactId: refused.artifactId,
        branchId: refused.branchId,
        revision: refused.revision,
      });
      return true;
    };
    if (refusedAsSealed()) return;
    // Only the sender is asked: what the server resolved itself it may still
    // record on a host that has closed.
    const refusedAsClosed = (): boolean => {
      if (!entry.host.isClosed()) return false;
      send(
        socket,
        errorFrame(
          matchId,
          'INVALID_INTENT',
          'session-closed',
          intent.intentId,
        ),
      );
      return true;
    };
    if (entry.hasReconciledBattle(battleMatchId)) {
      return;
    }
    // Recorded BEFORE the first await: `emit` is synchronous, so a duplicate
    // frame's handler starts while this one is suspended on the walk. Salvage
    // and roster carry no identity, so a second walk would commit them again.
    entry.recordReconciledBattle(battleMatchId);

    // Cleared whenever the walk does not succeed. A THROW counts too: without
    // this wrap the record would outlive the attempt and a reconnect retry
    // would be swallowed.
    let walkSucceeded = false;
    let refusedInTurn = false;
    try {
      const result = await reconcileCoopBattle(
        entry.host,
        intent.payload,
        () =>
          (refusedInTurn =
            refusedNow(intent.intentId) ||
            refusedAsClosed() ||
            refusedAsSealed()),
      );
      // The sender has had their answer, and may send the result again.
      if (refusedInTurn) return;
      if (!result.ok) {
        send(
          socket,
          errorFrame(
            matchId,
            'INVALID_INTENT',
            result.error ?? 'battle-reconciliation-failed',
            intent.intentId,
          ),
        );
        return;
      }
      walkSucceeded = true;
    } finally {
      if (!walkSucceeded) {
        entry.clearReconciledBattle(battleMatchId);
      }
    }
    return;
  }

  const dayRefused = async (atOnce: boolean): Promise<boolean> =>
    intent.kind === 'AdvanceDay' &&
    !(await entry.host.hasCommittedIntent(intent)) &&
    refuseUnconvergedProgression(
      entry,
      socket,
      matchId,
      intent.intentId,
      atOnce,
    );
  const result = await commitAnsweredOrder({
    entry,
    socket,
    matchId,
    intent,
    membership,
    cleanupFns,
    refused: (atOnce) =>
      atOnce && refusedNow(intent.intentId)
        ? Promise.resolve(true)
        : dayRefused(atOnce),
  });
  if (result === null) return;
  if (result.ok) {
    // The sender's own answer, for a fresh commit and for a replay of one
    // alike: the broadcast event names no intent, and a replay has none.
    send(socket, {
      kind: 'IntentAck',
      matchId,
      ts: nowIso(),
      intentId: intent.intentId,
    });
  }
  if (!result.ok) {
    // A stale head is neither fatal nor the client's fault, so it keeps
    // its own code AND carries the head and the recovery action onto the
    // wire. Reporting it as INVALID_INTENT would compile - both arms have
    // a `reason` - and would tell the client its command was bad when the
    // command was fine.
    send(
      socket,
      result.code === CAMPAIGN_STALE_HEAD
        ? {
            ...errorFrame(
              matchId,
              'CAMPAIGN_STALE_HEAD',
              result.reason,
              intent.intentId,
            ),
            conflictHead: result.head,
            recoveryAction: result.recoveryAction,
          }
        : errorFrame(matchId, 'INVALID_INTENT', result.reason, intent.intentId),
    );
  }
}

/**
 * Commits a command as the host and applies the player removals in it: its
 * committed batch is already in hand, so the audit event, seat revoke and
 * retained-set removal complete as one operation without rescanning the
 * journal. All of it is under the host's lock, so whatever waited behind a
 * removal finds the seat gone.
 */
export const commitCampaignHostIntent = (
  entry: ICampaignHostRegistryEntry,
  intent: CampaignHostCommand,
  membership?: ICampaignSessionMembershipPort | null,
): Promise<CampaignIntentResult> =>
  entry.host.runBatchExclusive((doors) =>
    commitUnderLock(entry, doors, intent, membership),
  );

/** `commitCampaignHostIntent` for a caller that holds the host's lock. */
async function commitUnderLock(
  entry: ICampaignHostRegistryEntry,
  { applyHostIntent }: ICampaignHostBatchDoors,
  intent: CampaignHostCommand,
  membership?: ICampaignSessionMembershipPort | null,
): Promise<CampaignIntentResult> {
  const result = await applyHostIntent(intent);
  if (result.ok)
    applyCommittedParticipantRemovals(entry, result.events, membership);
  return result;
}

/**
 * Reconcile durable seats and the live convergence set from committed removal
 * events. The journal append happens before this side effect because the
 * campaign event batch and session-participant table do not share a SQLite
 * transaction. If a process dies after append and before revoke, every later
 * authenticated frame re-runs this idempotent pass before admission or command
 * handling, so the committed audit record heals the durable seat.
 *
 * Reads only the events after those this entry's passes already read (the
 * whole log on its first pass), keeps each removal it reads, and re-applies
 * every kept removal on every pass, so a removal read by an earlier pass
 * whose revoke failed is still healed.
 */
async function healCommittedParticipantRemovals(
  entry: ICampaignHostRegistryEntry,
  membership?: ICampaignSessionMembershipPort | null,
): Promise<void> {
  const healed = healedLogs.get(entry) ?? { nextSequence: 0, removals: [] };
  healedLogs.set(entry, healed);
  const events = await entry.host
    .getEventLog()
    .getCampaignEvents(healed.nextSequence);
  for (const event of events) {
    // A pass that overlapped this one across the await may have kept it.
    if (event.sequence < healed.nextSequence) continue;
    healed.nextSequence = event.sequence + 1;
    if (event.type === 'ParticipantRemoved') healed.removals.push(event);
  }
  applyCommittedParticipantRemovals(entry, healed.removals, membership);
}

function applyCommittedParticipantRemovals(
  entry: ICampaignHostRegistryEntry,
  events: readonly ICampaignEvent[],
  membership?: ICampaignSessionMembershipPort | null,
  takenOver = false,
): void {
  for (const event of events) {
    if (event.type !== 'ParticipantRemoved') continue;
    const revokedNow = membership?.revoke({
      campaignId: entry.campaignId,
      sessionId: entry.matchId,
      participantId: event.payload.participantId,
      revokedAt: event.ts,
    });
    // Still seated: they were invited again after this removal.
    if (
      membership?.isActive(
        entry.campaignId,
        entry.matchId,
        event.payload.participantId,
      )
    )
      continue;
    entry.syncSession.applyCommittedParticipantRemoval(event);
    // Once per removal: a later healing pass revokes nothing. One taken over
    // is seen once, and the other process can have revoked the seat already.
    if (revokedNow || takenOver) {
      void revalidateSessionBattles(entry.matchId).catch((error: unknown) => {
        serverLogger.error('[campaign-sync] battle removal failed', error);
      });
    }
  }
}

/**
 * Apply the removals another writer saved before the players hear of anything
 * it saved: the seat goes, then the live delivery, then the removed player's
 * sockets, with the answer their next frame would get. Armed once per entry.
 */
function armTakenOverRemovals(
  entry: ICampaignHostRegistryEntry,
  membership: ICampaignSessionMembershipPort,
): void {
  if (takenOverRemovalsArmed.has(entry)) return;
  takenOverRemovalsArmed.add(entry);
  const { campaignId, matchId } = entry;
  entry.host.onTakeOver((events) => {
    if (!events.some((event) => event.type === 'ParticipantRemoved')) return;
    applyCommittedParticipantRemovals(entry, events, membership, true);
    const { lifecycle } = campaignSocketLifecycle(entry, matchId);
    for (const { socket, playerId } of lifecycle.attachedSockets()) {
      if (!membership.isRevoked(campaignId, matchId, playerId)) continue;
      closeWithTypedError({
        socket,
        matchId,
        code: 'AUTH_REJECTED',
        reason: 'membership-revoked',
        cleanup: () => lifecycle.detach(socket),
      });
    }
  });
}

/**
 * Close a removed participant out of the session's battles as well: their
 * socket is dropped there, so a teammate can take over their units.
 */
async function revalidateSessionBattles(sessionId: string): Promise<void> {
  const active = await getDefaultMatchStore().listMatches({ status: 'active' });
  for (const meta of active) {
    if (meta.coopMission?.sessionId !== sessionId) continue;
    await getMatchHostRegistry().get(meta.matchId)?.revalidateAttachedViewers();
  }
}

/** Everything one `CampaignJoin` is answered from. */
interface ICampaignJoinRequest {
  envelope: Extract<ICampaignClientMessage, { kind: 'CampaignJoin' }>;
  socket: IWireCampaignSocket;
  entry: ICampaignHostRegistryEntry;
  matchId: string;
  verifiedPlayerId: string;
  cleanup: () => void;
  cleanupFns: Set<() => void>;
  grantChannel: () => ICampaignGrantChannelDeps | null;
  roomCodeGrantIssuer?: ICampaignGrantSigner;
  membership?: ICampaignSessionMembershipPort | null;
}

/** Tells one player whether the game master is connected to the campaign. */
function sendGmPresence(
  socket: IWireCampaignSocket,
  matchId: string,
  away: boolean,
): void {
  const frame = { matchId, ts: nowIso() };
  send(
    socket,
    away
      ? {
          kind: 'MatchPaused',
          ...frame,
          reason: 'gm-absent',
          pendingSlots: [],
        }
      : { kind: 'MatchResumed', ...frame },
  );
}

/**
 * A member whom only the pause keeps out: says so and answers the same join
 * once the game master is back.
 */
function joinWhenGmReturns(join: ICampaignJoinRequest): void {
  const { entry, socket, matchId, cleanup, cleanupFns } = join;
  sendGmPresence(socket, matchId, true);
  const stop = entry.syncSession.onPauseChanged((paused) => {
    if (paused) return;
    stop();
    cleanupFns.delete(stop);
    trackJoin(
      socket,
      handleCampaignJoin(join).catch((error: unknown) => {
        serverLogger.error(
          `[campaign-sync] waiting join failed matchId=${matchId}`,
          error,
        );
        // As for a join that failed at once. The page connects again.
        closeWithTypedError({
          socket,
          matchId,
          cleanup,
          code: 'INTERNAL_ERROR',
          reason: 'dispatch-failed',
        });
      }),
    );
  });
  cleanupFns.add(stop);
}

async function handleCampaignJoin(join: ICampaignJoinRequest): Promise<void> {
  const {
    envelope,
    socket,
    entry,
    matchId,
    verifiedPlayerId,
    cleanup,
    cleanupFns,
    grantChannel,
    roomCodeGrantIssuer,
    membership,
  } = join;
  // Durable membership decides first: a REVOKED participant is refused even
  // holding a valid room code, and a returning member needs none.
  if (membership?.isRevoked(entry.campaignId, matchId, verifiedPlayerId)) {
    send(socket, errorFrame(matchId, 'AUTH_REJECTED', 'membership-revoked'));
    return;
  }

  // Registration happens on each ACCEPTED path below, never here: a guest
  // refused for the room code must not become a fan-out recipient.
  const role: 'host' | 'guest' =
    verifiedPlayerId === entry.hostPlayerId ? 'host' : 'guest';
  const views =
    envelope.guestViews === true
      ? new CampaignGuestViews(
          socket,
          verifiedPlayerId,
          () =>
            entry.syncSession.isParticipantAttached(verifiedPlayerId) &&
            (!membership ||
              (membership.isActive(
                entry.campaignId,
                matchId,
                verifiedPlayerId,
              ) &&
                !membership.isRevoked(
                  entry.campaignId,
                  matchId,
                  verifiedPlayerId,
                ))),
          envelope.lastSeq,
          role === 'host',
        )
      : undefined;
  if (views) cleanupFns.add(views.stop);
  const deliver = (message: IServerMessage): void => {
    if (views) views.offer(message);
    else send(socket, message);
  };
  const guestEvent = (event: ICampaignEvent): void =>
    deliver(campaignEventWireFrame(matchId, event));
  // Every accepted arm below ends here, so this is also where the socket
  // starts hearing the campaign's notices.
  const acknowledge = (): void => {
    captureCampaignConnectionBaseline(socket, {
      playerId: verifiedPlayerId,
      role,
      revision: entry.revision,
    });
    cleanupFns.add(
      admitNotices(
        entry,
        matchId,
        socket,
        verifiedPlayerId,
        deliver,
        membership,
      ),
    );
    // Nothing waits for the game master, whose window only owes itself.
    if (role === 'host') {
      views?.start();
      return;
    }
    if (views) {
      cleanupFns.add(
        entry.syncSession.trackGuestApplication(
          verifiedPlayerId,
          views.pending,
          views.stop,
        ),
      );
      // Bare record notices have no journal cursor. A resumed socket may
      // have missed one even when its visible event tail is empty.
      if (envelope.lastSeq !== undefined)
        views.offer({ kind: 'CampaignForcesChanged', matchId, ts: nowIso() });
      views.start();
    }
    sendGmPresence(socket, matchId, entry.syncSession.isPaused());
    cleanupFns.add(
      entry.syncSession.onPauseChanged((paused) =>
        sendGmPresence(socket, matchId, paused),
      ),
    );
  };
  if (role === 'host') {
    // Claim the gm seat BEFORE anything else happens. `role` compares the
    // verified principal to the registry's in-memory `hostPlayerId`, but
    // durable membership decides, and it answers `gm-seat-taken` when a
    // different identity holds the seat. Nothing may resume, attach, or
    // subscribe until the seat is ours.
    const gmSeat = membership?.bind({
      campaignId: entry.campaignId,
      sessionId: matchId,
      participantId: verifiedPlayerId,
      seat: 'gm',
    });
    if (gmSeat?.kind === 'gm-seat-taken') {
      send(
        socket,
        errorFrame(matchId, 'AUTH_REJECTED', 'campaign-gm-seat-taken'),
      );
      return;
    }
    // The GM is here. This resumes a session their previous connection
    // paused - and ONLY their own reconnection can, because `role` is
    // host precisely when the connection's VERIFIED principal matches
    // the registered host. A tactical player cannot reach this line.
    entry.syncSession.noteGmConnected();
    cleanupFns.add(() => {
      // ...and this is GM loss. The session pauses rather than
      // promoting anybody; authority waits for the same GM.
      entry.syncSession.noteGmDisconnected();
    });
    addSocketToMatch(matchId, socket);
    // The same session hydration and scoped live attach as every other arm.
    // The baseline names the match and its revision, the GM viewer admits
    // every scope, and the session does not retain the GM, so the launch gate
    // never waits on the authority itself. `joinMember` cannot refuse here:
    // the session opened at registration and `noteGmConnected` above cleared
    // any pause.
    const gmJoin = await entry.syncSession.joinMember(
      guestEvent,
      verifiedPlayerId,
      envelope.lastSeq,
    );
    if (!gmJoin.ok) {
      send(
        socket,
        errorFrame(matchId, 'INTERNAL_ERROR', 'campaign-session-unavailable'),
      );
      return;
    }
    cleanupFns.add(gmJoin.disconnect);
    sendPendingProposals(socket, matchId, entry.arbiter.getPendingProposals());
    const pendingUnsubscribe = entry.arbiter.subscribePending((pending) => {
      sendPendingProposals(socket, matchId, pending);
    });
    cleanupFns.add(pendingUnsubscribe);
    acknowledge();
    return;
  }

  if (
    membership?.isActive(entry.campaignId, matchId, verifiedPlayerId) === true
  ) {
    // Routed by MEMBERSHIP, not by the invite: an expired invite stops
    // newcomers, not the people already inside.
    const rejoin = await entry.syncSession.joinMember(
      guestEvent,
      verifiedPlayerId,
      envelope.lastSeq,
      !!views,
    );
    if (rejoin.ok) {
      addSocketToMatch(matchId, socket);
      cleanupFns.add(rejoin.disconnect);
      acknowledge();
      return;
    }
    // Fall through rather than fail: a durable member whose live session
    // cannot take them right now is not an authorization problem, and
    // the paths below report the real reason.
    if (
      entry.syncSession.isPaused() &&
      !roomCodeAdmitsGuest(entry, envelope.roomCode)
    ) {
      joinWhenGmReturns(join);
      return;
    }
  }

  const guestOutcome = await handleRoomCodeGuestJoin({
    envelope,
    entry,
    matchId,
    verifiedPlayerId,
    cleanupFns,
    grantChannel: grantChannel(),
    send: deliver,
    protectDelivery: (active) => {
      if (views) views.grantActive = active;
    },
    closeTyped: (code, reason) =>
      closeWithTypedError({
        socket,
        matchId,
        cleanup,
        code,
        reason,
      }),
    issuer: roomCodeGrantIssuer,
    membership,
  });
  if (guestOutcome === 'rejected') {
    return;
  }
  if (guestOutcome === 'served') {
    addSocketToMatch(matchId, socket);
    acknowledge();
    return;
  }

  // A newcomer must present the current invite. No fallback to
  // `entry.roomCode`: then anyone who knew the match id could join.
  // A durable member never reaches here.
  //
  // Seat before stream: a refused newcomer must never leave with the baseline
  // in hand. The store's bind transaction is the single authority on seat
  // count. A bound but unstreamed member is simply a durable member, whose
  // retry takes the membership path.
  if (!roomCodeAdmitsGuest(entry, envelope.roomCode)) {
    send(socket, errorFrame(matchId, 'UNKNOWN_MATCH', 'unknown-room-code'));
    return;
  }
  // The resync arm below is only reached when the grant route
  // fell back (for example an explicit unavailable adapter). It can
  // therefore be a never-bound newcomer even though the grant route
  // binds seats, so the durable seat is reserved before it streams.
  const seat = membership?.bind({
    campaignId: entry.campaignId,
    sessionId: matchId,
    participantId: verifiedPlayerId,
    seat: 'player',
  });
  if (seat?.kind === 'tactical-seats-full') {
    send(
      socket,
      errorFrame(matchId, 'AUTH_REJECTED', 'campaign-tactical-seats-full'),
    );
    return;
  }

  // A rejoiner quoting `lastSeq` gets the missing tail (or a fresh
  // snapshot past RESYNC_SNAPSHOT_GAP) instead of a full re-join. The
  // verified playerId rides along so the frames this path streams raise
  // the participant's delivered watermark; their convergence still
  // requires their OWN ack of what arrived (`resyncGuest` deliberately
  // never reseeds `acknowledged`).
  if (envelope.lastSeq !== undefined) {
    const resync = views
      ? await entry.syncSession.joinMember(
          guestEvent,
          verifiedPlayerId,
          envelope.lastSeq,
          true,
        )
      : await entry.syncSession.resyncGuest(
          envelope.lastSeq,
          guestEvent,
          verifiedPlayerId,
        );
    if (!resync.ok && entry.syncSession.isPaused()) {
      joinWhenGmReturns(join);
      return;
    }
    if (!resync.ok) {
      send(socket, errorFrame(matchId, 'UNKNOWN_MATCH', 'resync-unavailable'));
      return;
    }
    addSocketToMatch(matchId, socket);
    cleanupFns.add(resync.disconnect);
    acknowledge();
    return;
  }

  const joined = await entry.syncSession.joinGuest(
    envelope.roomCode ?? '',
    guestEvent,
    verifiedPlayerId,
    !!views,
  );
  if (!joined.ok && entry.syncSession.isPaused()) {
    joinWhenGmReturns(join);
    return;
  }
  if (!joined.ok) {
    send(socket, errorFrame(matchId, 'UNKNOWN_MATCH', 'unknown-room-code'));
    return;
  }
  addSocketToMatch(matchId, socket);
  cleanupFns.add(joined.disconnect);
  acknowledge();
}

/**
 * Read a string field off a wire value the arbiter has not parsed yet.
 *
 * `CampaignProposal.proposal` is deliberately `unknown` here: the
 * arbiter owns parsing it. This layer needs exactly one field early, to
 * compare a claim against a proved identity, and returns null when the
 * value is absent or the wrong shape so a MALFORMED proposal stays the
 * arbiter's typed rejection rather than becoming an attribution error.
 */
function readStringField(value: unknown, field: string): string | null {
  if (typeof value !== 'object' || value === null) return null;
  const read = Reflect.get(value, field);
  return typeof read === 'string' && read.length > 0 ? read : null;
}

/**
 * Answers a proposal that its player sends again after a lost connection with
 * how it stands, to them alone. False for one not heard before, and for other
 * content or another player under a used id.
 */
function answeredAgain(
  envelope: Extract<ICampaignClientMessage, { kind: 'CampaignProposal' }>,
  socket: IWireCampaignSocket,
  entry: ICampaignHostRegistryEntry,
): boolean {
  const { matchId, playerId, proposal } = envelope;
  const asked = askedProposals
    .get(entry)
    ?.get(readStringField(proposal, 'proposalId') ?? '');
  if (
    asked?.playerId !== playerId ||
    !isDeepStrictEqual(asked.proposal, proposal)
  )
    return false;
  send(socket, decisionFrame(matchId, asked.result));
  return true;
}

function decisionFrame(
  matchId: string,
  result: GuestProposalResult,
): IServerMessage {
  return {
    kind: 'CampaignDecision',
    matchId,
    ts: nowIso(),
    proposalId: result.proposalId,
    result,
  };
}

/** Tells everybody the outcome of a proposal, and keeps it for a repeat. */
function announceDecision(
  entry: ICampaignHostRegistryEntry,
  matchId: string,
  result: GuestProposalResult,
): void {
  const asked = askedProposals.get(entry)?.get(result.proposalId);
  if (asked) asked.result = result;
  broadcast(matchId, decisionFrame(matchId, result));
}

async function handleCampaignProposal({
  envelope,
  socket,
  entry,
  matchId,
  refusedNow,
}: {
  envelope: Extract<ICampaignClientMessage, { kind: 'CampaignProposal' }>;
  socket: IWireCampaignSocket;
  entry: ICampaignHostRegistryEntry;
  matchId: string;
  refusedNow: RefusedNow;
}): Promise<void> {
  // The envelope's identity is proved, but the PROPOSAL carries its own
  // author one level down. The GM's review surface renders that field, so it
  // must name the player who sent it.
  const claimedProposer = readStringField(
    envelope.proposal,
    'proposingPlayerId',
  );
  if (claimedProposer !== null && claimedProposer !== envelope.playerId) {
    send(
      socket,
      errorFrame(
        matchId,
        'AUTH_REJECTED',
        'campaign-proposal-attribution',
        readStringField(envelope.proposal, 'proposalId') ?? undefined,
      ),
    );
    return;
  }
  const proposalId = readStringField(envelope.proposal, 'proposalId');
  const correlationId = proposalId ?? undefined;
  const isKnown = (): boolean =>
    proposalId !== null && entry.arbiter.hasSubmittedProposal(proposalId);
  // Such a proposal commits at once; another one only joins the review queue.
  const isApproved = entry.arbiter.arbitrationMode === 'auto-approve';
  const dayRefused = async (atOnce: boolean): Promise<boolean> =>
    isApproved &&
    readProposalIntentKind(envelope.proposal) === 'AdvanceDay' &&
    refuseUnconvergedProgression(entry, socket, matchId, correlationId, atOnce);
  let isSubmitted = false;
  const submit = async (
    commit?: ICampaignHostBatchDoors['applyHostIntent'],
  ): Promise<GuestProposalResult | null> => {
    // A duplicate is a refusal of this submission, not a terminal decision
    // about the original proposal. Broadcasting it would clear the GM queue
    // and the original guest waiter. Keep the check adjacent to submit so its
    // synchronous id reservation cannot race another socket handler.
    if (answeredAgain(envelope, socket, entry)) return null;
    if (isKnown()) {
      send(
        socket,
        errorFrame(
          matchId,
          'INVALID_INTENT',
          'malformed-intent',
          correlationId,
        ),
      );
      return null;
    }
    isSubmitted = true;
    if (proposalId === null)
      return entry.arbiter.submitProposal(envelope.proposal, commit);
    const asked = askedProposals.get(entry) ?? new Map();
    askedProposals.set(
      entry,
      asked.set(proposalId, {
        playerId: envelope.playerId,
        proposal: envelope.proposal,
        result: { status: 'pending', proposalId },
      }),
    );
    try {
      return await entry.arbiter.submitProposal(envelope.proposal, commit);
    } catch (error) {
      asked.delete(proposalId);
      throw error;
    }
  };
  // Refused before the arbiter keeps its id, so the guest can send it again.
  const submitAtOnce = async (): Promise<GuestProposalResult | null> =>
    // Any resubmission is answered from the arbiter's kept id, so it never waits.
    (await dayRefused(isKnown()))
      ? null
      : entry.host.runBatchExclusive(async ({ applyHostIntent }) =>
          refusedNow(correlationId) || (!isKnown() && (await dayRefused(true)))
            ? null
            : submit(applyHostIntent),
        );
  const result = await (isApproved
    ? submitAtOnce().catch((error: unknown): GuestProposalResult => {
        // The host could not read its log, so the arbiter never got it. One
        // that it did get can be saved, also when the session closed since.
        if (proposalId === null || isSubmitted || isKnown()) throw error;
        serverLogger.error('[campaign-sync] proposal not taken', error);
        return {
          status: 'mechanically-rejected',
          proposalId,
          code: INVALID_CAMPAIGN_INTENT,
          reason: 'not-saved',
        };
      })
    : submit());
  if (result === null) return;
  send(socket, decisionFrame(matchId, result));
  if (result.status !== 'pending') announceDecision(entry, matchId, result);
}

async function handleCampaignDecision({
  envelope,
  socket,
  entry,
  matchId,
  membership,
  refusedNow,
}: {
  envelope: Extract<ICampaignClientMessage, { kind: 'CampaignDecision' }>;
  socket: IWireCampaignSocket;
  entry: ICampaignHostRegistryEntry;
  matchId: string;
  membership?: ICampaignSessionMembershipPort | null;
  refusedNow: RefusedNow;
}): Promise<void> {
  if (envelope.playerId !== entry.hostPlayerId) {
    // Without this a guest could approve their own proposal. The envelope's
    // playerId is safe to compare because the inbound guard closes any socket
    // whose envelope claims another identity.
    send(
      socket,
      errorFrame(
        matchId,
        'AUTH_REJECTED',
        'campaign-decision-requires-gm',
        envelope.proposalId,
      ),
    );
    return;
  }
  const { proposalId, decision } = envelope;
  // False once the proposal is decided: the arbiter answers that itself.
  const dayRefused = async (atOnce: boolean): Promise<boolean> =>
    pendingProposal(entry, proposalId)?.intent.kind === 'AdvanceDay' &&
    refuseUnconvergedProgression(entry, socket, matchId, proposalId, atOnce);
  // Refused before the arbiter takes it off the queue, so it stays pending.
  // The order of a player who was removed since is settled as not valid.
  const approve = async (): Promise<GuestProposalResult | null | undefined> =>
    (await dayRefused(false))
      ? undefined
      : entry.host.runBatchExclusive(async ({ applyHostIntent }) => {
          if (refusedNow(proposalId) || (await dayRefused(true)))
            return undefined;
          const proposer = pendingProposal(
            entry,
            proposalId,
          )?.proposingPlayerId;
          const isSeated =
            !membership ||
            proposer === undefined ||
            membership.isActive(entry.campaignId, matchId, proposer);
          return entry.arbiter.decide(
            proposalId,
            decision,
            isSeated ? applyHostIntent : rejectUnseated,
          );
        });
  const result = await (decision === 'approve'
    ? approve().catch((error: unknown): GuestProposalResult => {
        // The host could not read its log, so nothing was decided.
        if (!pendingProposal(entry, proposalId)) throw error;
        serverLogger.error('[campaign-sync] decision not taken', error);
        return { status: 'pending', proposalId };
      })
    : entry.arbiter.decide(proposalId, decision));
  if (result === undefined) return;
  if (!result) {
    send(socket, errorFrame(matchId, 'BAD_ENVELOPE', 'unknown-proposal'));
    return;
  }
  if (result.status === 'pending') {
    // Still in the queue. Only the game master hears why: nobody else has
    // anything to do, and a decision frame would take it off their screen.
    send(
      socket,
      errorFrame(
        matchId,
        'STORE_FAILURE',
        'proposal-save-unconfirmed',
        proposalId,
      ),
    );
    return;
  }
  announceDecision(entry, matchId, result);
}

async function handleCampaignParticipation({
  envelope,
  socket,
  entry,
  matchId,
  verifiedPlayerId,
  membership,
}: {
  envelope: Extract<ICampaignClientMessage, { kind: 'CampaignParticipation' }>;
  socket: IWireCampaignSocket;
  entry: ICampaignHostRegistryEntry;
  matchId: string;
  verifiedPlayerId: string;
  membership?: ICampaignSessionMembershipPort | null;
}): Promise<void> {
  const { missionId, choice, forceId } = envelope.participation;
  const refused = participationConnectionRefusal(
    socket,
    entry,
    verifiedPlayerId,
  );
  if (refused) {
    send(socket, errorFrame(matchId, refused.code, refused.reason));
    return;
  }
  const chosen = await entry.host.chooseMissionForce({
    actorId: verifiedPlayerId,
    pick: {
      missionId,
      playerId: envelope.forPlayerId ?? verifiedPlayerId,
      choice,
      ...(forceId === undefined ? {} : { forceId }),
    },
    asDefault: envelope.asDefault,
    unitStaysHome: savedCampaignStaysHome(entry.campaignId),
    // Asked under the lock. The game master can pick for another player, so
    // the seat of the sender counts as well.
    isParticipant: (playerId) =>
      !membership ||
      (membership.isActive(entry.campaignId, matchId, playerId) &&
        !membership.isRevoked(entry.campaignId, matchId, verifiedPlayerId)),
  });
  if (!chosen.ok)
    send(socket, errorFrame(matchId, 'INVALID_INTENT', chosen.reason));
  // Only the host's own frame says anything about their choices, and one that
  // was refused says nothing.
  const choicesChanged =
    chosen.ok &&
    verifiedPlayerId === entry.hostPlayerId &&
    (envelope.forPlayerId ?? verifiedPlayerId) === verifiedPlayerId &&
    entry.setHostChoices(missionId, envelope);
  const choices = entry.getHostChoices(missionId);
  // Every pick of the mission, because one pick can move another player's
  // force. When nothing changed only who asked hears what stands.
  const changed = choicesChanged || (chosen.ok && !chosen.unchanged);
  for (const record of entry.getParticipationRecords(missionId)) {
    const frame = {
      kind: 'CampaignParticipation' as const,
      matchId,
      ts: nowIso(),
      playerId: record.playerId,
      role: record.role,
      ...(record.role === 'host' ? choices : {}),
      participation: {
        missionId,
        choice: record.choice,
        ...(record.force ? { forceId: record.force.id } : {}),
      },
    };
    if (changed) broadcast(matchId, frame);
    else send(socket, frame);
  }
}

function sendPendingProposals(
  socket: IMatchSocket,
  matchId: string,
  pending: readonly unknown[],
): void {
  for (const proposal of pending) {
    send(socket, {
      kind: 'CampaignProposal',
      matchId,
      ts: nowIso(),
      proposal,
    });
  }
}

function addSocketToMatch(matchId: string, socket: IWireCampaignSocket): void {
  let sockets = socketsByMatch.get(matchId);
  if (!sockets) {
    sockets = new Set();
    socketsByMatch.set(matchId, sockets);
  }
  sockets.add(socket);
}

function broadcast(matchId: string, message: IServerMessage): void {
  const sockets = socketsByMatch.get(matchId);
  if (!sockets) return;
  sockets.forEach((socket) => send(socket, message));
}

/**
 * Send this admitted socket each campaign notice as a bare frame while its
 * seat stays active. The game master hears only those about the rules: the
 * forces and the private acts are their own.
 */
function admitNotices(
  entry: ICampaignHostRegistryEntry,
  matchId: string,
  socket: IWireCampaignSocket,
  participantId: string,
  deliver: (message: IServerMessage) => void,
  membership?: ICampaignSessionMembershipPort | null,
): () => void {
  const hub = campaignNoticeHub(entry, {
    subscribe: entry.host.subscribe,
    readHistory: () => entry.host.getEventLog().getCampaignEvents(0),
  });
  return hub.admit(socket, {
    admitted: () =>
      !membership ||
      membership.isActive(entry.campaignId, matchId, participantId),
    notify: (kind) => {
      if (
        kind !== 'CampaignRulesChanged' &&
        participantId === entry.hostPlayerId
      )
        return;
      deliver({ kind, matchId, ts: nowIso() });
    },
  });
}

/**
 * Wire timeout auto-vetoes and late confirmations onto the same
 * CampaignDecision fan-out the host's decide() path already uses. Armed once per
 * registry entry so a second socket does not double-broadcast.
 */
function armTimeoutOutcomeBroadcast(
  entry: ICampaignHostRegistryEntry,
  matchId: string,
): void {
  if (timeoutOutcomeArmed.has(entry)) return;
  timeoutOutcomeArmed.add(entry);
  entry.arbiter.subscribeResolved((result) =>
    announceDecision(entry, matchId, result),
  );
}

function readKind(value: unknown): unknown {
  if (typeof value !== 'object' || value === null || !('kind' in value)) {
    return null;
  }
  return (value as { kind?: unknown }).kind;
}

/**
 * The grant channel of one connection. An injected channel is used as given,
 * including explicit null (tests that want store-unavailable without touching
 * process SQLite). Otherwise it opens on the process database when first
 * asked for and is kept while that database stays open, because it remembers
 * what it learned by comparing the whole history. A failure answers null and
 * is not kept.
 */
function connectionGrantChannel(
  injected: ICampaignGrantChannelDeps | null | undefined,
): () => ICampaignGrantChannelDeps | null {
  if (injected !== undefined) return () => injected;
  let channel: ICampaignGrantChannelDeps | null = null;
  return () => {
    try {
      if (channel?.database?.() !== getSQLiteService().getDatabase())
        channel = createCampaignGrantChannelDepsFromSqlite({ clock: nowIso });
      return channel;
    } catch {
      return null;
    }
  };
}

/**
 * Wakeups fire only from CampaignMatchHost subscribers, which run after
 * durable append. The host event itself is discarded so sequence
 * assignment stays inside projectCampaignStreamForGrant.
 */
function hostAppendLiveSource(
  entry: ICampaignHostRegistryEntry,
): ICampaignGrantLiveSource {
  return {
    subscribe: (listener) =>
      entry.host.subscribe(() => {
        listener();
      }),
  };
}
