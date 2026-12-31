import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IAuthorizedViewer } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import type {
  IMatchMeta,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';
import type { JournalAuthorityRecovery } from '@/lib/multiplayer/server/matchJournalAuthority';
import type { IDecideCommandBatchDeps } from '@/lib/multiplayer/server/matchJournalAuthority';
import type { MatchRollbackBlockedReason } from '@/lib/multiplayer/server/matchRollbackReaderSelection';
import type { AcceptedIntentTracker } from '@/lib/multiplayer/server/reconnection/AcceptedIntentTracker';
import type { IntentRateLimiter } from '@/lib/multiplayer/server/reconnection/IntentRateLimiter';
import type { IServerMatchHostCaptureContext } from '@/lib/multiplayer/server/ServerMatchHostCaptureContext';
import type {
  IGameEvent,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';
import type {
  IEventMessage,
  IIntent,
  IServerMessage,
} from '@/types/multiplayer/Protocol';

import {
  currentProposalNumber,
  hostedResultOptions,
  proposalCount,
} from '@/lib/multiplayer/hostedResult';
import {
  AuthorizedViewerError,
  type AuthorizedViewerResolver,
} from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import {
  HumanActionAuthorizationError,
  authorizeHumanAction,
} from '@/lib/multiplayer/server/authorization/HumanActionAuthorizationGate';
import { MembershipSourceUnavailableError } from '@/lib/multiplayer/server/authorization/MatchSeatMembershipSource';
import {
  engineRefusal,
  intentRefusalMessage as errorMessage,
  rejectAuditedIntent as rejectCommand,
} from '@/lib/multiplayer/server/intentRefusal';
import { isSpectatorPlayer } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import { isLobbyIntentKind } from '@/lib/multiplayer/server/matchIntentKinds';
import { preflightMatchPublications } from '@/lib/multiplayer/server/MatchPublicationReadability';
import {
  refuseDuringHistoryRebuild,
  refuseLiveBranchFromIntent,
} from '@/lib/multiplayer/server/ServerMatchHostBranchAdmission';
import { dispatchToEngine } from '@/lib/multiplayer/server/ServerMatchHostEngineDispatch';
import { readActorUnitId } from '@/lib/multiplayer/server/ServerMatchHostIntentClaims';
import { sidesOfPlayer } from '@/lib/multiplayer/server/sideAssignments';
import {
  commandsAnyUnit,
  matchUnitOwners,
  mayCommandUnit,
  playersGivingUp,
  playersWhoFight,
} from '@/lib/multiplayer/unitCommand';
import { GameSide, GameStatus } from '@/types/gameplay/GameSessionInterfaces';
import {
  intentHasForbiddenDiceField,
  nowIso,
  RETRY_PENDING_ADMISSION,
} from '@/types/multiplayer/Protocol';
import {
  prepareEventForSerialization,
  UnreadableStoredEventError,
} from '@/utils/gameplay/gameEvents/serialization';
import { battleUnits } from '@/utils/gameplay/gameState/reinforcementState';
import { closedToGmCorrections } from '@/utils/gameplay/gmCorrectionRules';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';
import {
  buildViewerVisibility,
  isUnitHiddenFromViewer,
} from '@/utils/gameplay/viewerVisibility';

import type { ICommandRejectionAuditPort } from './audit/CommandRejectionAudit';
import type { MatchViewerHead } from './matchViewerHead';
import type { IPlayerPresence } from './playerPresence';

import { hostsAsWatcher, leadsFoggedMatch } from './fogFrames';
import {
  matchesConcession,
  proposeGivingUp,
  priorVote,
  voteReceipt,
} from './givingUp';
import { awaitsLaunch } from './lobby/lobbyPresence';
import { markMatchCompleted } from './matchCompletion';
import { admitMatchIntent } from './matchIntentIdentity';
import { countsAsHere, isAtTheTable } from './playerPresence';
import { isAwayIntent } from './ServerMatchHostAway';
import { decideCommandBatch } from './ServerMatchHostDecision';
import { stampIntentIdOnNewEvents } from './ServerMatchHostEvents';
import {
  commitJournalAuthorityCommand,
  resumeCommittedCommand,
} from './ServerMatchHostJournalAuthority';
import {
  commitThenPublish,
  outboxCommitDeps,
} from './ServerMatchHostPublication';
import { UNIT_CONTROL_INTENT_PREFIX } from './ServerMatchHostUnitControl';

/** Per-host journal-authority handle. Absent = live dispatch. */
export interface IJournalAuthorityHostHandle {
  /** A committed batch still awaiting verified adoption and publication. */
  readonly pendingCommandId?: string;
  /** Finish sending a previous order before deciding a new one. */
  readonly beforeDecision?: () => Promise<void>;
  /** The order was adopted, but the server still owes its publication. */
  deferPublication(commandId: string): void;
  readonly decideDeps: IDecideCommandBatchDeps;
  readonly d6: () => number;
  /** A verified rebuild of the same battle; the held order stays held. */
  replaceSession(session: InteractiveSession): void;
  markDivergence(commandId: string): void;
  /**
   * The battle takes over a saved order: its state, the last sequence sent and
   * the release of the held order in one step. Throws, with nothing changed,
   * when another order is held.
   */
  adoptCommitted(order: {
    readonly commandId: string;
    readonly session: InteractiveSession;
    readonly sequence: number;
  }): void;
  publishDurableCombatOutcome(): Promise<void>;
  recordRecovery(recovery: JournalAuthorityRecovery | null): void;
}

/**
 * In-process handleIntent caller that is not a wire socket. Production
 * WebSocket binding MUST pass the connection's verified principal id
 * instead. Omitted `verifiedPrincipalId` coalesces to this marker so
 * existing direct host.handleIntent test callers keep compiling; that
 * path still rechecks membership, using envelope.playerId only as the
 * in-process actor name, never as a client grant of authority.
 */
const SERVER_INTERNAL_INTENT_CALLER: unique symbol = Symbol(
  'SERVER_INTERNAL_INTENT_CALLER',
);

/**
 * Production sockets pass the verified principal string. Direct
 * in-process callers pass this marker (or omit the argument).
 */
export type IntentVerifiedPrincipal =
  | string
  | typeof SERVER_INTERNAL_INTENT_CALLER;

export interface IServerMatchHostIntentContext extends IServerMatchHostCaptureContext {
  readonly matchId: string;
  readonly store: IMatchStore;
  readonly session: InteractiveSession;
  /** Pending publication batch without advancing its cursor. */
  readonly peekNewEvents: () => readonly IGameEvent[];
  readonly closed: boolean;
  readonly isPaused: boolean;
  readonly presence: IPlayerPresence;
  readonly tellSide: (meta: IMatchMeta, side: string) => void;
  /** M-H3: refusal text naming the active pause cause. */
  readonly pauseRefusal?: string;
  readonly sendRefusal: (message: IServerMessage) => void;
  readonly broadcastEvent: (message: IEventMessage) => Promise<void>;
  /** Undelivered-only broadcast for the outbox resume pass; optional for test contexts, production always supplies it. */
  readonly broadcastUndeliveredEvent?: (
    message: IEventMessage,
  ) => Promise<void>;
  readonly closeMatch: () => Promise<void>;
  readonly handleLobbyIntent: (
    envelope: IIntent,
  ) => Promise<readonly IServerMessage[]>;
  readonly tryPublishOutcome: () => void;
  /**
   * Membership resolver used by the human-action gate. Required so
   * engine-mutating intents recheck viewer membership on every command.
   */
  readonly viewerResolver: AuthorizedViewerResolver;
  /**
   * Per-connection token-bucket
   * rate limiter. Heartbeats and replay traffic never
   * reach `handleIntent`, so routing every intent through this limiter
   * exempts them automatically.
   */
  readonly rateLimiter: IntentRateLimiter;
  /**
   * Per-match accepted-intent-id
   * set for replay-attack detection.
   */
  readonly acceptedIntents: AcceptedIntentTracker;
  /**
   * Append-once rejection-audit sink. Optional because a
   * host without a durable database - a browser session, a unit-test
   * harness - must still be able to refuse a command; absent means the
   * refusal simply goes unrecorded, never that it is withheld.
   */
  readonly commandRejectionAudit?: ICommandRejectionAuditPort;
  /** Present only when durable rollback facts prohibit command admission. */
  readonly rollbackBlockReason?: MatchRollbackBlockedReason;
  /** Present when this host was created with journal authority on. */
  readonly journalAuthority?: IJournalAuthorityHostHandle;
  /** Branch this host serves (null = root/baseline); the admission admits it. */
  readonly servedBranchId: string | null;
  /** Required for admitted sockets on a generation-aware match. */
  readonly viewerHead?: MatchViewerHead;
  readonly privateHead?: boolean;
}

/** Only a committed event can carry the sender's correlation id. Throw
 * inside the decision so both paths restore dice and refuse a no-op. */
function requireIntentProgress(events: readonly IGameEvent[]): void {
  if (events.length === 0) throw new Error('command-produced-no-events');
}

/**
 * Whether a phase press asks for something that has happened: the battle has
 * left the phase the player saw, or initiative is rolled and only the
 * winner's choice of who moves first is open.
 */
function phaseAlreadyEnded(
  session: IGameSession,
  intent: IIntent['intent'],
): boolean {
  if (intent.kind !== 'AdvancePhase') return false;
  const { turn, phase } = session.currentState;
  const { from } = intent;
  if (from && (from.turn !== turn || from.phase !== phase)) return true;
  return (
    intent.firstMover === undefined && pendingInitiativeWinner(session) !== null
  );
}

/**
 * Apply an intent.
 *
 * `connectionKey` identifies the inbound socket so the per-connection
 * rate limiter can debit the right bucket. The WebSocket
 * upgrade handler passes the per-socket identity; tests pass any
 * stable string. When omitted (legacy callers) a shared `'default'`
 * bucket is used — still bounded, just not per-connection.
 *
 * `verifiedPrincipalId` is the CONNECTION'S admitted identity on the
 * production socket path. Envelope.playerId is a client claim and is
 * never the authorization input. Direct in-process callers may omit it
 * (or pass SERVER_INTERNAL_INTENT_CALLER) so existing host tests keep
 * working; that marker is not a wire path.
 */
export async function handleIntent(
  ctx: IServerMatchHostIntentContext,
  envelope: IIntent,
  connectionKey = 'default',
  verifiedPrincipalId: IntentVerifiedPrincipal = SERVER_INTERNAL_INTENT_CALLER,
): Promise<readonly IServerMessage[]> {
  if (ctx.closed) {
    const err = errorMessage(ctx, 'UNKNOWN_MATCH', 'Match is closed', envelope);
    ctx.sendRefusal(err);
    return [err];
  }

  if (
    envelope.intentId?.startsWith('coop-ai:') ||
    envelope.intentId?.startsWith(UNIT_CONTROL_INTENT_PREFIX)
  ) {
    const err = errorMessage(
      ctx,
      'AUTH_REJECTED',
      'server-command-only',
      envelope,
    );
    ctx.sendRefusal(err);
    return [err];
  }

  const principalMismatch = rejectMismatchedPrincipal(
    ctx,
    envelope,
    verifiedPrincipalId,
  );
  if (principalMismatch) return principalMismatch;

  // A spectator seat cannot send intents, lobby ones included; the helper
  // lets a host who watches give some orders. Checked before lobby routing
  // and every integrity gate.
  const spectatorRejection = await rejectSpectatorIntent(ctx, envelope);
  if (spectatorRejection) {
    return spectatorRejection;
  }

  // Lobby intents route to the lobby handler BEFORE the integrity
  // gates — seat occupancy / readiness / launch is not an
  // engine-mutating intent and has its own host-only authorization
  // (admission + revalidation). The command gate does not run here.
  if (isLobbyIntentKind(envelope.intent.kind)) {
    return ctx.handleLobbyIntent(envelope);
  }

  if (ctx.rollbackBlockReason != null) {
    const err = errorMessage(
      ctx,
      'INTERNAL_ERROR',
      `rollback-reader-blocked:${ctx.rollbackBlockReason}`,
      envelope,
    );
    ctx.sendRefusal(err);
    return [err];
  }

  // A rebuild in progress refuses first; only a live stream consults the
  // branch port (inert without one). The admission reads servedBranchId, so a
  // rebuilt host is admitted on its branch.
  const refusal =
    refuseDuringHistoryRebuild(ctx, envelope) ??
    (await refuseLiveBranchFromIntent(ctx, envelope, verifiedPrincipalId));
  if (refusal) return refusal;

  const authorization = await refuseUnauthorizedCommand(
    ctx,
    envelope,
    verifiedPrincipalId,
  );
  if ('refusal' in authorization) {
    return authorization.refusal;
  }
  // The gate already resolved this viewer from durable membership.
  // Carrying it forward is what lets every refusal below name a
  // SERVER-derived actor on its audit row without resolving twice.
  const viewer = authorization.viewer;

  // Design D6 — per-connection intent rate-limiting. An over-budget
  // intent is rejected with a non-fatal RATE_LIMITED error; the
  // connection stays open and no event is appended.
  if (!ctx.rateLimiter.tryConsume(connectionKey)) {
    return rejectCommand(
      ctx,
      envelope,
      viewer,
      'RATE_LIMITED',
      'Intent rate limit exceeded',
    );
  }

  const admission = await admitMatchIntent(ctx, envelope);
  // Two players may end the same phase at once. The second press has what it
  // asked for: it is answered, and it does not end the next phase too. It was
  // given on the head the first one moved, so it is stale only in position.
  const samePhasePress =
    admission.kind === 'fresh' ||
    (admission.kind === 'refused' &&
      admission.code === 'STALE_BRANCH' &&
      ctx.viewerHead?.streamGeneration ===
        envelope.expectedHead?.streamGeneration);
  if (
    samePhasePress &&
    phaseAlreadyEnded(ctx.session.getSession(), envelope.intent)
  ) {
    if (envelope.intentId == null) return [];
    const ack: IServerMessage = {
      kind: 'IntentAck',
      matchId: ctx.matchId,
      ts: nowIso(),
      intentId: envelope.intentId,
    };
    ctx.sendRefusal(ack);
    return [ack];
  }
  if (admission.kind === 'refused') {
    return rejectCommand(
      ctx,
      envelope,
      viewer,
      admission.code,
      admission.diagnostic,
    );
  }
  if (admission.kind === 'committed' && ctx.journalAuthority) {
    const result = await resumeCommittedCommand(
      ctx,
      ctx.journalAuthority,
      envelope,
      admission.receipt,
    );
    return result.messages;
  }

  // Only a new decision depends on whose unit or initiative choice it is
  // now. An exact receipt may be retried after that choice was consumed.
  const foreignUnitRefusal = await refuseForeignUnitCommand(
    ctx,
    envelope,
    verifiedPrincipalId,
    viewer,
  );
  if (foreignUnitRefusal) return foreignUnitRefusal;

  // Design D7 — replay-attack protection. An intent whose id the
  // server has already accepted for this match is a replayed envelope;
  // reject it with DUPLICATE_INTENT and append no event.
  // Journal-authority owns idempotent retry (identity law + outbox
  // resume) for the same envelope, so D7 must not preempt that path.
  if (
    envelope.intentId != null &&
    ctx.acceptedIntents.isDuplicate(envelope.intentId) &&
    !ctx.journalAuthority
  ) {
    return rejectCommand(
      ctx,
      envelope,
      viewer,
      'DUPLICATE_INTENT',
      'Intent id already accepted for this match',
    );
  }

  // Giving up needs nobody else. A mission is given up by `ForfeitMatch`.
  const givesUp =
    envelope.intent.kind === 'Concede' &&
    !(await ctx.store.getMatchMeta(ctx.matchId)).coopMission;
  if (ctx.isPaused && !givesUp) {
    return rejectCommand(
      ctx,
      envelope,
      viewer,
      'MATCH_PAUSED',
      ctx.pauseRefusal ?? 'Match is paused waiting for a peer to reconnect',
    );
  }

  if (ctx.session.getSession().currentState.status === GameStatus.Completed) {
    // The match is over. Engine-mutating intents were still accepted
    // here, and they were not harmless: MEASURED on a real one-sided
    // victory, the log continued past `game_ended` with
    // `movement_locked`, `attack_locked` and `attacks_revealed`, and
    // `deriveCombatOutcome` - the value the campaign consumes for
    // salvage and damage - came out DIFFERENT before and after.
    //
    // A rewind is a replacement BRANCH, not an order on a finished match.
    //
    // Gated on `status`, deliberately NOT on `isGameOver()`: that also
    // returns true when a side simply has no surviving units, which is
    // already the case at boot for a zero-unit harness, so it would
    // refuse the very first intent of such a match.
    //
    // Lobby intents are unaffected - they return above, before this.
    return rejectCommand(
      ctx,
      envelope,
      viewer,
      'INVALID_INTENT',
      'match-already-completed',
    );
  }

  if (intentHasForbiddenDiceField(envelope.intent)) {
    return rejectCommand(
      ctx,
      envelope,
      viewer,
      'INVALID_INTENT',
      'client-rolls-forbidden',
    );
  }

  const intentFingerprint =
    admission.kind === 'fresh' ? admission.intentFingerprint : undefined;
  if (ctx.journalAuthority) {
    const result = await commitJournalAuthorityCommand(
      ctx,
      envelope,
      (deps) => {
        const decision = decideCommandBatch(ctx.session, envelope.intent, deps);
        requireIntentProgress(decision.events);
        return decision;
      },
      intentFingerprint,
    );
    return result.messages;
  }

  const rollbackDice = ctx.installFreshCapture();
  let newEvents: readonly IGameEvent[] = [];
  try {
    await ctx.session.withValidatedCommand(
      () => dispatchToEngine(ctx.session, envelope.intent),
      async (produced) => {
        requireIntentProgress(produced);
        // Include facts appended before this dispatch, such as domain lock
        // events. Validation must cover the same batch the cursor drains.
        newEvents = stampIntentIdOnNewEvents(
          envelope.intentId,
          ctx.stampRollsOnNewEvents(ctx.peekNewEvents()),
        ).map((event) =>
          prepareEventForSerialization(event, 'match-broadcast'),
        );
        await preflightMatchPublications(
          ctx.matchId,
          ctx.store,
          ctx.session.getSession().events,
          newEvents,
        );
      },
    );
  } catch (e) {
    if (typeof rollbackDice === 'function') rollbackDice();
    return rejectCommand(
      ctx,
      envelope,
      viewer,
      e instanceof UnreadableStoredEventError
        ? 'INTERNAL_ERROR'
        : 'INVALID_INTENT',
      engineRefusal(e),
    );
  }

  // Only a readable batch can advance the publication cursor. Its stamps
  // were included in validation, before retaining the live command state.
  ctx.drainNewEvents();
  const published = await commitThenPublish({
    session: ctx.session,
    matchId: ctx.matchId,
    events: newEvents,
    intentId: envelope.intentId,
    intent: envelope.intent,
    appendEvent: (event) => ctx.store.appendEvent(ctx.matchId, event),
    sendRefusal: ctx.sendRefusal,
    broadcastEvent: ctx.broadcastEvent,
    closeMatch: ctx.closeMatch,
    ...(ctx.broadcastUndeliveredEvent != null
      ? { broadcastUndeliveredEvent: ctx.broadcastUndeliveredEvent }
      : {}),
    ...outboxCommitDeps(
      ctx.store,
      ctx.matchId,
      envelope,
      newEvents,
      intentFingerprint,
    ),
  });
  if (!published.committed) return published.messages;
  if (envelope.intentId != null && newEvents.length > 0)
    ctx.acceptedIntents.record(envelope.intentId);

  await markMatchCompleted(ctx.store, ctx.matchId, newEvents);
  ctx.tryPublishOutcome();
  return published.messages;
}

/**
 * Refuses an envelope whose playerId differs from the connection's
 * verified principal. Production sockets always supply that principal.
 * The server-internal marker skips this comparison because there is no
 * wire identity to bind; membership is still rechecked below.
 */
function rejectMismatchedPrincipal(
  ctx: IServerMatchHostIntentContext,
  envelope: IIntent,
  verifiedPrincipalId: IntentVerifiedPrincipal,
): readonly IServerMessage[] | null {
  if (verifiedPrincipalId === SERVER_INTERNAL_INTENT_CALLER) return null;
  if (envelope.playerId === verifiedPrincipalId) return null;
  const err = errorMessage(ctx, 'AUTH_REJECTED', 'player-mismatch', envelope);
  ctx.sendRefusal(err);
  return [err];
}

/**
 * Outcome of the command gate: either the frames to return, or the
 * server-derived viewer every later refusal records as its actor.
 */
type CommandAuthorizationResult =
  | { readonly refusal: readonly IServerMessage[] }
  | { readonly viewer: IAuthorizedViewer };

/**
 * Rechecks command authorization through the human-action gate before
 * any engine dispatch or store append. Sends a typed Error to the submitting connection and
 * returns it on refusal; returns the branded viewer when the caller may
 * proceed.
 *
 * A refusal HERE is deliberately not audited to `action_audit`: the row
 * requires a server-derived participant and role, and the whole content
 * of this refusal is that no such viewer resolved. Recording a row with
 * a client-supplied actor would be worse than recording nothing.
 */
async function refuseUnauthorizedCommand(
  ctx: IServerMatchHostIntentContext,
  envelope: IIntent,
  verifiedPrincipalId: IntentVerifiedPrincipal,
): Promise<CommandAuthorizationResult> {
  const principalId =
    verifiedPrincipalId === SERVER_INTERNAL_INTENT_CALLER
      ? envelope.playerId
      : verifiedPrincipalId;
  try {
    const viewer = await authorizeHumanAction(
      ctx.viewerResolver,
      principalId,
      ctx.matchId,
      { kind: 'command' },
    );
    return { viewer };
  } catch (error) {
    if (error instanceof MembershipSourceUnavailableError) {
      // Do not look up or disclose a receipt before authorization. A client
      // that already knows its order committed can retry on a later heartbeat.
      const infra = {
        ...errorMessage(ctx, 'INTERNAL_ERROR', error.message, envelope),
        ...(ctx.journalAuthority
          ? { recoveryAction: RETRY_PENDING_ADMISSION }
          : {}),
      };
      ctx.sendRefusal(infra);
      return { refusal: [infra] };
    }
    if (
      error instanceof HumanActionAuthorizationError ||
      error instanceof AuthorizedViewerError
    ) {
      const err = errorMessage(
        ctx,
        'AUTH_REJECTED',
        `command refused: ${error.code}: ${error.message}`,
        envelope,
      );
      ctx.sendRefusal(err);
      return { refusal: [err] };
    }
    throw error;
  }
}

/**
 * Refuses a command the caller may not give: an order for a unit someone
 * else commands, a concession or result claim for a side they do not play on,
 * a ruling by anyone but the host, and a phase advance from a caller who
 * commands no unit. Only the host corrects the battle, on either side, also a
 * host who only watches. A
 * mission is conceded only by
 * its host; elsewhere not while a teammate still fights. Before the launch
 * every battle command is refused.
 *
 * Force-scope authorization cannot catch these: a Move names `unitId`, not a
 * force, so it makes no force claim. The engine cannot
 * either, because the dispatch never learns who sent the command.
 *
 * `mayCommandUnit` decides about a unit. Only where the match names no owner
 * for it (a stored match without seats) does the older rule stand: any
 * player of the unit's side may order it. A mission names every owner, so
 * there an unnamed unit is the server's and is refused.
 *
 * A co-op campaign session has no unit owners to compare and stays exempt;
 * server-internal callers are the host acting, not a player. A phase needs
 * no check for teammates who still have to act: alternating turns refuse to
 * advance while any activation is open.
 */
async function refuseForeignUnitCommand(
  ctx: IServerMatchHostIntentContext,
  envelope: IIntent,
  verifiedPrincipalId: IntentVerifiedPrincipal,
  viewer: IAuthorizedViewer,
): Promise<readonly IServerMessage[] | null> {
  if (verifiedPrincipalId === SERVER_INTERNAL_INTENT_CALLER) return null;
  const { intent } = envelope;
  const session = ctx.session.getSession();
  const units = battleUnits(session.currentState);
  const refuse = (diagnostic: string, shown?: string) =>
    // Match unknown-unit and engine refusals: ownership must not reveal a hidden unit's existence.
    rejectCommand(ctx, envelope, viewer, 'INVALID_INTENT', diagnostic, shown);

  const meta = await ctx.store.getMatchMeta(ctx.matchId);
  if (awaitsLaunch(meta)) return refuse('match-not-launched');
  if (intent.kind === 'GmCorrection') {
    if (verifiedPrincipalId !== meta.hostPlayerId)
      return refuse('not-host', 'Only the host can correct the battle.');
    // Refusals name hidden things, so with hidden information only a host who
    // holds no side at this moment may ask.
    const closed = closedToGmCorrections(session);
    return closed && !leadsFoggedMatch(meta, verifiedPrincipalId)
      ? refuse('hidden-information', closed)
      : null;
  }
  if (intent.kind === 'RevealUnit')
    return leadsFoggedMatch(meta, verifiedPrincipalId)
      ? null
      : refuse('not-game-master');

  const actorUnitId = readActorUnitId(intent);
  // A unit still on its way takes no other order.
  const orderable =
    intent.kind === 'ChooseArrivalHex' ? units : session.currentState.units;
  const unitSide =
    actorUnitId === null ? undefined : orderable[actorUnitId]?.side;
  if (actorUnitId !== null && unitSide === undefined)
    return refuse('unit-unavailable');
  if (
    actorUnitId === null &&
    intent.kind !== 'AdvancePhase' &&
    intent.kind !== 'Concede' &&
    intent.kind !== 'DeclareResult'
  )
    return null;

  const { coopCampaign, coopMission, sideAssignments } = meta;
  // Co-op pools every player's units on the `player` side, whatever seat
  // they hold.
  const callerSides: readonly string[] = sidesOfPlayer(
    sideAssignments,
    verifiedPrincipalId,
  );
  const owners = matchUnitOwners(meta, session.units);
  // Someone who only watches is a member of the match, not a player in it.
  const commandsNothing =
    (coopMission !== undefined || owners.size > 0) &&
    !commandsAnyUnit(owners, units, verifiedPrincipalId);

  // Conceding for the other side would win the battle. A mission host who
  // only leads holds no side there and speaks for the crew.
  const crewSpeaksForPlayer =
    coopCampaign || (coopMission && callerSides.length === 0);
  const played = crewSpeaksForPlayer ? ['player'] : callerSides;
  const acknowledgeVote = () => {
    const { intentId } = envelope;
    if (intentId !== undefined)
      ctx.sendRefusal({
        kind: 'IntentAck',
        matchId: ctx.matchId,
        ts: nowIso(),
        intentId,
      });
    return [];
  };
  if (intent.kind === 'Concede') {
    if (!played.includes(intent.side)) return refuse('side-not-played');
    // Leave completed games to the normal completion guard without writing a vote.
    if (session.currentState.status === GameStatus.Completed) return null;
    const { side, proposalNumber, proposalOnly } = intent;
    const receipt = voteReceipt(verifiedPrincipalId, envelope.intentId, intent);
    const prior = priorVote(meta, receipt);
    if (prior === 'same') return acknowledgeVote();
    if (prior === 'conflict') return refuse('vote-id-already-used');
    if (
      (proposalOnly || proposalNumber !== undefined) &&
      (coopMission || coopCampaign)
    )
      return refuse('no-team-vote');
    // Only the host gives up a mission for everyone.
    if (coopMission)
      return verifiedPrincipalId === meta.hostPlayerId
        ? null
        : refuse('not-host', 'Only the host can concede this mission.');
    const agreed = playersGivingUp(
      meta.away?.votes ?? [],
      meta.seats ?? [],
      side,
      session.units,
    );
    const isHere = countsAsHere(ctx.presence, meta);
    const complete = playersWhoFight(owners, units, side, isHere).every(
      (id) => id === verifiedPrincipalId || agreed.includes(id),
    );
    // A proposal may neither join a different vote nor cause a loss when
    // the last teammate leaves before it arrives.
    if (
      !matchesConcession(meta, side, agreed.length > 0, proposalNumber) ||
      (proposalOnly && (agreed.length > 0 || complete))
    )
      return refuse(
        'proposal-outdated',
        'The vote changed. Review it before conceding.',
      );
    if (complete) return null;
    ctx.tellSide(
      await proposeGivingUp(
        ctx.store,
        ctx.matchId,
        session.units,
        verifiedPrincipalId,
        side,
        receipt,
        proposalNumber,
      ),
      side,
    );
    return acknowledgeVote();
  }
  if (intent.kind === 'DeclareResult') {
    const { side, winner, proposalNumber } = intent;
    const options = hostedResultOptions(verifiedPrincipalId, {
      seats: meta.seats,
      sideAssignments,
      mission: !!coopMission,
    });
    if (side === undefined) {
      if (intent.answer !== undefined || proposalNumber !== undefined)
        return refuse('no-matching-claim');
      return hostsAsWatcher(meta, verifiedPrincipalId) ||
        (options.alone && verifiedPrincipalId === meta.hostPlayerId)
        ? null
        : refuse('not-game-master', 'Only the game master can rule.');
    }
    if (!played.includes(side) || !options.speaksFor(side))
      return refuse('side-not-played');
    if (!isAtTheTable(ctx.presence, meta)(verifiedPrincipalId))
      return refuse('player-away');
    // An older guest also names the enemy when agreeing. Without a live
    // proposal that order must never become a concession, even on an old
    // save with no viewer head. Only Concede gives up the battle.
    const claim = session.currentState.victoryProposal;
    const agrees = claim && claim.by !== side && claim.winner === winner;
    if (winner === null && (!claim || intent.answer !== undefined))
      return refuse('no-matching-claim');
    if (agrees || winner === null) {
      if (intent.answer === false) return refuse('proposal-already-open');
      // Older guests quote only the viewer head, checked at admission.
      // With neither reference only the first such claim is unambiguous.
      if (proposalNumber === undefined && ctx.viewerHead) return null;
      return (proposalNumber ?? 1) === currentProposalNumber(session, winner)
        ? null
        : refuse(
            'replaced-claim',
            'That proposal changed. Reload the battle and answer again.',
          );
    }
    if (
      intent.answer ||
      proposalNumber !== undefined ||
      (winner !== 'draw' && winner !== side)
    )
      return refuse('no-matching-claim');
    // Before viewer heads, an old Agree sent after a draw was withdrawn
    // looks exactly like a fresh draw offer. Never open a reverse claim
    // that would let a retry of the original offer settle the battle.
    if (
      winner === 'draw' &&
      intent.answer === undefined &&
      !ctx.viewerHead &&
      proposalCount(session.events, {
        by: side === GameSide.Player ? GameSide.Opponent : GameSide.Player,
        winner,
      }) > 0
    )
      return refuse(
        'no-matching-claim',
        'That draw offer changed. Reload the battle to propose a draw.',
      );
    return options.both
      ? null
      : refuse(
          'nobody-to-answer',
          'Nobody on the other side can answer. The game master decides.',
        );
  }
  if (intent.kind === 'AdvancePhase') {
    if (commandsNothing) return refuse('no-unit-commanded');
    if (intent.firstMover === undefined) return null;
    const winner = pendingInitiativeWinner(session);
    const callers = coopCampaign || coopMission ? ['player'] : callerSides;
    return winner && callers.includes(winner)
      ? null
      : refuse('initiative-not-owned');
  }

  if (coopCampaign || actorUnitId === null) return null;
  const mayOrder = (unitId: string): boolean => {
    const side = units[unitId]?.side;
    return (
      mayCommandUnit(owners, units, unitId, verifiedPrincipalId) ??
      (!coopMission &&
        (callerSides.length === 0 ||
          (side !== undefined && callerSides.includes(side))))
    );
  };
  // Getting on is an order to the infantry too: each player commands only
  // their own units, or those they stand in for. MegaMek differs, any unit of
  // the side gets on (MoveStep.java:3876, Entity.java:10103). Getting off is
  // the vehicle's alone: a teammate's platoon that a stand-in took aboard must
  // get out.
  const boarding =
    intent.kind === 'Move' && intent.cargo?.kind === 'load'
      ? intent.cargo.unitIds
      : [];
  if (![actorUnitId, ...boarding].every(mayOrder))
    return refuse('unit-not-owned');
  // The engine refuses a hidden target by the battle's own settings. A match
  // from before v2.2 says only in its metadata that it hides information.
  if (
    intent.kind === 'Attack' &&
    meta.config.fogOfWar &&
    !session.config.fogOfWar &&
    unitSide
  ) {
    const sight = buildViewerVisibility(
      { ...session, config: { ...session.config, fogOfWar: true } },
      ctx.session.getGrid(),
      unitSide,
    );
    if (
      [intent, ...(intent.secondaryTargets ?? [])].some(({ targetId }) =>
        isUnitHiddenFromViewer(sight, targetId),
      )
    )
      return refuse('target-hidden');
  }
  return null;
}

/**
 * Reject an intent that originates from a
 * `kind: 'spectator'` seat, except that a host who watches may reveal a unit,
 * correct the battle and decide about players who are away.
 * Returns the broadcast `Error` list when the
 * envelope's `playerId` occupies a spectator seat, or `null` when the
 * player is a participant (or seat metadata is unavailable, in which
 * case the normal intent path runs).
 *
 * The reply is `Error {code: 'INVALID_INTENT', reason:
 * 'spectator-cannot-act'}`. No event is appended — the function returns
 * before `dispatchToEngine` is ever reached.
 */
async function rejectSpectatorIntent(
  ctx: IServerMatchHostIntentContext,
  envelope: IIntent,
): Promise<readonly IServerMessage[] | null> {
  let seats: readonly IMatchSeat[];
  let mayRule: boolean;
  try {
    const meta = await ctx.store.getMatchMeta(ctx.matchId);
    seats = meta.seats ?? [];
    // Whether it may be done in this battle is asked with the order's kind.
    mayRule =
      (envelope.intent.kind === 'RevealUnit' ||
        envelope.intent.kind === 'GmCorrection' ||
        (envelope.intent.kind === 'DeclareResult' &&
          envelope.intent.side === undefined) ||
        isAwayIntent(envelope.intent)) &&
      hostsAsWatcher(meta, envelope.playerId);
  } catch {
    // No seat metadata — cannot classify the player. Fall through to
    // the normal intent path rather than blocking a legitimate intent.
    return null;
  }
  if (!isSpectatorPlayer(seats, envelope.playerId) || mayRule) {
    return null;
  }
  const err = errorMessage(
    ctx,
    'INVALID_INTENT',
    'spectator-cannot-act',
    envelope,
  );
  ctx.sendRefusal(err);
  return [err];
}
