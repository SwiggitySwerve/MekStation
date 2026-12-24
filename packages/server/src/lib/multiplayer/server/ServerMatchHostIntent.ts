import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IAuthorizedViewer } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import type {
  IMatchMeta,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';
import type {
  JournalAuthorityRecovery,
  ShadowComparisonRecord,
} from '@/lib/multiplayer/server/matchJournalAuthority';
import type { IDecideCommandBatchDeps } from '@/lib/multiplayer/server/matchJournalAuthority';
import type { MatchRollbackBlockedReason } from '@/lib/multiplayer/server/matchRollbackReaderSelection';
import type { AcceptedIntentTracker } from '@/lib/multiplayer/server/reconnection/AcceptedIntentTracker';
import type { IntentRateLimiter } from '@/lib/multiplayer/server/reconnection/IntentRateLimiter';
import type { IServerMatchHostCaptureContext } from '@/lib/multiplayer/server/ServerMatchHostCaptureContext';
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';
import type {
  IEventMessage,
  IIntent,
  IServerMessage,
} from '@/types/multiplayer/Protocol';

import {
  readUnitOwners,
  unitCommander,
} from '@/lib/multiplayer/coopUnitControl';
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
import {
  commandRequestFromIntent,
  readActorUnitId,
} from '@/lib/multiplayer/server/ServerMatchHostIntentClaims';
import { sideOfPlayer } from '@/lib/multiplayer/server/sideAssignments';
import { GameStatus } from '@/types/gameplay/GameSessionInterfaces';
import {
  intentHasForbiddenDiceField,
  RETRY_PENDING_ADMISSION,
} from '@/types/multiplayer/Protocol';
import {
  prepareEventForSerialization,
  UnreadableStoredEventError,
} from '@/utils/gameplay/gameEvents/serialization';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import type { ICommandRejectionAuditPort } from './audit/CommandRejectionAudit';
import type { MatchViewerHead } from './matchViewerHead';

import {
  runLegacyShadowComparison,
  shadowAudienceInput,
} from './journalAuthorityShadow';
import { markMatchCompleted } from './matchCompletion';
import { admitMatchIntent } from './matchIntentIdentity';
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

/** Per-host journal-authority handle. Absent / disabled = live dispatch. */
export interface IJournalAuthorityHostHandle {
  readonly enabled: boolean;
  /** A committed batch still awaiting verified adoption and publication. */
  readonly pendingCommandId?: string;
  readonly shadow: boolean;
  readonly decideDeps: IDecideCommandBatchDeps;
  readonly d6: () => number;
  replaceSession(session: InteractiveSession): void;
  markDivergence(commandId: string): void;
  setLastBroadcastSeq(sequence: number): void;
  publishDurableCombatOutcome(): Promise<void>;
  recordRecovery(recovery: JournalAuthorityRecovery | null): void;
  recordShadowComparison(record: ShadowComparisonRecord): void;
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
  /** M-H3: refusal text naming the active pause cause. */
  readonly pauseRefusal?: string;
  readonly sendRefusal: (message: IServerMessage) => void;
  readonly broadcastEvent: (message: IEventMessage) => Promise<void>;
  /** Undelivered-only broadcast for the outbox resume pass (7.1); optional for test contexts, production always supplies it. */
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
   * harden-multiplayer-transport (M2) — per-connection token-bucket
   * rate limiter (design D6). Heartbeats and replay traffic never
   * reach `handleIntent`, so routing every intent through this limiter
   * exempts them automatically.
   */
  readonly rateLimiter: IntentRateLimiter;
  /**
   * harden-multiplayer-transport (M2) — per-match accepted-intent-id
   * set for replay-attack detection (design D7).
   */
  readonly acceptedIntents: AcceptedIntentTracker;
  /**
   * Append-once rejection-audit sink (umbrella 18.2). Optional because a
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
 * Apply an intent.
 *
 * `connectionKey` identifies the inbound socket so the per-connection
 * rate limiter (design D6) can debit the right bucket. The WebSocket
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
    const err = errorMessage(
      ctx.matchId,
      'UNKNOWN_MATCH',
      'Match is closed',
      envelope.intentId,
    );
    ctx.sendRefusal(err);
    return [err];
  }

  if (
    envelope.intentId?.startsWith('coop-ai:') ||
    envelope.intentId?.startsWith(UNIT_CONTROL_INTENT_PREFIX)
  ) {
    const err = errorMessage(
      ctx.matchId,
      'AUTH_REJECTED',
      'server-command-only',
      envelope.intentId,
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

  // M3 (add-matchmaking-and-spectator) design D5 — a spectator can
  // never produce an `Intent`. The spectator surface renders no intent
  // controls, but the server independently rejects ANY intent from a
  // `kind: 'spectator'` seat — engine-mutating intents AND lobby
  // intents alike — so a hand-crafted envelope cannot act. No event is
  // appended. The check runs before lobby routing and before every
  // integrity gate so a spectator intent is rejected uniformly.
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
      ctx.matchId,
      'INTERNAL_ERROR',
      `rollback-reader-blocked:${ctx.rollbackBlockReason}`,
      envelope.intentId,
    );
    ctx.sendRefusal(err);
    return [err];
  }

  // A rebuild in progress refuses first; only a live stream consults the
  // branch port (inert without one). The admission projects its own view,
  // servedBranchId included, so a rebuilt host is admitted on its branch.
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
  if (admission.kind === 'refused') {
    return rejectCommand(
      ctx,
      envelope,
      viewer,
      admission.code,
      admission.diagnostic,
    );
  }
  if (admission.kind === 'committed' && ctx.journalAuthority?.enabled) {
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
    ctx.journalAuthority?.enabled !== true
  ) {
    return rejectCommand(
      ctx,
      envelope,
      viewer,
      'DUPLICATE_INTENT',
      'Intent id already accepted for this match',
    );
  }

  if (ctx.isPaused) {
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
    // Nothing legitimate is refused by this. The only production caller
    // of `handleIntent` is the raw client wire frame; GM corrections
    // never touch this host (nothing under `src/lib/interventions/`
    // references it), and the designed rewind is a replacement BRANCH
    // rather than a command on a finished match.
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
  if (ctx.journalAuthority?.enabled) {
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
  const headIndex = ctx.session.getSession().events.length;
  let newEvents: readonly IGameEvent[] = [];
  let shadowEvents: readonly IGameEvent[] = [];
  try {
    await ctx.session.withValidatedCommand(
      () => dispatchToEngine(ctx.session, envelope.intent),
      async (produced) => {
        requireIntentProgress(produced);
        // Include facts appended before this dispatch, such as domain lock
        // events. Validation must cover the same batch the cursor drains.
        shadowEvents = ctx.stampRollsOnNewEvents(ctx.peekNewEvents());
        newEvents = stampIntentIdOnNewEvents(
          envelope.intentId,
          shadowEvents,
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
      e instanceof Error ? e.message : 'Engine rejected intent',
    );
  }

  // Only a readable batch can advance the publication cursor. Its stamps
  // were included in validation, before retaining the live command state.
  ctx.drainNewEvents();
  if (ctx.journalAuthority?.shadow === true) {
    const audience = await shadowAudienceInput(ctx.store, ctx.matchId);
    runLegacyShadowComparison(ctx.journalAuthority, {
      liveSession: ctx.session,
      headIndex,
      liveEvents: shadowEvents,
      intent: envelope.intent,
      intentId: envelope.intentId,
      ...(audience !== null ? { audience } : {}),
    });
  }
  const published = await commitThenPublish({
    matchId: ctx.matchId,
    events: newEvents,
    intentId: envelope.intentId,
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
  const err = errorMessage(
    ctx.matchId,
    'AUTH_REJECTED',
    'player-mismatch',
    envelope.intentId,
  );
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
      commandRequestFromIntent(envelope.intent),
    );
    return { viewer };
  } catch (error) {
    if (error instanceof MembershipSourceUnavailableError) {
      // Do not look up or disclose a receipt before authorization. A client
      // that already knows its order committed can retry on a later heartbeat.
      const infra = {
        ...errorMessage(
          ctx.matchId,
          'INTERNAL_ERROR',
          error.message,
          envelope.intentId,
        ),
        ...(ctx.journalAuthority?.enabled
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
        ctx.matchId,
        'AUTH_REJECTED',
        `command refused: ${error.code}: ${error.message}`,
        envelope.intentId,
      );
      ctx.sendRefusal(err);
      return { refusal: [err] };
    }
    throw error;
  }
}

/** Whether the player owns, or stands in for the owner of, any mission unit. */
function commandsAnyUnit(
  meta: Pick<IMatchMeta, 'unitBootstrap'>,
  session: InteractiveSession,
  playerId: string,
): boolean {
  const owners = readUnitOwners(meta.unitBootstrap);
  const units = session.getSession().currentState.units;
  return Array.from(owners.keys()).some(
    (unitId) => unitCommander(owners, units, unitId) === playerId,
  );
}

/**
 * Refuses a unit-scoped command whose actor unit sits on a side the
 * caller does not hold, a concession for a side they do not play on, and
 * in a co-op mission a concession or phase advance from a caller who
 * commands no unit.
 *
 * Force-scope authorization cannot catch this and never could: a Move
 * names `unitId`, not `forceId`, so `commandRequestFromIntent` builds an
 * EMPTY force claim and the subset check passes trivially. The engine
 * cannot catch it either — `EngineIntentHandler` is
 * `(session, intent) => void`, so the dispatch layer never learns who
 * sent the command. Measured 2026-08-26: without this, a seated opponent
 * moved a Player-side mech and the host committed it (movement_declared
 * + movement_locked, position changed).
 *
 * Both halves come from records the server already owns —
 * `sideAssignments` is its own note of which side it gave a player, and
 * every unit in engine state carries its side — so nothing new has to be
 * threaded through the wire to make the comparison.
 *
 * Deliberately narrow in three ways. Co-op campaign matches are exempt,
 * because there both players' mechs sit on one shared side and a side
 * check would refuse a teammate their own roster. A co-op mission compares
 * the unit's current commander instead of its side. Server-internal callers are
 * exempt:
 * they are the host acting, not a principal claiming scope. And a
 * refusal needs BOTH sides to resolve, so a match whose meta carries no
 * `sideAssignments` keeps its previous behaviour instead of becoming
 * newly unplayable — closing the measured hole without betting the
 * match on a lookup this change did not verify everywhere.
 */
async function refuseForeignUnitCommand(
  ctx: IServerMatchHostIntentContext,
  envelope: IIntent,
  verifiedPrincipalId: IntentVerifiedPrincipal,
  viewer: IAuthorizedViewer,
): Promise<readonly IServerMessage[] | null> {
  if (verifiedPrincipalId === SERVER_INTERNAL_INTENT_CALLER) return null;

  // A GM watching from Command HQ is a member of the mission, not a player
  // in it: ending a phase or the battle takes a unit of their own or one
  // they stand in for.
  if (
    envelope.intent.kind === 'AdvancePhase' ||
    envelope.intent.kind === 'Concede'
  ) {
    const meta = await ctx.store.getMatchMeta(ctx.matchId);
    if (
      meta.coopMission &&
      !commandsAnyUnit(meta, ctx.session, verifiedPrincipalId)
    )
      return rejectCommand(
        ctx,
        envelope,
        viewer,
        'INVALID_INTENT',
        envelope.intent.kind === 'Concede'
          ? 'side-not-played'
          : 'no-unit-commanded',
      );
  }

  if (envelope.intent.kind === 'Concede') {
    // Conceding for the other side would win the battle. In a co-op campaign
    // match everyone plays the `player` side, whatever seat they hold.
    const meta = await ctx.store.getMatchMeta(ctx.matchId);
    const played = meta.coopCampaign
      ? 'player'
      : sideOfPlayer(meta.sideAssignments, verifiedPrincipalId);
    return played === envelope.intent.side
      ? null
      : rejectCommand(
          ctx,
          envelope,
          viewer,
          'INVALID_INTENT',
          'side-not-played',
        );
  }

  const actorUnitId = readActorUnitId(envelope.intent);
  if (
    envelope.intent.kind === 'AdvancePhase' &&
    envelope.intent.firstMover !== undefined
  ) {
    const winner = pendingInitiativeWinner(ctx.session.getSession());
    const meta = await ctx.store.getMatchMeta(ctx.matchId);
    const caller =
      meta?.coopCampaign || meta?.coopMission
        ? 'player'
        : sideOfPlayer(meta?.sideAssignments, verifiedPrincipalId);
    if (!winner || caller !== winner)
      return rejectCommand(
        ctx,
        envelope,
        viewer,
        'INVALID_INTENT',
        'initiative-not-owned',
      );
    return null;
  }
  if (actorUnitId === null) return null;

  const unitSide =
    ctx.session.getSession().currentState.units[actorUnitId]?.side;
  if (unitSide === undefined) {
    return rejectCommand(
      ctx,
      envelope,
      viewer,
      'INVALID_INTENT',
      'unit-unavailable',
    );
  }

  const meta = await ctx.store.getMatchMeta(ctx.matchId);

  // Co-op pools every deploying player's units onto the shared `player`
  // side while a guest still sits in a `bravo` seat, so side stops being
  // an ownership signal and a side check reads a teammate as an intruder
  // — locking the guest out of the entire roster. What DOES express
  // ownership there is the per-unit map `ownsCoopUnit` was written for,
  // and it cannot be consulted from here: `coopSeats` never leave
  // `composeCoopEncounter`. Until that map reaches the host, co-op unit
  // commands are unconstrained, exactly as they were before this guard.
  if (meta?.coopCampaign) return null;

  // In a mission teammates share a side too, but each unit has one
  // commander at a time: its owner, or the teammate standing in for them.
  // Fail closed, so a GM without units and an unowned unit are refused.
  if (meta?.coopMission) {
    const commander = unitCommander(
      readUnitOwners(meta.unitBootstrap),
      ctx.session.getSession().currentState.units,
      actorUnitId,
    );
    if (commander === verifiedPrincipalId) return null;
  } else {
    const callerSide = sideOfPlayer(meta?.sideAssignments, verifiedPrincipalId);
    if (callerSide === undefined) return null;
    if (callerSide === unitSide) return null;
  }

  return rejectCommand(
    ctx,
    envelope,
    viewer,
    // Match unknown-unit and engine refusals: ownership must not reveal a hidden unit's existence.
    'INVALID_INTENT',
    'unit-not-owned',
  );
}

/**
 * M3 design D5 — reject an intent that originates from a
 * `kind: 'spectator'` seat. Returns the broadcast `Error` list when the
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
  try {
    const meta = await ctx.store.getMatchMeta(ctx.matchId);
    seats = meta.seats ?? [];
  } catch {
    // No seat metadata — cannot classify the player. Fall through to
    // the normal intent path rather than blocking a legitimate intent.
    return null;
  }
  if (!isSpectatorPlayer(seats, envelope.playerId)) {
    return null;
  }
  const err = errorMessage(
    ctx.matchId,
    'INVALID_INTENT',
    'spectator-cannot-act',
    envelope.intentId,
  );
  ctx.sendRefusal(err);
  return [err];
}
