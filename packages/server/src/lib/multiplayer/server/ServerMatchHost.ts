/**
 * ServerMatchHost — server-side wrapper around one `InteractiveSession`.
 *
 * Responsibilities:
 *   - Own the lifetime of one `InteractiveSession` per active match.
 *   - Accept `Intent` envelopes, validate, dispatch into the engine.
 *   - Store the new events of an order, then send them to every connected
 *     socket, including the originator: clients drive their state from
 *     these frames, not from local optimism.
 *   - Own the dice. The engine rolls through a stable callback into the
 *     host's `IServerDiceRoller` (crypto-backed, or seeded for a debug
 *     match), and each order's rolls are stamped onto its events.
 *   - Expose `closeMatch` for clean shutdown.
 *
 * The heavy concerns live beside it: `ServerMatchSocketLifecycle`
 * (heartbeats), `ServerMatchBroadcaster`, `ServerMatchHostCapture`,
 * `ServerMatchHostOutcomePublisher` and the `ServerMatchHost*` function
 * modules for replay, intents, lobby and reconnects.
 * `ServerMatchHostContexts` assembles the contexts those functions take.
 */

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IAdaptedUnit } from '@/engine/types';
import type { CampaignSyncSession } from '@/lib/multiplayer/server/CampaignSyncSession';
import type { IServerDiceRoller } from '@/lib/multiplayer/server/IServerDiceRoller';
import type { IReconnectRequestEnvelope } from '@/lib/p2p/gameSessionEnvelope';
import type {
  IReconnectChannel,
  ReconnectResponseChannel,
} from '@/lib/p2p/reconnectResponse';
import type {
  IGameEvent,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IPlayerRef } from '@/types/multiplayer/Player';

import {
  recordIsClosed,
  refuseFogSocket,
  socketRefusal,
} from '@/lib/multiplayer/server/fogMatchAdmission';
import { readWentBackTo } from '@/lib/multiplayer/server/history/activatedRewindPath';
import {
  hasPublicationOutbox,
  hasViewerDeliveryAcknowledgementStore,
  hasViewerDeliveryStore,
  type IMatchMeta,
  type IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';
import { getDefaultPlayerStore } from '@/lib/multiplayer/server/InMemoryPlayerStore';
import {
  getJournalAuthorityAdmissionRefusal,
  isJournalAuthorityBaselineStore,
  productionJournalAuthorityPrivacyGates,
  resolveJournalAuthorityForNewMatch,
  type IJournalAuthorityAdmissionRefusal,
  type IJournalAuthorityPrivacyGateWiring,
} from '@/lib/multiplayer/server/journalAuthorityAdmission';
import {
  holdsAutoReleasableSpectatorSeat,
  removeSpectatorSeat,
} from '@/lib/multiplayer/server/lobby/spectatorSeats';
import {
  MATCH_BASELINE_BRANCH_ID,
  MATCH_BASELINE_FIRST_GENERATION,
  digestRetainedMatchHistory,
  isLivePathBranchId,
} from '@/lib/multiplayer/server/matchAuthorityBaseline';
import { markMatchCompleted } from '@/lib/multiplayer/server/matchCompletion';
import {
  getCombatJournalAuthorityMode,
  type IMatchJournalAuthorityHead,
  type JournalAuthorityRecovery,
} from '@/lib/multiplayer/server/matchJournalAuthority';
import {
  selectMatchRollbackReader,
  type MatchRollbackBlockedReason,
  type MatchRollbackReaderDecision,
} from '@/lib/multiplayer/server/matchRollbackReaderSelection';
import {
  MAX_VIEWER_UNACKED,
  ViewerDeliveryCursors,
} from '@/lib/multiplayer/server/projection/ViewerDeliveryCursors';
import { publishDurableCombatOutcome } from '@/lib/multiplayer/server/publishDurableCombatOutcome';
import { AcceptedIntentTracker } from '@/lib/multiplayer/server/reconnection/AcceptedIntentTracker';
import {
  migrateHostIfNeeded,
  returnToFirstHost,
  type IHostMigrationResult,
} from '@/lib/multiplayer/server/reconnection/HostMigration';
import { IntentRateLimiter } from '@/lib/multiplayer/server/reconnection/IntentRateLimiter';
import { PendingPeerTracker } from '@/lib/multiplayer/server/reconnection/PendingPeerTracker';
import { SeededDiceRoller } from '@/lib/multiplayer/server/RollCapture';
import {
  isSaturated,
  ServerMatchBroadcaster,
} from '@/lib/multiplayer/server/ServerMatchBroadcaster';
import {
  buildIntentContext,
  buildLobbyContext,
  buildReconnectContext,
  buildReplayContext,
  type IServerMatchHostInternals,
} from '@/lib/multiplayer/server/ServerMatchHostContexts';
import { drainNewEvents } from '@/lib/multiplayer/server/ServerMatchHostEngineDispatch';
import { ServerMatchHostOutcomePublisher } from '@/lib/multiplayer/server/ServerMatchHostOutcomePublisher';
import {
  buildPauseSnapshot,
  maybeMarkPlayerPending,
  maybeResume,
  pauseRefusalReason,
} from '@/lib/multiplayer/server/ServerMatchHostReconnectLifecycle';
import {
  bindReconnectChannel,
  getEventsFromSeq,
  handleReconnectRequest,
  handleSessionJoin,
  sendJoinClose,
  sendReplay,
} from '@/lib/multiplayer/server/ServerMatchHostReplay';
import { ServerMatchSocketLifecycle } from '@/lib/multiplayer/server/ServerMatchSocketLifecycle';
import { sideAssignmentsOfSeats } from '@/lib/multiplayer/server/sideAssignments';
import {
  matchLogStorage,
  type MatchLogStorage,
} from '@/lib/p2p/matchLogStorage';
import { readServerCustomCombatDefinition } from '@/services/units/serverCustomCombatDefinition';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { GameSide, GameStatus } from '@/types/gameplay/GameSessionInterfaces';
import { isPlayingSeat } from '@/types/multiplayer/Lobby';
import {
  HEARTBEAT_TIMEOUT_MS,
  type IErrorCode,
  type IIntent,
  type IEventMessage,
  type IMatchPaused,
  type IServerMessage,
  type IWentBackTo,
  type ILobbyUpdated,
  AWAY_ANSWERED_MS,
  AWAY_QUESTION_MS,
  GIVES_UP,
  nowIso,
  RECONNECTING_MS,
  RETRY_COMMITTED_ORDER,
  RETRY_PENDING_ADMISSION,
} from '@/types/multiplayer/Protocol';
import { itemAt } from '@/utils/indexed';
import { logger } from '@/utils/logger';

import type { IPlayerPresence } from './playerPresence';
import type { IMatchSocket } from './ServerMatchSocketTypes';

import {
  selectCommandRejectionAudit,
  type ICommandRejectionAuditPort,
} from './audit/CommandRejectionAudit';
import { getCampaignHostRegistry } from './CampaignHostRegistry';
import { driveCoopOpponent } from './CoopOpponentDriver';
import { bindViewerDeliveryPersist } from './DurableMatchStore.viewerDelivery';
import { FogFrames } from './fogFrames';
import { FogStreamChanges } from './fogStreamChanges';
import { awayFor } from './givingUp';
import { holdsNamedSeat } from './lobby/lobbyPresence';
import {
  launchedUnits,
  ownPicks,
  picksUnitsInLobby,
} from './lobby/sealedPicks';
import { updateMatchSeats } from './lobby/seatUpdate';
import { lobbyUpdate } from './lobbyUpdate';
import { admitMatchIntent } from './matchIntentIdentity';
import {
  deriveMatchJournalAuthorityStartedHead,
  type IMatchJournalAuthorityStartedHead,
} from './matchJournalAuthorityStartedDerived';
import { digestRecordedState } from './matchRecord';
import { proveRewoundEffectiveGeneration } from './matchRewoundRollbackGeneration';
import { metaRevision } from './matchRoomCodes';
import {
  buildMatchHostBootstrapFromMeta,
  deriveServerAdaptedUnits,
  recoverServerInteractiveSession,
  resolveRecoveredRandomSeed,
} from './matchUnitBootstrap';
import { matchViewerHead } from './matchViewerHead';
import { orderStatus, orderReceiptMessage } from './orderStatus';
import { PlayerClocks } from './PlayerClocks';
import {
  countVotes,
  isAwayIntent,
  withoutAbsence,
  withSilentPlayer,
} from './ServerMatchHostAway';
import {
  bindBootstrapMatchId,
  buildHostSession,
  type IHandedOverBattle,
  type IMatchHostBootstrap,
} from './ServerMatchHostBootstrap';
import { ServerMatchHostCapture } from './ServerMatchHostCapture';
import {
  decideCommandBatch,
  digestCommandPostState,
} from './ServerMatchHostDecision';
import {
  recordDeviceChange,
  type IDeviceChange,
} from './ServerMatchHostDeviceChange';
import {
  broadcastEvent as broadcastEventWithContext,
  broadcastUndeliveredEvent as broadcastUndeliveredEventWithContext,
  persistInitialEvents,
} from './ServerMatchHostEvents';
import { HeldOrder } from './ServerMatchHostHeldOrder';
import { handleIntent as handleIntentWithContext } from './ServerMatchHostIntent';
import {
  commitJournalAuthorityCommand,
  resumeCommittedCommand,
} from './ServerMatchHostJournalAuthority';
import { commitLegacyCommand } from './ServerMatchHostLegacyCommand';
import {
  concedeSides,
  handleLobbyIntent as handleLobbyIntentWithContext,
  type ForfeitAdmission,
  type IPreparedBattle,
} from './ServerMatchHostLobbyIntents';
import { resumePendingPublications } from './ServerMatchHostPublication';
import {
  readEffectiveRewindBranchId,
  rebuildHostFromActivatedBranch,
  type IRewindRebuildHost,
  type IRewindRebuildRequest,
} from './ServerMatchHostRewindRebuild';
import { ServerMatchHostUnitControl } from './ServerMatchHostUnitControl';

type ReconnectMetadataReader = Pick<MatchLogStorage, 'getMatchMetadata'>;

// Re-exported for external consumers (e.g. websocket upgrade handler) so the
// canonical home (`ServerMatchSocketTypes`) doesn't force a path change.
export type { IMatchSocket } from './ServerMatchSocketTypes';

import {
  AuthorizedViewerError,
  AuthorizedViewerResolver,
  type IAuthorizedViewer,
} from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import { mintVerifiedPrincipal } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import { MatchSeatMembershipSource } from '@/lib/multiplayer/server/authorization/MatchSeatMembershipSource';

/** In `lostConnections`: whoever has not joined yet; no player id is empty. */
const NOBODY_YET = '';

/**
 * Whether the answer has the client repeat this very order by itself. It also
 * holds the errors of the server's own orders, which no client repeats.
 */
const toldToRepeat = (
  answer: readonly IServerMessage[],
  orderId: string,
): boolean =>
  answer.some(
    (message) =>
      message.kind === 'Error' &&
      message.intentId === orderId &&
      (message.recoveryAction === RETRY_COMMITTED_ORDER ||
        message.recoveryAction === RETRY_PENDING_ADMISSION),
  );

export class ServerMatchHost {
  private readonly viewerResolver: AuthorizedViewerResolver;

  private readonly broadcaster = new ServerMatchBroadcaster();
  private readonly intentConnections = new Map<string, IMatchSocket>();
  private readonly socketReaderMaxVersions = new WeakMap<
    IMatchSocket,
    number
  >();
  private readonly lifecycle: ServerMatchSocketLifecycle;
  private readonly fogFrames: FogFrames;
  private readonly fogStreamChanges: FogStreamChanges;
  /** Per-viewer gapless delivery numbering. */
  private readonly deliveryCursors: ViewerDeliveryCursors;
  private session: InteractiveSession;
  private lastBroadcastSeq: number;
  private closed = false;
  private divergenceDetected = false;
  private lastJournalRecovery: JournalAuthorityRecovery | null = null;
  private readonly heldOrder = new HeldOrder();
  private journalAuthorityEnabled: boolean;
  private admissionRefusal: IJournalAuthorityAdmissionRefusal | null;
  private readonly rollbackBlockReason: MatchRollbackBlockedReason | null;
  /**
   * Where a terminal command refusal is recorded. Resolved once per host: the
   * selection reads process configuration, not per-match state.
   */
  private readonly commandRejectionAudit: ICommandRejectionAuditPort | null;
  private readonly journalRandomSeed: number;
  private readonly journalDiceSeed: number;
  private journalPlayerUnits: readonly IAdaptedUnit[];
  private journalOpponentUnits: readonly IAdaptedUnit[];
  /**
   * Cache of `playerId -> IPlayerRef` so OccupySeat intents can resolve a
   * display name. `admitSocket` fills it from the name the player signed in
   * with.
   */
  private readonly playerRefs = new Map<string, IPlayerRef>();

  /**
   * Awaited players of a co-op mission, each with a grace timer, and of a
   * match that names no unit owners, without one. Cleared on reconnect, when
   * somebody else plays for them, or on `closeMatch` (via `clearAll`).
   */
  private readonly pendingPeers = new PendingPeerTracker();

  /**
   * While at least one human seat is `pending`, the host pauses
   * engine-mutating intents (`Move`, `Attack`, `AdvancePhase`,
   * `Concede`). Lobby intents, including the decisions about who is away,
   * are still allowed.
   */
  private isPaused = false;
  private opponentEpoch = 0;
  /** An order in effect whose delivery still needs a successful outbox drain. */
  private unsentOrder?: string;
  /** A computer fault, recoverable automatically only for a saved order. */
  private opponentFault?: { readonly order: string | undefined };

  /**
   * A saved order can be waiting for adoption or for delivery. The computer
   * must not play past either. Other faults wait for a player to return.
   */
  private get opponentFaulted(): boolean {
    if (!this.opponentFault) return false;
    const { order } = this.opponentFault;
    return (
      order === undefined ||
      order === this.pendingJournalCommandId ||
      order === this.unsentOrder
    );
  }

  private set opponentFaulted(faulted: boolean) {
    this.opponentFault = faulted
      ? { order: this.pendingJournalCommandId ?? this.unsentOrder }
      : undefined;
  }

  /** True once after the order behind a halt has been sent or removed. */
  private claimEndOfHalt(): boolean {
    if (this.closed || !this.opponentFault || this.opponentFaulted)
      return false;
    this.opponentFault = undefined;
    return true;
  }

  private campaignPause: CampaignSyncSession | null = null;
  private releaseCampaignPause: (() => void) | undefined;

  /** Source roller, per-intent `RollCapture` swap and per-event stamping. */
  private capture: ServerMatchHostCapture;
  /** Only an explicitly seeded debug host may reseed its dice after rewind. */
  private readonly seededRewindDice: boolean;

  /**
   * Safety net for the server-side `CombatOutcomeReady` publish, at most once
   * per match. The host calls `tryPublish()` from `closeMatch` and the
   * `ForfeitMatch` path.
   */
  private outcomePublisher: ServerMatchHostOutcomePublisher;

  /**
   * Token-bucket intent rate limiter. Each connection gets its own bucket
   * keyed by socket identity.
   */
  private readonly rateLimiter = new IntentRateLimiter();

  /**
   * Accepted intent ids, for replay-attack detection. Rebuilt from the event
   * log when a match is recovered on server restart so the replay window does
   * not reopen.
   */
  private acceptedIntents = new AcceptedIntentTracker();
  /** Viewers who must resync from the rewound head, ignoring lastSeq. */
  private readonly rewindResyncViewers = new Set<string>();
  /** After rewind, replay never walks the superseded store tail. */
  private rewindReplayCeiling: number | null = null;
  /**
   * Branch this host serves after a successful rewind rebuild or boot
   * fold. Null = root/baseline live-path identity. Admission treats
   * this as the live path so post-rewind commands can extend it.
   */
  private liveServedBranchId: string | null = null;
  /** Where the last rewind led; undefined in a battle never rewound. */
  private wentBackTo: IWentBackTo | undefined;
  /**
   * A committed rewind whose live rebuild failed before the host
   * claimed the branch. The next command or join retries it; a restart
   * heals it through the boot fold, so it is never persisted.
   */
  private pendingRewindRebuild: IRewindRebuildRequest | null = null;
  private openingSaved: Promise<void>;
  /**
   * True while the players choose their units: `session` is then an empty
   * battle that is not stored, and the launch puts the real one in its place.
   */
  private opensAtLaunch: boolean;

  /**
   * Construct directly from an existing `InteractiveSession`. Used by tests
   * and by the factories once they have a session ready.
   *
   * A caller that pre-built the session is responsible for wiring the host's
   * `dispatchD6Roller` into the `InteractiveSession` constructor, or the
   * engine falls back to its default `Math.random`. Prefer
   * `ServerMatchHost.create()`, which threads the dice plumbing.
   */
  constructor(
    public readonly matchId: string,
    private readonly store: IMatchStore,
    session: InteractiveSession,
    sourceRoller?: IServerDiceRoller,
    options: {
      readonly recovered?: boolean;
      readonly journalAuthority?: boolean;
      readonly randomSeed?: number;
      readonly diceSeed?: number;
      readonly playerUnits?: readonly IAdaptedUnit[];
      readonly opponentUnits?: readonly IAdaptedUnit[];
      readonly privacyGates?: IJournalAuthorityPrivacyGateWiring;
      readonly opensAtLaunch?: boolean;
      /** Recovery-only decision from immutable durable facts. */
      readonly rollbackReader?: MatchRollbackReaderDecision;
    } = {},
  ) {
    this.session = session;
    this.deliveryCursors = new ViewerDeliveryCursors(
      bindViewerDeliveryPersist(matchId, store),
    );
    this.fogFrames = new FogFrames({
      matchId,
      read: this.getEventsFromSeq,
    });
    this.viewerResolver = new AuthorizedViewerResolver(
      new MatchSeatMembershipSource(store),
    );
    this.fogStreamChanges = new FogStreamChanges(
      matchId,
      store,
      this.viewerResolver,
    );
    this.commandRejectionAudit = selectCommandRejectionAudit();
    const sessionEvents = session.getSession().events;
    this.opensAtLaunch = options.opensAtLaunch === true;
    if (options.recovered) {
      const rollbackReader = options.rollbackReader ?? {
        kind: 'blocked' as const,
        reason: 'recovery-selection-missing' as const,
      };
      this.journalAuthorityEnabled =
        rollbackReader.kind === 'journal-compatible';
      this.admissionRefusal = null;
      this.rollbackBlockReason =
        rollbackReader.kind === 'blocked' ? rollbackReader.reason : null;
    } else {
      const resolved = this.opensAtLaunch
        ? { enabled: false, refusal: null }
        : this.resolveJournalAuthority(
            options.journalAuthority === true,
            sessionEvents,
            options.privacyGates,
          );
      this.journalAuthorityEnabled = resolved.enabled;
      this.admissionRefusal = resolved.refusal;
      this.rollbackBlockReason = null;
    }
    this.journalRandomSeed = options.randomSeed ?? 0xc0ffee;
    this.journalDiceSeed = options.diceSeed ?? 0;
    this.journalPlayerUnits = options.playerUnits ?? [];
    this.journalOpponentUnits = options.opponentUnits ?? [];
    this.capture = new ServerMatchHostCapture(sourceRoller);
    this.seededRewindDice = sourceRoller instanceof SeededDiceRoller;
    this.outcomePublisher = new ServerMatchHostOutcomePublisher(session);
    this.lifecycle = new ServerMatchSocketLifecycle({
      matchId: this.matchId,
      broadcaster: this.broadcaster,
      // Read as the heartbeat is sent: all that was handed over arrives first.
      owed: (socket, playerId) => ({
        deliverySequence: this.broadcaster.deliveredCursor(socket),
        streamGeneration: this.viewerHead(playerId)?.streamGeneration,
      }),
      onLastSocketDropped: (playerId) => {
        if (this.closed) return;
        this.lostConnections.start(playerId);
        // Fire-and-forget: the metadata lookup is async but socket close is sync.
        // A failure here just skips the degradation path; the match keeps running.
        // A lost host connection runs two independent paths: host migration keeps
        // privileged operations available, while the pause waits out the dropped
        // seat's grace window.
        this.opponentEpoch += 1;
        void this.queueCommand(() => this.handleSocketDropped(playerId)).catch(
          (error) => {
            logger.error('[ServerMatchHost] disconnect handling failed', error);
          },
        );
      },
    });
    if (options.recovered) {
      // Recovery: the session was rebuilt from the durable event log, so the
      // store already holds every event. Do NOT re-persist: set the broadcast
      // cursor to the tail and rebuild the replay-attack window from the log.
      this.lastBroadcastSeq =
        sessionEvents.length > 0
          ? itemAt(sessionEvents, sessionEvents.length - 1).sequence
          : -1;
      this.acceptedIntents = AcceptedIntentTracker.fromEventLog(sessionEvents);
      this.openingSaved = Promise.resolve();
    } else if (this.opensAtLaunch) {
      this.lastBroadcastSeq = -1;
      this.openingSaved = Promise.resolve();
    } else {
      // Fresh match: the engine appended `GameCreated` + `GameStarted`
      // during construction. Persist them BEFORE accepting any intents
      // so the store + the in-memory session never drift. A refused
      // save closes this host; the registry awaits `whenOpeningSaved`
      // and registers nothing on rejection.
      this.lastBroadcastSeq = -1;
      this.openingSaved = this.persistInitialEvents(sessionEvents);
      this.openingSaved.catch(this.failOpening);
    }
  }

  /** Whether a match without stored events is played through the journal. */
  private resolveJournalAuthority(
    requested: boolean,
    events: readonly IGameEvent[],
    gates?: IJournalAuthorityPrivacyGateWiring,
  ) {
    return resolveJournalAuthorityForNewMatch({
      matchId: this.matchId,
      store: this.store,
      requested,
      baseline: headFromLegacyEvents(
        this.matchId,
        events,
        MATCH_BASELINE_FIRST_GENERATION,
      ),
      gates:
        gates ??
        productionJournalAuthorityPrivacyGates(
          this.viewerResolver,
          this.deliveryCursors,
        ),
    });
  }

  /**
   * Builds the battle of a lobby whose players chose their own units. Nothing
   * is served or stored until `open`, so whatever fails before it only refuses
   * the launch.
   */
  private prepareBattle = async (
    meta: IMatchMeta,
  ): Promise<IPreparedBattle> => {
    const units = await launchedUnits(meta);
    const bootstrap = bindBootstrapMatchId(
      this.matchId,
      await buildMatchHostBootstrapFromMeta(
        { ...meta, unitBootstrap: units },
        { diceSeed: this.seededRewindDice ? this.journalDiceSeed : undefined },
      ),
    );
    const built = buildHostSession(bootstrap);
    return {
      units,
      revision: metaRevision(meta),
      open: async () => {
        const { events } = built.session.getSession();
        const journal = this.resolveJournalAuthority(
          resolveBootstrapJournalAuthority(bootstrap.journalAuthority),
          events,
        );
        this.journalAuthorityEnabled = journal.enabled;
        this.admissionRefusal = journal.refusal;
        this.journalPlayerUnits = bootstrap.playerUnits;
        this.journalOpponentUnits = bootstrap.opponentUnits;
        this.session = built.session;
        this.capture = new ServerMatchHostCapture(built.sourceRoller);
        this.capture.adoptExternalCaptureRef(built.captureRef);
        this.outcomePublisher = new ServerMatchHostOutcomePublisher(
          built.session,
        );
        this.opensAtLaunch = false;
        this.openingSaved = this.persistInitialEvents(events);
        this.openingSaved.catch(this.failOpening);
        await this.openingSaved;
      },
    };
  };

  /**
   * Settles when the opening events are stored (at once for a recovered
   * host); rejects with the store's or serializer's refusal, by which
   * time the host has already closed itself.
   */
  whenOpeningSaved = (): Promise<void> => this.openingSaved;

  /**
   * Builds a `ServerMatchHost` from a bootstrap blob; the production path for
   * a new match. Sets up the dice (crypto-backed by default;
   * `SeededDiceRoller` if `bootstrap.diceSeed` is set) and threads a stable
   * indirection callback into the engine so per-intent `RollCapture` swaps
   * stay invisible to resolvers.
   */
  static create(
    matchId: string,
    store: IMatchStore,
    bootstrap: IMatchHostBootstrap,
  ): ServerMatchHost {
    const { session, sourceRoller, captureRef } = buildHostSession(
      bindBootstrapMatchId(matchId, bootstrap),
    );
    const host = new ServerMatchHost(matchId, store, session, sourceRoller, {
      journalAuthority: resolveBootstrapJournalAuthority(
        bootstrap.journalAuthority,
      ),
      randomSeed: bootstrap.randomSeed,
      diceSeed: bootstrap.diceSeed,
      playerUnits: bootstrap.playerUnits,
      opponentUnits: bootstrap.opponentUnits,
      privacyGates: bootstrap.privacyGates,
      opensAtLaunch: bootstrap.opensAtLaunch,
    });
    // Re-route the host's capture pointer through the ref the engine
    // callback closed over, so per-intent swaps stay invisible.
    host.capture.adoptExternalCaptureRef(captureRef);
    return host;
  }

  /**
   * Build a `ServerMatchHost` for a match recovered from the durable store on
   * server startup. The caller has already replayed the stored event log into
   * `session`. The initial-event persist is skipped (the events are stored)
   * and the replay-attack window is rebuilt from the log.
   *
   * A reconnecting client's `SessionJoin` with its `lastSeq` then gets the
   * missing events through the ordinary replay path.
   */
  static async recover(
    matchId: string,
    store: IMatchStore,
    session: InteractiveSession,
  ): Promise<ServerMatchHost> {
    const rollbackReader = await selectRecoveredMatchRollbackReader(
      matchId,
      store,
      session,
    );
    const mission = (await store.getMatchMeta(matchId)).coopMission;
    const state = session.getSession();
    // A co-op mission's bound built-ins rebuild from their assigned copies.
    const units = await deriveServerAdaptedUnits(
      state,
      readServerCustomCombatDefinition,
      mission,
    );
    // Hydration does not roll dice. The callback starts after host construction
    // and reads its current capture, including each per-intent buffer swap.
    const recovered = await recoverServerInteractiveSession(
      state,
      readServerCustomCombatDefinition,
      () => host.capture.d6(),
      mission,
    );
    const host = new ServerMatchHost(matchId, store, recovered, undefined, {
      recovered: true,
      rollbackReader,
      randomSeed: resolveRecoveredRandomSeed(state.config.seed),
      playerUnits: units.filter((unit) => unit.side === GameSide.Player),
      opponentUnits: units.filter((unit) => unit.side !== GameSide.Player),
    });
    if (mission) {
      await host.unitControl.load();
      await host.bindCampaignPause(mission.sessionId);
    }
    // Pass 0 for terminal combat: a crash after the terminal transaction but
    // before notification resumes from the row before this host accepts work.
    if (!(await host.publishDurableCombatOutcome())) host.sendUnsentLater();
    return host;
  }

  /**
   * Reload persisted delivery slots and their applied receipts. A store
   * without the delivery port, or a slot load error, leaves the mapping
   * empty so SessionJoin falls back to a full replay. Missing/unreadable
   * receipts leave only that viewer's restored slots unacked. A receipt past
   * the restored slots shows that the last ones were lost.
   */
  restorePersistedViewerDeliveries = async (): Promise<void> => {
    if (await this.startOldBattleAgain()) return;
    if (!hasViewerDeliveryStore(this.store)) return;
    try {
      // With hidden information the launch ends the storing of numbers, and
      // the first join after a restart starts them again in any case.
      const { config } = await this.store.getMatchMeta(this.matchId);
      if (config?.fogOfWar === true) this.deliveryCursors.loseNumbers(null);
      const rows = await this.store.listViewerDeliveryRecords(this.matchId);
      this.deliveryCursors.loadFromRecords(rows);
      if (!hasViewerDeliveryAcknowledgementStore(this.store)) return;
      for (const playerId of Array.from(
        new Set(rows.map((row) => row.playerId)),
      )) {
        const issued = this.deliveryCursors.issued(playerId);
        // Noncontiguous records were rejected: their receipt cannot name
        // any slot in this restored stream either.
        if (issued === 0) continue;
        try {
          const ack = await this.store.getViewerDeliveryAcknowledgement(
            this.matchId,
            playerId,
          );
          if (
            ack !== null &&
            ack.matchId === this.matchId &&
            ack.playerId === playerId &&
            Number.isSafeInteger(ack.deliverySequence) &&
            ack.deliverySequence >= 0
          ) {
            if (ack.deliverySequence < issued)
              this.deliveryCursors.acknowledge(playerId, ack.deliverySequence);
            else this.deliveryCursors.loseNumbers(playerId);
          }
        } catch (error) {
          logger.warn(
            '[ServerMatchHost] viewer ack restore failed; this viewer remains unacked',
            error,
          );
        }
      }
    } catch (error) {
      logger.warn(
        '[ServerMatchHost] viewer delivery restore failed; resume will fall back to a full replay',
        error,
      );
      this.deliveryCursors.loseNumbers(null);
    }
  };

  /**
   * After the battle was loaded, number every viewer of an old battle from
   * zero, so each of their tabs is sent the whole battle. False for a later
   * battle, which this leaves alone. Old is a battle from before units took
   * turns, and one that is not known to be numbered in the live order only: a
   * tab may come back with a number that names another event now.
   *
   * Release v2.1.3 also numbered refused moves for the enemy. They are no
   * longer sent, so a client would wait for such a number. Doing this only
   * for those who were numbered one would tell them of a hidden action.
   */
  startOldBattleAgain = async (): Promise<boolean> => {
    const { sequencedTurns } = this.session.getSession().currentState;
    if (sequencedTurns && (await this.numbersInLiveOrder())) return false;
    this.deliveryCursors.startAgain();
    return true;
  };

  private numbersInLiveOrder = async (): Promise<boolean> => {
    try {
      const meta = await this.store.getMatchMeta(this.matchId);
      return meta.numbersInLiveOrder === true;
    } catch {
      return false;
    }
  };

  /**
   * Rebuild the live engine from the activated rewind branch. The
   * commit route calls this after `kind === 'committed'`. A failure
   * still rejects; one before the branch claim leaves the rebuild
   * pending.
   */
  rebuildFromActivatedBranch = (
    input: IRewindRebuildRequest,
  ): Promise<void> => {
    this.opponentEpoch += 1;
    return this.queueCommand(async () => {
      // A closed host serves nobody and a restart folds the branch, so
      // a rebuild here would only rewrite a dead session. Checked inside
      // the queue: the host may close while this waits its turn.
      if (this.closed) return;
      await this.runRewindRebuild(input);
      await this.settleUnitControl();
      await this.waitAgain();
      await this.driveOpponent();
    });
  };

  /**
   * Run one rebuild and record what it left. Pending only when the
   * host still serves another branch: after the claim the rebuilt
   * session is authoritative, and folding it again would drop every
   * event appended since.
   */
  private async runRewindRebuild(
    input: IRewindRebuildRequest,
    joining?: IMatchSocket,
  ): Promise<void> {
    try {
      await rebuildHostFromActivatedBranch(
        this.rewindRebuildPort(joining),
        input,
      );
      this.pendingRewindRebuild = null;
    } catch (error) {
      this.pendingRewindRebuild =
        this.liveServedBranchId === input.branchId ? null : input;
      throw error;
    }
  }

  /**
   * Inside the command queue, retry a pending rebuild the same
   * way the commit route ran it. A pending branch the stream has since
   * left is dropped (that correction's own rebuild owns it). A failed
   * retry stays pending and the admission keeps answering STALE_BRANCH.
   */
  private async retryPendingRewindRebuild(
    joining?: IMatchSocket,
  ): Promise<void> {
    const pending = this.pendingRewindRebuild;
    if (pending === null || this.closed) return;
    try {
      if (readEffectiveRewindBranchId(this.matchId) !== pending.branchId) {
        this.pendingRewindRebuild = null;
        return;
      }
      this.opponentEpoch += 1;
      await this.runRewindRebuild(pending, joining);
    } catch (error) {
      logger.warn(
        '[ServerMatchHost] pending rewind rebuild retry failed; commands stay refused until it succeeds',
        error,
      );
      return;
    }
    await this.settleUnitControl();
    await this.waitAgain();
    await this.driveOpponent();
  }

  /**
   * Bound ReplayChunk to the activated head after a rewind fold
   * (live rebuild or boot). The store tail stays in place.
   */
  boundReplayToEffectiveHead = (sequence: number): void => {
    this.rewindReplayCeiling = sequence;
  };

  /** Only committed work can extend a rebuilt branch. The legacy drain
   * cursor can advance before storage accepts a batch. */
  private extendRewindReplay(sequence: number): void {
    if (
      this.rewindReplayCeiling !== null &&
      sequence > this.rewindReplayCeiling
    )
      this.rewindReplayCeiling = sequence;
  }

  /**
   * Make these viewers' next join replay from the rebuilt head, ignoring
   * the `lastSeq` they quote: it names the superseded stream. The mark
   * lives in memory, so boot recovery sets it again for a host it
   * folds onto an activated branch.
   */
  markViewersForResync = (playerIds: readonly string[]): void => {
    this.rewindResyncViewers.clear();
    for (const playerId of playerIds) {
      this.rewindResyncViewers.add(playerId);
    }
  };

  /**
   * Branch the host actually serves. Null means the live-path identity
   * (root / baseline). The admission view projects this; it is not
   * the store's effective head (that can move before rebuild).
   */
  servedBranchId = (): string | null => this.liveServedBranchId;

  private viewerHead(playerId: string) {
    return matchViewerHead(
      this.matchId,
      playerId,
      this.liveServedBranchId,
      this.journalAuthorityEnabled,
      this.deliveryCursors,
      this.fogStreamChanges.last(playerId),
    );
  }

  /**
   * After replaceSession (or a recovered fold) the host serves this
   * activated branch. A failed rebuild must not call this.
   */
  adoptServedBranch = (branchId: string): void => {
    if (this.liveServedBranchId !== branchId) this.heldOrder.leaveBranch();
    this.liveServedBranchId = branchId;
    this.wentBackTo = readWentBackTo(
      this.matchId,
      branchId,
      this.session.getSession().events,
    );
  };

  d6ForTests = (): number => this.capture.d6();

  /**
   * The narrow port rebuildHostFromActivatedBranch drives: this host's
   * identity, store and journal seeds, plus setters for the session,
   * dice, served branch, intent window, broadcast cursor, viewer
   * deliveries, resync marks and replay ceiling, and the replay of the
   * rebuilt stream to the sockets attached now.
   */
  private rewindRebuildPort(joining?: IMatchSocket): IRewindRebuildHost {
    return {
      matchId: this.matchId,
      store: this.store,
      journalRandomSeed: this.journalRandomSeed,
      journalDiceSeed: this.journalDiceSeed,
      nowIso,
      // Resolve the current capture after every per-intent buffer swap.
      d6: () => this.capture.d6(),
      reseedDice: (diceSeed) => {
        if (this.seededRewindDice) {
          this.capture = new ServerMatchHostCapture(
            new SeededDiceRoller(new SeededRandom(diceSeed)),
          );
        } else {
          // Production keeps its crypto source; journalDiceSeed is not entropy.
          this.capture.installFresh();
        }
      },
      replaceSession: (session) => {
        this.session = session;
      },
      setServedBranchId: this.adoptServedBranch,
      resetIntentWindow: (events) => {
        this.acceptedIntents = AcceptedIntentTracker.fromEventLog(events);
      },
      resetBroadcastCursor: (sequence) => {
        // Live drain starts after this sequence so a new engine event
        // is the next number after the cut, not after the old store
        // head. supersedeFrom has already moved the store tail into
        // sibling tables, so persist can reuse the cut sequence.
        this.lastBroadcastSeq = sequence;
      },
      discardViewerDeliveries: () => {
        this.deliveryCursors.discardAll();
        this.broadcaster.forgetDelivered();
        this.fogFrames.reset();
      },
      markViewersForResync: this.markViewersForResync,
      setRewindReplayCeiling: this.boundReplayToEffectiveHead,
      replayToAttachedViewers: () =>
        this.replayRebuiltStreamToAttachedViewers(joining),
    };
  }

  /**
   * After a rewind rebuild: for every socket attached now, run the
   * per-socket join replay from sequence 0 (that socket's own viewer,
   * fog filter, publication guard and delivery numbering). Its send
   * step stamps `replacesStream: true` on the ReplayStart, so the marker
   * is added after the guard and the stamping and carries no viewer
   * fact. The context is built here, so it carries the rebuilt session
   * and replay ceiling. Resync marks are left as they are: the player's
   * next SessionJoin still resumes from the rebuilt head. A replay that
   * throws is logged and closes its socket, whose page then joins again;
   * the rebuild itself has already completed.
   */
  private replayRebuiltStreamToAttachedViewers = async (
    joining?: IMatchSocket,
    only?: ReadonlySet<string>,
  ): Promise<void> => {
    for (const { socket, playerId } of this.lifecycle.attachedSockets()) {
      if (only && !only.has(playerId)) continue;
      // A join which healed this rebuild will send its own replacement,
      // after checking the reader version supplied in that same request.
      if (socket === joining) continue;
      const context = buildReplayContext(this.internals());
      try {
        const replayed = await handleSessionJoin(
          {
            ...context,
            streamGeneration: this.viewerHead(playerId)?.streamGeneration,
            replacesStream: true,
          },
          socket,
          playerId,
          0,
          this.matchId,
          this.socketReaderMaxVersions.get(socket),
        );
        if (!replayed) this.tearDownRefusedJoin(socket);
      } catch (error) {
        logger.warn(
          '[ServerMatchHost] replaying a new stream to an attached viewer failed; it resyncs on its next join',
          error,
        );
        // Its numbers start again: left attached, it would get the next event
        // as the first of a stream whose opening it never got.
        this.tearDownRefusedJoin(socket);
      }
    }
  };

  /**
   * With hidden information, a launch or a new seat can give an attached
   * player another stream. They get it whole, before anything is added to it.
   */
  private async restartChangedStreams(): Promise<void> {
    const changed = new Set<string>();
    const attached = this.lifecycle.attachedSockets();
    for (const playerId of new Set(attached.map((entry) => entry.playerId)))
      if (
        this.fogStreamChanges.last(playerId) !== undefined &&
        (await this.fogStreamChanges.changed(playerId))
      )
        changed.add(playerId);
    if (changed.size === 0) return;
    for (const playerId of changed) this.deliveryCursors.forget(playerId);
    await this.replayRebuiltStreamToAttachedViewers(undefined, changed);
  }

  /**
   * One owner for a refused join: forget the socket's reader maximum,
   * take it out of live fan-out and close it. A refused SessionJoin and a
   * refused rewind re-replay both end here.
   */
  private tearDownRefusedJoin(socket: IMatchSocket): void {
    this.socketReaderMaxVersions.delete(socket);
    this.lifecycle.detach(socket);
    if (socket.readyState === 1) socket.close();
  }

  /**
   * Membership-gated admission: the ONLY
   * production path onto the socket registry. The resolver must return
   * an active authorized viewer for this match session BEFORE the
   * socket attaches - no baseline, replay, lobby, or event payload is
   * ever sent to an unadmitted socket. Client-supplied role/ownership
   * fields play no part: the upgrade handler's verified player id is
   * the identity, and the durable seat/roster row is the authority.
   * Failure sends a typed AUTH_REJECTED and closes. The replay stream is
   * not sent here; it answers the socket's `SessionJoin`.
   */
  admitSocket = async (
    socket: IMatchSocket,
    verifiedPlayerId: string,
    connectionKey?: string,
    deferAttachment = false,
  ): Promise<IAuthorizedViewer | null> => {
    try {
      const viewer = await this.viewerResolver.resolve(
        mintVerifiedPrincipal(verifiedPlayerId),
        this.matchId,
      );
      const refusal = await socketRefusal(this.store, this.matchId);
      if (refusal) {
        refuseFogSocket(socket, this.matchId, refusal);
        this.lifecycle.detach(socket);
        return null;
      }
      const profile =
        await getDefaultPlayerStore().getProfile(verifiedPlayerId);
      if (profile) this.registerPlayerRef(profile);
      if (!deferAttachment) this.attachSocket(socket, verifiedPlayerId);
      if (connectionKey != null)
        this.intentConnections.set(connectionKey, socket);
      return viewer;
    } catch (error) {
      if (error instanceof AuthorizedViewerError) {
        this.safeSend(socket, {
          kind: 'Error',
          matchId: this.matchId,
          ts: nowIso(),
          code: 'AUTH_REJECTED',
          reason: `admission refused: ${error.code}`,
        });
        this.safeSend(socket, {
          kind: 'Close',
          matchId: this.matchId,
          ts: nowIso(),
          code: 'AUTH_REJECTED',
          reason: 'not an active member of this match',
        });
        socket.close(1008, 'not an active member of this match');
        return null;
      }
      // Infrastructure failure: admission still FAILS CLOSED (no
      // membership could be verified), but with an infra code rather
      // than an authorization verdict.
      this.safeSend(socket, {
        kind: 'Close',
        matchId: this.matchId,
        ts: nowIso(),
        code: 'INTERNAL_ERROR',
        reason: 'membership verification unavailable',
      });
      socket.close(1011, 'membership verification unavailable');
      return null;
    }
  };

  /**
   * Re-validates every attached socket's membership after a lobby
   * mutation: revocation closes subsequent
   * publication and reconnect access at the moment membership changes,
   * while unaffected members stay attached.
   */
  revalidateAttachedViewers = async (): Promise<void> => {
    for (const { socket, playerId } of this.lifecycle.attachedSockets()) {
      try {
        await this.viewerResolver.resolve(
          mintVerifiedPrincipal(playerId),
          this.matchId,
        );
      } catch (error) {
        if (!(error instanceof AuthorizedViewerError)) {
          // Infrastructure failure is NOT revocation: keep already
          // admitted members attached (admission still gates new
          // access fail-closed) and let the next revalidation retry.
          continue;
        }
        this.safeSend(socket, {
          kind: 'Close',
          matchId: this.matchId,
          ts: nowIso(),
          code: 'AUTH_REJECTED',
          reason: 'membership revoked',
        });
        socket.close(1008, 'membership revoked');
        this.lifecycle.detach(socket);
      }
    }
  };

  attachSocket = (socket: IMatchSocket, playerId: string): void => {
    if (this.closed) {
      this.safeSend(socket, {
        kind: 'Close',
        matchId: this.matchId,
        ts: nowIso(),
        code: 'UNKNOWN_MATCH',
        reason: 'Match has been closed',
      });
      socket.close();
      return;
    }
    // A reconnecting player who was on the pending list fills one slot of the
    // pause. Clear the timer here; `handleSessionJoin` broadcasts
    // MatchResumed after re-binding the seat, so clients see replay →
    // LobbyUpdated → MatchResumed.
    this.pendingPeers.clearPending(playerId);
    this.unitControl.noteReturned(playerId);
    this.lostConnections.stop(playerId);
    if (!this.opened) this.lostConnections.start(NOBODY_YET);
    this.opened = true;
    this.lifecycle.attach(socket, playerId);
  };

  /**
   * Tear down per-socket bookkeeping. Safe to call from any disconnect
   * path (client bye, heartbeat timeout, host shutdown).
   */
  detachSocket = (socket: IMatchSocket): void => {
    this.socketReaderMaxVersions.delete(socket);
    for (const [key, target] of this.intentConnections) {
      if (target === socket) this.releaseConnection(key);
    }
    this.lifecycle.detach(socket);
  };

  /** Who commands each unit while a player is away. */
  private readonly unitControl = new ServerMatchHostUnitControl({
    store: () => this.store,
    matchId: () => this.matchId,
    session: () => this.session.getSession(),
    connectedSince: () => this.lifecycle.snapshotConnectedSince(),
    context: () => buildIntentContext(this.internals(true)),
  });

  /** The reconnect time of a mission's player ran out: a teammate takes over. */
  private takeOverUnits = (playerId: string): void => {
    this.unitControl.noteLost(playerId);
    void this.queueCommand(async () => {
      await this.settleUnitControl();
      // A rewind may have left nothing to hand over: then play on. While the
      // pause lasts, the missing seat has no reconnect time left to show.
      if (!this.maybeResume() && this.isPaused && !this.closed)
        this.broadcastPauseState();
      await this.driveOpponent();
    }).catch((error) => {
      logger.error('[ServerMatchHost] unit takeover failed', error);
    });
  };

  /**
   * Also in a battle without a journal while a saved order is held back: the
   * server's own commands always take this path. It sends the held order first
   * and refuses new ones until then. On the older path they would be decided
   * on a state the store has left behind, and that conflict ends the battle.
   */
  private ordersUseJournal(): boolean {
    return (
      this.journalAuthorityEnabled ||
      this.pendingJournalCommandId !== undefined ||
      this.unsentOrder !== undefined
    );
  }

  /**
   * A forfeit takes the admission of every other order, or a used id would
   * reach the store as a conflict, which ends the battle without a result.
   * Only its viewer head is left out: the host gives up the battle as it is.
   * The journal's context is asked in an older battle too, because a repeat
   * of a forfeit gets its receipt in both.
   */
  private async admitForfeit(
    envelope: IIntent,
    connectionKey?: string,
  ): Promise<ForfeitAdmission> {
    const ctx = buildIntentContext(this.internals(true, connectionKey));
    const admission = await admitMatchIntent(ctx, {
      ...envelope,
      expectedHead: undefined,
    });
    if (admission.kind === 'refused') return admission;
    if (admission.kind === 'committed') {
      const { messages } = await resumeCommittedCommand(
        ctx,
        ctx.journalAuthority!,
        envelope,
        admission.receipt,
      );
      return { kind: 'answered', messages };
    }
    return {
      kind: 'fresh',
      commit: (sides) =>
        this.commitConcession(
          envelope,
          sides,
          admission.intentFingerprint,
          connectionKey,
        ),
    };
  }

  /** Commit a server-made end of the game like any other order. */
  private async commitConcession(
    envelope: IIntent,
    sides: readonly GameSide[],
    intentFingerprint?: string,
    connectionKey?: string,
  ): Promise<readonly IServerMessage[]> {
    const ctx = buildIntentContext(this.internals(false, connectionKey));
    if (!ctx.journalAuthority)
      return commitLegacyCommand(
        ctx,
        envelope,
        () => concedeSides(ctx.session, sides),
        undefined,
        intentFingerprint,
      );
    const result = await commitJournalAuthorityCommand(
      ctx,
      envelope,
      (deps) =>
        decideCommandBatch(
          this.session,
          (scratch) => concedeSides(scratch, sides),
          deps,
        ),
      intentFingerprint,
    );
    return result.messages;
  }

  /** The host of a mission does not wait for a teammate's reconnect time. */
  private takeOverMissionUnits = async (
    playerId: string,
  ): Promise<readonly IServerMessage[]> => {
    this.pendingPeers.clearPending(playerId);
    this.unitControl.noteLost(playerId);
    const messages = await this.settleUnitControl();
    // A handover can already be in effect while delivery still holds the
    // pause. Only the code that lifts it may announce a resume.
    if (this.isPaused && !this.closed) {
      const waiting = this.pauseSnapshot();
      if (waiting) this.broadcast(waiting);
    }
    return messages;
  };

  /** Open answers are to be counted again with the next settlement. */
  private recountAnswers = false;

  /**
   * Whoever decides has given the units of an awaited seat to `standIn`. Null
   * while a saved order is held or still to be sent, this one or one before it:
   * the answers stand and are counted again once it is out, so it is no failure.
   */
  private letPlay = async (
    slotId: string,
    standIn: string,
  ): Promise<readonly IServerMessage[] | null> => {
    // A match that names no unit owners waits by the seat alone.
    for (const { playerId, slotIds } of this.pendingPeers.getAllPending())
      if (slotIds.includes(slotId)) this.pendingPeers.clearPending(playerId);
    const messages = await this.unitControl
      .handOver(slotId, standIn)
      .catch((error: unknown) => {
        // It is in effect; only its delivery is still owed.
        if (this.unsentOrder !== undefined) return null;
        throw error;
      });
    const owed = this.pendingJournalCommandId ?? this.unsentOrder;
    if (
      messages &&
      (owed === undefined ||
        !messages.some((message) => message.kind === 'Error'))
    )
      return messages;
    this.recountAnswers = true;
    return null;
  };

  /** The seats the last pause of a hosted match named. */
  private awaitedNow = '';

  /**
   * Pauses or resumes a match that waits without a time after a change of who
   * is here, and tells everybody when the pause names others than before.
   */
  private refreshWait = async (): Promise<void> => {
    await this.unitControl.load();
    if (this.closed) return;
    if (this.session.getSession().currentState.status !== GameStatus.Active)
      this.pendingPeers.clearAll();
    const awaited = this.awaitedSlots();
    if (awaited.length === 0) return void this.maybeResume();
    const named = JSON.stringify(awaited);
    if (this.isPaused && named === this.awaitedNow) return;
    this.isPaused = true;
    this.awaitedNow = named;
    this.broadcastPauseState();
  };

  /** Every seat whose player, or game master, the battle waits for. */
  private awaitedSlots = (): readonly string[] => [
    ...this.pendingPeers.getAllPending().flatMap((entry) => entry.slotIds),
    ...this.unitControl.unattendedSlots(),
  ];

  /**
   * A battle that went back may need a player whose units were handed over.
   * With nobody connected the first to join starts the wait.
   */
  private async waitAgain(): Promise<void> {
    if (this.hasConnections() && this.unitControl.waitsWithoutTime())
      await this.refreshWait();
  }

  /**
   * A time for each of several players. What is due when it is over runs in
   * the queue, unless the player came back or answered before its turn.
   */
  private clocks(
    ms: number,
    whenOver: (playerId: string) => Promise<void>,
  ): PlayerClocks {
    return new PlayerClocks(ms, (playerId, finish) => {
      void this.queueCommand(async () => {
        if (!this.closed && finish()) await whenOver(playerId);
      }).catch((error) => {
        logger.error('[ServerMatchHost] a time ended without effect', error);
      });
    });
  }

  /** Connected players who are asked whether they are there. */
  private readonly questions = this.clocks(AWAY_QUESTION_MS, (playerId) =>
    this.markSilent(playerId),
  );

  /** Players who answered a short time ago: see `AWAY_ANSWERED_MS`. */
  private readonly answers = this.clocks(AWAY_ANSWERED_MS, async () => {
    await this.tellPresence();
  });

  /**
   * Players whose last connection was lost a short time ago. `NOBODY_YET`
   * stands for everybody who has not joined since this server opened the
   * match: its restart cost them the connection.
   */
  private readonly lostConnections = this.clocks(RECONNECTING_MS, async () => {
    if (await this.tellPresence()) await this.presenceChanged();
  });

  /** Whether a first connection has started the time of all the others. */
  private opened = false;

  private readonly presence: IPlayerPresence = {
    isConnected: (playerId) => this.lifecycle.hasPlayer(playerId),
    isReconnecting: (playerId) =>
      !this.lifecycle.hasPlayer(playerId) &&
      (this.lostConnections.has(playerId) ||
        (this.lostConnections.has(NOBODY_YET) &&
          !this.unitControl.hasBeenHere(playerId))),
    asked: this.questions,
    answered: this.answers,
  };

  private stopClocks(): void {
    this.pendingPeers.clearAll();
    this.questions.stopAll();
    this.answers.stopAll();
    this.lostConnections.stopAll();
  }

  /** Tells everybody who is here now, in a running battle between players. */
  private async tellPresence(): Promise<boolean> {
    const meta = await this.store.getMatchMeta(this.matchId);
    if (meta.status !== 'active' || meta.coopMission || meta.coopCampaign)
      return false;
    this.broadcast(this.lobbyNow(meta));
    return true;
  }

  /** A question nobody has to answer any more ends with the battle. */
  private async endQuestions(): Promise<void> {
    if (
      this.questions.players().length === 0 ||
      this.session.getSession().currentState.status === GameStatus.Active
    )
      return;
    this.questions.stopAll();
    this.broadcast(this.lobbyNow(await this.store.getMatchMeta(this.matchId)));
  }

  /** The time to answer is over: the player counts as away. */
  private async markSilent(playerId: string): Promise<void> {
    const ctx = buildLobbyContext(this.internals());
    const { meta } = await updateMatchSeats(
      this.store,
      this.matchId,
      (current) => withSilentPlayer(ctx, current, playerId),
    ).catch(async (error) => {
      logger.error('[ServerMatchHost] player not marked as away', error);
      return { meta: await this.store.getMatchMeta(this.matchId) };
    });
    this.broadcast(this.lobbyNow(meta));
    await this.presenceChanged();
  }

  /** The player is here: see `withoutAbsence`. */
  private async noteHere(playerId: string, acted: boolean): Promise<void> {
    const answered = acted && this.questions.stop(playerId);
    const update = await updateMatchSeats(this.store, this.matchId, (meta) =>
      withoutAbsence(meta, playerId, acted),
    );
    if (
      !acted &&
      this.lostConnections.has(NOBODY_YET) &&
      !(update.meta.seats ?? []).some(
        ({ occupant }) =>
          occupant && !this.unitControl.hasBeenHere(occupant.playerId),
      )
    )
      this.lostConnections.stop(NOBODY_YET);
    const changed = answered || update.kind === 'applied';
    if (acted && changed) this.answers.start(playerId);
    if (changed) this.broadcast(this.lobbyNow(update.meta));
    // An order of somebody who was here all along changes nothing.
    else if (acted) return;
    await this.presenceChanged();
  }

  /**
   * After a change of who is here: hands units back, counts the open answers
   * again and pauses or resumes. The battle then goes on by itself where the
   * computer is to act.
   */
  private async presenceChanged(): Promise<void> {
    const waited = this.isPaused;
    await this.settleUnitControl();
    await this.countAnswers();
    if (!waited || this.isPaused) return;
    await this.driveOpponent();
    await this.settleUnitControl();
  }

  /** Counts the open answers, tells what that settled and whom it waits for. */
  private async countAnswers(): Promise<void> {
    const counted = await countVotes(buildLobbyContext(this.internals())).catch(
      (error) => {
        logger.error('[ServerMatchHost] answers not carried out', error);
        this.recountAnswers = true;
        return null;
      },
    );
    if (counted) this.broadcast(this.lobbyNow(counted.meta));
    if (counted || this.unitControl.waitsWithoutTime())
      await this.refreshWait();
  }

  /**
   * Commit the unit handovers due now and lift a pause they resolve. Answers
   * that could not be settled before are counted again.
   */
  private async settleUnitControl(): Promise<readonly IServerMessage[]> {
    await this.endQuestions();
    const messages = await this.unitControl.settle();
    if (messages.length > 0) this.maybeResume();
    if (this.recountAnswers) {
      this.recountAnswers = false;
      await this.countAnswers();
    }
    return messages;
  }

  /**
   * Start the reconnect time of each absent commander who is due one and has
   * none running (see `unannouncedAbsentees`). A rewind drops the delivery
   * numbers, so after one everybody counts as having opened the battle.
   *
   * A friend from the home network has no way back after a restart until the
   * host opens the home door again, so they are waited for without a time, as
   * everybody is in a hosted match.
   */
  private async startMissingReconnectTimes(): Promise<void> {
    if (this.unitControl.waitsWithoutTime()) return this.refreshWait();
    let shutOut = false;
    for (const playerId of this.unitControl.unannouncedAbsentees(
      (id) =>
        this.rewindReplayCeiling !== null ||
        this.deliveryCursors.issued(id) > 0,
    )) {
      if (this.pendingPeers.isPending(playerId)) continue;
      if (
        !this.unitControl.hasBeenHere(playerId) &&
        this.store.homeGuests?.holds(this.matchId, playerId)
      ) {
        this.unitControl.waitWithoutTime(playerId);
        shutOut = true;
      } else await this.maybeMarkPlayerPending(playerId);
    }
    if (!shutOut) return;
    await this.settleUnitControl();
    if (this.unitControl.unattendedSlots().length === 0) return;
    this.isPaused = true;
    this.broadcastPauseState();
  }

  /**
   * Look up whether `playerId` occupies a `human` seat in an `active` match.
   * If so, register the grace timer and broadcast `MatchPaused` (idempotent:
   * broadcast only on first pending peer).
   */
  private async maybeMarkPlayerPending(playerId: string): Promise<void> {
    await maybeMarkPlayerPending(
      buildReconnectContext(this.internals()),
      playerId,
    );
  }

  /**
   * The last socket of `playerId` dropped. Two independent paths run:
   *   - If the player held `hostPlayerId`, host migration promotes the
   *     longest-connected surviving human seat so privileged operations stay
   *     available. Campaign GM hosts refuse that promotion; `hostPlayerId`
   *     stays the GM.
   *   - The match pauses for the dropped seat, or for the game master, who is
   *     never replaced.
   * Migration runs first so a privileged op issued during the pause is
   * authorized against the already-migrated host.
   */
  private async handleSocketDropped(playerId: string): Promise<void> {
    if (this.closed || this.lifecycle.hasPlayer(playerId)) return;
    const meta = await this.store.getMatchMeta(this.matchId);
    // Socket admission can run while the queued drop is reading metadata.
    if (this.closed || this.lifecycle.hasPlayer(playerId)) return;
    // Automatic cleanup releases a viewer's seat. The co-op GM's own spectator
    // seat is its membership while the match is live and stays (see
    // `isAutoReleasableSpectatorSeat`); a completed match releases it too.
    if (holdsAutoReleasableSpectatorSeat(meta, playerId)) {
      // Rechecked against the metadata at write time: a REST registration or
      // a reattach may have landed since the read above.
      const removal = await updateMatchSeats(
        this.store,
        this.matchId,
        (current) =>
          this.lifecycle.hasPlayer(playerId) ||
          !holdsAutoReleasableSpectatorSeat(current, playerId)
            ? null
            : { seats: removeSpectatorSeat(current.seats ?? [], playerId) },
      );
      if (removal.kind === 'busy') {
        logger.warn(
          `[ServerMatchHost ${this.matchId}] spectator ${playerId} seat removal lost every attempt to concurrent seat writes`,
        );
        return;
      }
      if (removal.kind === 'applied') {
        // Keep delivery cursors/acks by viewer identity: a later authenticated
        // re-registration resumes the same stream (including after restart).
        this.broadcast(this.lobbyNow(removal.meta));
      }
      return;
    }
    // Who has no connection is away without being asked.
    this.questions.stop(playerId);
    this.announceLobbyPresence(meta, playerId);
    await this.migrateHostIfNeeded(playerId);
    // A stand-in who leaves hands units back to an owner who is here now.
    await this.settleUnitControl();
    if (!this.unitControl.battleNeeds(playerId)) {
      await this.presenceChanged();
      // The drop stopped the computer's turn; nobody is awaited, so go on.
      await this.driveOpponent();
      return;
    }
    if (!this.unitControl.waitsWithoutTime())
      await this.maybeMarkPlayerPending(playerId);
    await this.presenceChanged();
  }

  /** The lobby as every member sees it now. */
  private lobbyNow(meta: IMatchMeta) {
    return lobbyUpdate(
      meta,
      this.session.getSession(),
      this.presence,
      this.playerRefs,
    );
  }

  /** Tells everybody that a seated player's connection is lost or back. */
  private announceLobbyPresence(meta: IMatchMeta, playerId: string): void {
    if (holdsNamedSeat(meta, playerId)) this.broadcast(this.lobbyNow(meta));
  }

  /**
   * Promote a survivor to `hostPlayerId` when the host's connection is lost. A
   * no-op when `playerId` was not the host, when no human seat survives, or
   * when the dropped host is the campaign GM (the grace path then pauses the
   * match with hostPlayerId unchanged).
   */
  private async migrateHostIfNeeded(
    playerId: string,
  ): Promise<IHostMigrationResult> {
    return migrateHostIfNeeded(
      {
        matchId: this.matchId,
        store: this.store,
        connectedSince: () => this.lifecycle.snapshotConnectedSince(),
        broadcast: (message) => this.broadcast(message),
      },
      playerId,
    );
  }

  /**
   * The first host has the role again when they are back in time. Too late,
   * their page is told who hosts now.
   */
  private async settleReturnedHost(
    socket: IMatchSocket,
    playerId: string,
  ): Promise<void> {
    const hostPlayerId = await returnToFirstHost(
      {
        matchId: this.matchId,
        store: this.store,
        connectedSince: () => this.lifecycle.snapshotConnectedSince(),
        broadcast: (message) => this.broadcast(message),
      },
      playerId,
    );
    if (hostPlayerId !== null)
      this.safeSend(socket, {
        kind: 'HostMigrated',
        matchId: this.matchId,
        ts: nowIso(),
        previousHostPlayerId: playerId,
        hostPlayerId,
      });
  }

  /** Resolve the pause when the last pending peer reconnects. */
  private maybeResume(): boolean {
    return maybeResume({
      matchId: this.matchId,
      isPaused: this.isPaused,
      pendingPeers: this.pendingPeers,
      unattended: this.unitControl.unattendedSlots(),
      setPaused: (paused) => {
        this.isPaused = paused;
      },
      broadcast: (message) => this.broadcast(message),
      pauseSnapshot: this.pauseSnapshot,
    });
  }

  /**
   * One snapshot across every pause cause - pending peers, an
   * absent campaign GM, and a faulted server opponent.
   */
  private pauseSnapshot = (): IMatchPaused | null =>
    buildPauseSnapshot({
      matchId: this.matchId,
      pending: this.pendingPeers.getAllPending(),
      unattended: this.unitControl.unattendedSlots(),
      gmAbsent: this.isGmAwaited(),
      opponentFaulted: this.opponentFaulted,
    });

  /**
   * The campaign GM is away and the battle waits for them. A GM who deployed
   * here is not awaited once teammates command all their units.
   */
  private isGmAwaited(): boolean {
    return (
      this.campaignPause?.isPaused() === true &&
      !this.unitControl.battleRunsWithoutHost()
    );
  }

  /** Broadcast the snapshot, or `MatchResumed` once no cause remains. */
  private broadcastPauseState(): void {
    this.broadcast(
      this.pauseSnapshot() ?? {
        kind: 'MatchResumed',
        matchId: this.matchId,
        ts: nowIso(),
      },
    );
  }

  /** Human players and the GM may retry a faulted opponent. */
  private async isSeatedParticipant(playerId: string): Promise<boolean> {
    try {
      const meta = await this.store.getMatchMeta(this.matchId);
      return (
        meta.hostPlayerId === playerId || meta.playerIds.includes(playerId)
      );
    } catch {
      return false;
    }
  }

  /** Whether this battle hides something and is not over; yes if unreadable. */
  recordIsClosed = async (): Promise<boolean> =>
    recordIsClosed(
      await this.store.getMatchMeta(this.matchId).catch(() => undefined),
    );

  /**
   * Bookkeeping called by the upgrade handler whenever ANY message
   * comes in for this socket. Resets the dead-connection timer.
   */
  noteInbound = (socket: IMatchSocket): void => {
    this.lifecycle.noteInbound(socket);
  };

  /** The connection answered a ping: what was sent before it arrived. */
  notePong = (socket: IMatchSocket, data: unknown): void => {
    this.broadcaster.notePong(socket, data);
  };

  /**
   * The client sent a `Heartbeat`. If it answers ours and the connection
   * still lacks events, its page has handled all it was handed and no receipt
   * has started its catch-up. With nothing left to confirm, the last receipt
   * came while the queue still looked full: the answer starts the catch-up
   * instead. Otherwise, if that stays so, the receipts are lost, and it
   * resumes on a new connection.
   */
  noteHeartbeat = (socket: IMatchSocket, ts: string): void => {
    if (!this.broadcaster.claimAnswer(socket, ts)) return;
    const playerId = this.lifecycle
      .attachedSockets()
      .find((attached) => attached.socket === socket)?.playerId;
    if (playerId === undefined) return;
    const confirmed = this.confirmedThrough(playerId);
    if ((this.broadcaster.deliveredCursor(socket) ?? -1) <= confirmed)
      void this.catchUpLackingTabs(playerId);
    else if (this.broadcaster.isMute(socket, confirmed))
      this.lifecycle.detach(socket);
  };

  /** The last delivery number this player confirmed, or -1. */
  private confirmedThrough = (playerId: string): number =>
    this.deliveryCursors.issued(playerId) -
    1 -
    this.deliveryCursors.unacked(playerId);

  /**
   * Stream the event history >= `fromSeq` to one socket. Delegates to
   * `ServerMatchHostReplay.sendReplay` (framing + fog filtering there).
   */
  sendReplay = async (
    socket: IMatchSocket,
    fromSeq = 0,
    playerId?: string,
  ): Promise<void> =>
    this.queueCommand(async () => {
      const delivered = await sendReplay(
        {
          ...buildReplayContext(this.internals()),
          streamGeneration:
            playerId === undefined
              ? undefined
              : this.viewerHead(playerId)?.streamGeneration,
        },
        socket,
        fromSeq,
        playerId,
      );
      if (!delivered) this.lifecycle.detach(socket);
    });

  private get pendingJournalCommandId(): string | undefined {
    return this.heldOrder.commandId;
  }

  /** A committed command can outlive its author. Resume in the match queue
   * before building the next viewer's context. No connection key is bound,
   * so a private reply can never reach the seat that triggered recovery.
   * The order may have been a handover the battle was waiting for: nothing is
   * left to settle then, so the pause ends or names the others here. */
  private async retryPendingPublication(
    submittedId?: string,
  ): Promise<boolean> {
    const id = this.pendingJournalCommandId;
    if (
      id === undefined ||
      id === submittedId ||
      this.closed ||
      this.pendingRewindRebuild
    )
      return false;
    const ctx = buildIntentContext(this.internals());
    const journal = ctx.journalAuthority;
    if (!journal) return false;
    const awaited = this.unitControl.unattendedSlots().length;
    try {
      const receipt = await this.store.getCommandReceipt?.(this.matchId, id);
      if (
        !receipt ||
        receipt.matchId !== this.matchId ||
        receipt.commandId !== id ||
        receipt.servedBranchId !== (this.liveServedBranchId ?? undefined)
      ) {
        logger.warn('[ServerMatchHost] missing or mismatched pending receipt', {
          matchId: this.matchId,
        });
        return false;
      }
      const result = await resumeCommittedCommand(
        ctx,
        journal,
        { playerId: receipt.actorId, intentId: id },
        receipt,
      );
      if (
        result.recovery !== null ||
        this.pendingJournalCommandId !== undefined
      )
        return false;
      return true;
    } catch {
      // Adoption can succeed before the outbox acknowledges delivery.
      if (this.pendingJournalCommandId === undefined) this.sendUnsentLater();
      // An error from a receipt lookup may include a private order id.
      logger.warn(
        '[ServerMatchHost] committed batch still awaiting publication',
        {
          matchId: this.matchId,
        },
      );
      return false;
    } finally {
      // Taken over, even if marking its delivery failed: what waited for it
      // is over. A receipt that does not match leaves it held.
      if (!this.closed && this.pendingJournalCommandId === undefined) {
        const haltEnded = this.claimEndOfHalt();
        if (
          !this.maybeResume() &&
          (haltEnded ||
            (this.isPaused &&
              this.unitControl.unattendedSlots().length !== awaited))
        )
          this.broadcastPauseState();
      }
    }
  }

  /** Read the raw event history >= `seq` (delegates to replay module). */
  getEventsFromSeq = async (seq: number): Promise<readonly IGameEvent[]> => {
    return getEventsFromSeq(buildReplayContext(this.internals()), seq);
  };

  /** Answer a P2P reconnect request (delegates to replay module). */
  handleReconnectRequest = async (
    request: IReconnectRequestEnvelope,
    channel: ReconnectResponseChannel,
    metadataReader: ReconnectMetadataReader = matchLogStorage,
  ): Promise<void> => {
    await handleReconnectRequest(
      buildReplayContext(this.internals()),
      request,
      channel,
      metadataReader,
    );
  };

  /**
   * Subscribe to reconnect requests on a P2P channel; returns an
   * unsubscribe function (delegates to replay module).
   */
  bindReconnectChannel = (
    channel: IReconnectChannel,
    metadataReader: ReconnectMetadataReader = matchLogStorage,
  ): (() => void) => {
    return bindReconnectChannel(
      buildReplayContext(this.internals()),
      channel,
      metadataReader,
    );
  };

  /**
   * Handle a `SessionJoin`: replay history, re-bind seat metadata, and
   * broadcast `LobbyUpdated`/`MatchResumed` (delegates to replay
   * module). `catchUp`: our own replay for a connection claimed in
   * `handleDeliveryAck`, not a client's request.
   */
  handleSessionJoin = async (
    socket: IMatchSocket,
    playerId: string,
    lastSeq?: number,
    requestedMatchId = this.matchId,
    deliveryCursor?: number,
    replayFidelityReaderMaxVersion?: number,
    heldGeneration?: string,
    rulesFingerprint?: string,
    catchUp = false,
  ): Promise<void> =>
    this.queueCommand(async () => {
      if (catchUp) {
        // The client asked by itself meanwhile and was served, or it left.
        if (!this.broadcaster.isCatchingUp(socket)) return;
      } else if (isSaturated(socket)) {
        // Each answer to a client that does not read would add a whole
        // replay to its queue. Closed, it comes back with its cursor on an
        // empty one.
        this.tearDownRefusedJoin(socket);
        return;
      }
      // A replay and the assignment of its delivery numbers must belong to
      // one branch, even if a rewind is queued while authorization awaits.
      const previousBranch = this.liveServedBranchId;
      await this.retryPendingRewindRebuild(socket);
      await this.retryPendingPublication();
      const streamNoted = this.fogStreamChanges.last(playerId) !== undefined;
      let changed: boolean;
      try {
        changed = await this.fogStreamChanges.changed(playerId);
      } catch {
        sendJoinClose(buildReplayContext(this.internals()), socket, {
          kind: 'unavailable',
        });
        this.tearDownRefusedJoin(socket);
        return;
      }
      const otherStream = changed && this.deliveryCursors.issued(playerId) > 0;
      if (otherStream) {
        this.deliveryCursors.forget(playerId);
        // Only this join noticed: tabs that got the old stream start again too.
        if (streamNoted)
          await this.replayRebuiltStreamToAttachedViewers(
            socket,
            new Set([playerId]),
          );
      }
      const view = this.viewerHead(playerId);
      const streamGeneration = view?.streamGeneration;
      // A catch-up goes on from what this connection was handed. Read only
      // now: a rewind that came first has already sent the new stream.
      const heldCursor = catchUp
        ? this.broadcaster.deliveredCursor(socket)
        : deliveryCursor;
      const heldStream = catchUp ? streamGeneration : heldGeneration;
      // A restart may have lost the best-effort delivery map. The client
      // must then admit a new numbering from zero, even on the same branch.
      // A number never given out proves it for every tab of this player: the
      // next one may hold a lower number, which names another event now. Which
      // tabs have the new numbers already is not known, so all start again.
      const sameStream =
        view !== undefined &&
        heldStream === view.streamGeneration &&
        heldCursor !== undefined;
      const neverGivenOut = sameStream && heldCursor > view.deliveryCursor;
      if (neverGivenOut) this.deliveryCursors.loseNumbers(playerId);
      // The stream of a side or a watcher under hidden information is in the
      // order of the record: numbered again, it has the same numbers.
      const stream = this.fogStreamChanges.last(playerId);
      const renumbersAlike = stream !== undefined && stream !== 'all';
      const missingDeliveries =
        neverGivenOut ||
        (sameStream &&
          !catchUp &&
          !renumbersAlike &&
          this.deliveryCursors.hasLostNumbers(playerId));
      // A cursor from an older host has no generation. Its delivery
      // numbers cannot be interpreted as positions on this branch.
      const unmarkedResume =
        view !== undefined &&
        heldStream === undefined &&
        (heldCursor !== undefined ||
          (lastSeq !== undefined && this.rewindResyncViewers.has(playerId)));
      const replacesStream =
        otherStream ||
        unmarkedResume ||
        missingDeliveries ||
        previousBranch !== this.liveServedBranchId ||
        (heldStream !== undefined && heldStream !== streamGeneration);
      // A legacy lastSeq names the last event held. A delivery cursor is
      // viewer-local, so walk its missing suffix for the inclusive authority
      // start and omit any held events interleaved with a late reveal.
      // A rewind invalidates both cursors and the entire old receipt set.
      const fullReplay =
        (!catchUp && this.rewindResyncViewers.has(playerId)) || replacesStream;
      const cursor = fullReplay ? undefined : heldCursor;
      const firstMissed =
        cursor === undefined
          ? null
          : this.deliveryCursors.firstMissedAuthoritySequence(playerId, cursor);
      const resumeFrom = fullReplay
        ? 0
        : (firstMissed ?? (lastSeq != null ? lastSeq + 1 : 0));
      let catchesUp = false;
      const joined = await handleSessionJoin(
        {
          ...buildReplayContext(this.internals()),
          streamGeneration,
          replacesStream,
          heldAuthorities:
            cursor === undefined
              ? undefined
              : this.deliveryCursors.heldThrough(playerId, cursor),
        },
        socket,
        playerId,
        resumeFrom,
        requestedMatchId,
        replayFidelityReaderMaxVersion,
        () => {
          // Record the reader before the socket can see a re-replay: a
          // rewind or isolation recovery may run before this join returns.
          if (replayFidelityReaderMaxVersion !== undefined)
            this.socketReaderMaxVersions.set(
              socket,
              replayFidelityReaderMaxVersion,
            );
          catchesUp = this.broadcaster.resume(socket);
          // One that closed while this join waited its turn stays detached.
          if (
            socket.readyState === 1 &&
            !this.lifecycle
              .attachedSockets()
              .some((entry) => entry.socket === socket)
          )
            this.attachSocket(socket, playerId);
          // The cursor a client joins with is a receipt too: it does not
          // repeat one that was lost, and an empty replay asks for none.
          // A catch-up's cursor is only what was sent.
          if (
            !catchesUp &&
            cursor !== undefined &&
            cursor < this.deliveryCursors.issued(playerId)
          ) {
            this.deliveryCursors.acknowledge(playerId, cursor);
            this.broadcaster.noteHeld(socket, cursor);
          }
        },
        rulesFingerprint,
      );
      if (!joined) this.tearDownRefusedJoin(socket);
      if (joined) {
        if (!catchUp) this.rewindResyncViewers.delete(playerId);
        // What this player missed has its numbers now.
        if (catchesUp || this.deliveryCursors.mayResume(playerId))
          this.deliveryCursors.resume(playerId);
        this.holdBackLackingTabs(playerId);
        if (socket.readyState !== 1) return;
        // A replay for a connection that was here changes nothing for the
        // others: they would learn that this player was sent something they
        // were not. What a player's return brings about is for one that came.
        const arrived = this.lifecycle.claimArrival(socket);
        // A player's first socket ends their absence; a second one changes
        // nothing for the others.
        const own = this.lifecycle
          .attachedSockets()
          .filter((entry) => entry.playerId === playerId);
        if (arrived && own.length === 1)
          this.announceLobbyPresence(
            await this.store.getMatchMeta(this.matchId),
            playerId,
          );
        if (arrived) {
          await this.settleReturnedHost(socket, playerId);
          await this.noteHere(playerId, false);
        }
        // Fault exit: a seated participant who comes retries a faulted
        // opponent once. A spectator's join leaves the fault latched.
        const retry =
          arrived &&
          this.opponentFaulted &&
          this.opponentFault?.order === undefined &&
          (await this.isSeatedParticipant(playerId));
        if (retry) this.opponentFaulted = false;
        await this.settleUnitControl();
        await this.startMissingReconnectTimes();
        await this.driveOpponent();
        if (retry && !this.opponentFaulted) this.broadcastPauseState();
      }
    });

  /**
   * One serialized executor per match. Every intent -
   * validation, reducer execution, batch creation, publication - runs
   * to completion before the next begins, so concurrent player intents
   * cannot interleave inside a command's async windows. The chain is
   * per-host, so unrelated matches progress independently, and it
   * survives a rejected intent: each link resolves its own errors into
   * frames, and the tail swallows rejections so one failure cannot wedge
   * every later command.
   *
   * A step that failed may have left events unsent, and one that answered
   * normally may have left a held order. Either way the server tries again by
   * itself (`sendUnsentLater`), so no battle waits for somebody's next order.
   * A sender whose client was told to repeat the held order has time for that,
   * as long as a silent connection is kept (`isRepeated`). No other step waits.
   */
  private intentChain: Promise<unknown> = Promise.resolve();

  private queueCommand<T>(
    run: () => Promise<T>,
    isRepeated?: (answer: T, heldId: string) => boolean,
  ): Promise<T> {
    const queued = this.intentChain.then(run, run);
    this.intentChain = queued.then(
      (answer) => {
        // Its sender's repeat or a rewind has ended it, not a retry.
        if (this.claimEndOfHalt()) this.broadcastPauseState();
        const held = this.pendingJournalCommandId;
        if (this.unsentOrder !== undefined) this.sendUnsentLater();
        else if (held !== undefined)
          this.sendUnsentLater(
            isRepeated?.(answer, held) ? HEARTBEAT_TIMEOUT_MS : 0,
          );
      },
      () => this.sendUnsentLater(),
    );
    return queued;
  }

  /** The home door has retired the previous session before queuing this note. */
  recordDeviceChange = (
    playerId: string,
    move?: IDeviceChange,
  ): Promise<void> =>
    this.queueCommand(async () => {
      await this.retryPendingRewindRebuild();
      if (this.pendingRewindRebuild)
        throw new Error('The battle is still recovering from a rewind.');
      // The recorder checks its own pending receipt before a new decision.
      await recordDeviceChange(
        buildIntentContext(this.internals(true)),
        playerId,
        move,
      );
    });

  /** Resolves when no command is queued, those queued meanwhile included. */
  whenIdle = async (): Promise<void> => {
    let last: Promise<unknown>;
    do {
      last = this.intentChain;
      await last;
    } while (last !== this.intentChain);
  };

  /** Serialized with joins, orders and rewinds. Never dispatches an order. */
  handleOrderInquiry = (
    connectionKey: string,
    playerId: string,
    intentId: string,
  ): Promise<void> =>
    this.queueCommand(async () => {
      const socket = this.intentConnections.get(connectionKey);
      if (
        !socket ||
        !this.lifecycle
          .attachedSockets()
          .some(
            (entry) => entry.socket === socket && entry.playerId === playerId,
          )
      )
        return;
      await this.viewerResolver.resolve(
        mintVerifiedPrincipal(playerId),
        this.matchId,
      );
      const result = await orderStatus(
        this.store,
        this.session.getSession(),
        this.matchId,
        playerId,
        intentId,
        this.journalAuthorityEnabled,
      );
      if (this.intentConnections.get(connectionKey) === socket)
        this.safeSend(socket, {
          kind: 'OrderStatus',
          matchId: this.matchId,
          ts: nowIso(),
          intentId,
          ...result,
        });
    });

  private unsentRetry?: ReturnType<typeof setTimeout>;
  private unsentAttempts = 0;
  /** The timer that runs still leaves the order to its sender. */
  private leftToSender = false;

  /**
   * A command that failed may have saved events it could not send, for want of
   * a read. The next order would send them; this does not wait for one. The
   * pause doubles with each failure, up to ten seconds. A time left to the
   * sender counts as no failure, and ends as soon as anything else asks.
   */
  private sendUnsentLater(forSender = 0): void {
    if (this.closed) return;
    if (this.unsentRetry !== undefined) {
      if (forSender > 0 || !this.leftToSender) return;
      clearTimeout(this.unsentRetry);
    }
    this.leftToSender = forSender > 0;
    const pause = forSender || Math.min(250 * 2 ** this.unsentAttempts, 10_000);
    if (!this.leftToSender) this.unsentAttempts += 1;
    this.unsentRetry = setTimeout(() => {
      this.unsentRetry = undefined;
      void this.queueCommand(this.sendUnsent).catch((error) => {
        logger.warn('[ServerMatchHost] saved events are still unsent', error);
      });
    }, pause);
    this.unsentRetry.unref?.();
  }

  /** Sends what is saved and unsent, then does what follows an order. */
  private sendUnsent = async (): Promise<void> => {
    if (this.closed) return;
    await this.retryPendingRewindRebuild();
    if (this.pendingRewindRebuild) return;
    await this.retryPendingPublication();
    if (this.pendingJournalCommandId !== undefined)
      throw new Error('A saved order still waits to be sent');
    await this.finishDelivery();
    if (this.closed) return;
    await this.settleUnitControl();
    // The handover may already have taken effect on the failed attempt.
    // In that case settling again has no new messages to lift the pause.
    if (
      this.unsentOrder === undefined &&
      this.pendingJournalCommandId === undefined
    )
      this.maybeResume();
    await this.driveOpponent();
  };

  /**
   * In a battle without a journal, sends what is owed before the next order is
   * looked at, so that the order takes the older path as always. If that fails,
   * the order takes the journal path, which first tries to send again and
   * refuses the order if it cannot.
   */
  private async sendOwedWithoutJournal(): Promise<boolean> {
    if (
      this.journalAuthorityEnabled ||
      this.unsentOrder === undefined ||
      this.pendingRewindRebuild ||
      this.closed
    )
      return false;
    try {
      await this.finishDelivery();
      return true;
    } catch {
      return false;
    }
  }

  /** An arriving order and the timer both send the older events first. */
  private finishDelivery = async (): Promise<void> => {
    await this.resumePendingEventPublications();
    await markMatchCompleted(
      this.store,
      this.matchId,
      this.session.getSession().events,
    );
    // Even a pre-journal battle can have a terminal batch in the outbox
    // when its concession followed a server handover. Retire that row first.
    if (!(await this.publishDurableCombatOutcome()))
      throw new Error('A campaign has not taken the result of the battle');
    if (!this.journalAuthorityEnabled) this.tryPublishOutcome();
    this.unsentOrder = undefined;
    this.unsentAttempts = 0;
    if (this.claimEndOfHalt()) this.broadcastPauseState();
  };

  private async bindCampaignPause(sessionId: string): Promise<void> {
    if (this.campaignPause || this.closed) return;
    let entry;
    try {
      entry = await getCampaignHostRegistry().getOrCreate(sessionId);
    } catch (error) {
      // One failed read must not halt the battle: the next opponent turn
      // binds again, because `campaignPause` is still unset.
      logger.warn('[ServerMatchHost] campaign session not read', error);
      return;
    }
    if (!entry || this.closed) return;
    this.campaignPause = entry.syncSession;
    this.releaseCampaignPause = entry.syncSession.onPauseChanged(() => {
      this.opponentEpoch += 1;
      // Players learn the GM left or returned.
      if (!this.closed) this.broadcastPauseState();
      if (!this.isPausedForReconnect())
        void this.queueCommand(() => this.driveOpponent()).catch((error) => {
          logger.error('[ServerMatchHost] opponent resume failed', error);
        });
    });
  }

  private playOnQueued = false;

  /** Queues the next step of a battle only computers fight, once. */
  private playOn = (): void => {
    if (this.playOnQueued) return;
    this.playOnQueued = true;
    void this.queueCommand(async () => {
      this.playOnQueued = false;
      await this.driveOpponent();
      // The step may have opened the phase in which somebody commands again.
      await this.settleUnitControl();
      this.compareWithRecord();
    }).catch((error) => {
      logger.error('[ServerMatchHost] computers could not play on', error);
    });
  };

  private driveOpponent = (): Promise<readonly IServerMessage[]> => {
    const epoch = this.opponentEpoch;
    return driveCoopOpponent({
      context: () => buildIntentContext(this.internals(true)),
      current: () =>
        epoch === this.opponentEpoch &&
        !this.closed &&
        !this.isPausedForReconnect(),
      bindCampaign: (sessionId) => this.bindCampaignPause(sessionId),
      connected: (playerId) => this.lifecycle.hasPlayer(playerId),
      crewConnected: () => this.unitControl.crewConnected(),
      onlyComputersFight: () => this.unitControl.onlyComputersFight(),
      playOn: this.playOn,
      halt: () => {
        this.opponentFaulted = true;
        this.broadcastPauseState();
      },
    });
  };

  /**
   * Apply an intent. Returns published events and private refusal replies.
   * Refusals are sent only to the submitting connection. Returning
   * them lets tests assert without reaching into the socket mock.
   *
   * `connectionKey` identifies the inbound socket so the per-connection
   * rate limiter debits the right bucket. The WebSocket
   * upgrade handler passes the per-socket identity; tests may pass any
   * stable string (or omit it for a shared bucket).
   *
   * `verifiedPrincipalId` is required on the production socket path
   * (the binder passes the connection's admitted player id). Direct
   * host.handleIntent test callers may omit it; the intent module then
   * uses SERVER_INTERNAL_INTENT_CALLER so those in-process callers keep
   * working. That marker is not a wire grant of authority.
   */
  handleIntent = async (
    envelope: IIntent,
    connectionKey?: string,
    verifiedPrincipalId?: string,
    source?: 'socket',
    sessionCurrent?: () => boolean,
  ): Promise<readonly IServerMessage[]> => {
    // Capture wire provenance before enqueueing. A disconnected socket may
    // disappear from the registry before its already queued command runs.
    const fromSocket =
      source === 'socket' ||
      (connectionKey !== undefined &&
        this.intentConnections.has(connectionKey));
    return this.queueCommand(
      async () => {
        // An order can wait behind another command while its seat moves.
        // A lost socket alone leaves that device's session valid.
        if (sessionCurrent && !sessionCurrent()) return [];
        await this.retryPendingRewindRebuild();
        // A recovered order may start an automated activation even when the
        // arriving command will be refused for naming the previous view.
        if (
          (await this.retryPendingPublication(envelope.intentId)) ||
          (await this.sendOwedWithoutJournal())
        )
          await this.driveOpponent();
        // An order from the player's own connection says that they are back.
        if (
          verifiedPrincipalId === undefined ||
          verifiedPrincipalId === envelope.playerId
        )
          await this.noteHere(envelope.playerId, true);
        const waitsWithoutTime = this.unitControl.waitsWithoutTime();
        // A takeover the store refused is tried again before the next order.
        // So is a decision, unless this order is one: it is counted by itself.
        if (this.unitControl.unattendedSlots().length > 0)
          await (isAwayIntent(envelope.intent) || !this.isPaused
            ? this.settleUnitControl()
            : this.presenceChanged());
        const messages = await handleIntentWithContext(
          {
            ...buildIntentContext(this.internals(false, connectionKey)),
            privateHead: fromSocket,
            viewerHead:
              fromSocket || envelope.expectedHead !== undefined
                ? this.viewerHead(envelope.playerId)
                : undefined,
          },
          envelope,
          connectionKey,
          verifiedPrincipalId,
        );
        if (
          messages.some((message) => message.kind === 'Error') ||
          // A seat handed to the computer mid-battle may already be due to act.
          !messages.some(
            (message) =>
              message.kind === 'Event' || message.kind === 'LobbyUpdated',
          )
        )
          return messages;
        await this.restartChangedStreams();
        this.acknowledgeOrder(envelope, messages, connectionKey);
        // The order may have opened the phase in which units change hands, and
        // so may the opponent's reply.
        const answered = [...messages, ...(await this.settleUnitControl())];
        // A launch can leave a player away for whom nobody waits yet.
        if (messages.some((message) => message.kind === 'LobbyUpdated'))
          await this.startMissingReconnectTimes();
        answered.push(
          ...(await this.driveOpponent()),
          ...(await this.settleUnitControl()),
        );
        // The order may have ended the battle while it waited for somebody.
        const { status } = this.session.getSession().currentState;
        if (this.isPaused && (waitsWithoutTime || status !== GameStatus.Active))
          await this.refreshWait();
        this.compareWithRecord();
        return answered;
      },
      (answer, heldId) =>
        heldId === envelope.intentId && toldToRepeat(answer, heldId),
    );
  };

  /**
   * No event names the order behind it: that would tell the others of one.
   * Only the sender learns that it was carried out.
   */
  private acknowledgeOrder(
    { intentId }: IIntent,
    messages: readonly IServerMessage[],
    connectionKey?: string,
  ): void {
    if (intentId === undefined || connectionKey === undefined) return;
    const events = messages.flatMap((message) =>
      message.kind === 'Event' ? [message.event as IGameEvent] : [],
    );
    this.internals(false, connectionKey).sendRefusal(
      orderReceiptMessage(
        this.matchId,
        intentId,
        events,
        this.session.getSession().config,
      ),
    );
  }

  /**
   * The game in memory must stand where its record says it does. The record
   * leads: a restart plays the match from there, so a difference is reported
   * and the match goes on.
   */
  private compareWithRecord = (): void => {
    const recorded = this.store.readMatchRecordState?.(this.matchId);
    const { events, currentState } = this.session.getSession();
    if (
      !recorded ||
      events[events.length - 1]?.sequence !== recorded.sequence ||
      digestRecordedState(currentState) === recorded.stateDigest
    )
      return;
    logger.error(
      `[ServerMatchHost ${this.matchId}] the running game differs from its record after entry ${recorded.sequence}`,
    );
  };

  /**
   * Drop a connection's rate-limit bucket. The WebSocket upgrade handler calls
   * this on socket detach so per-socket state is not retained forever.
   */
  releaseConnection = (connectionKey: string): void => {
    this.intentConnections.delete(connectionKey);
    this.rateLimiter.release(connectionKey);
  };

  /** Test/observability: number of accepted intent ids retained. */
  acceptedIntentCount = (): number => this.acceptedIntents.size();

  /**
   * Close the match: drop all sockets, kill heartbeats, mark the store.
   * Idempotent.
   */
  closeMatch = async (): Promise<void> => {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.unsentRetry);
    this.releaseCampaignPause?.();
    // Cancel every pending grace timer so a finished match does not keep Node
    // alive or hand over units from a closed host.
    this.stopClocks();
    // Last-chance publish before teardown. If the match ended naturally the
    // session already published and the publisher's guard makes this a no-op.
    // It catches a match force-closed mid-fight whose win condition is met.
    this.tryPublishOutcome();
    this.dropAllSockets();
    await this.store.closeMatch(this.matchId);
  };

  /**
   * The opening save was refused: stop serving. Unlike `closeMatch`
   * the stored match row is left as it is, so a later connection that
   * builds a fresh host retries the save instead of finding the match
   * completed. Never rethrows; the caller awaiting `whenOpeningSaved`
   * receives the error.
   */
  private failOpening = (error: unknown): void => {
    logger.error(
      `[ServerMatchHost ${this.matchId}] opening events not stored; host closed`,
      error,
    );
    this.stopServing();
  };

  /** For how long nobody has been connected; 0 while there is work to send. */
  emptyFor = (): number =>
    this.unsentRetry === undefined ? this.lifecycle.emptyFor() : 0;

  /** Whether anybody is connected. */
  hasConnections = (): boolean => this.lifecycle.count() > 0;

  /** The host's live sockets are authoritative for the away indicator. */
  isPlayerConnected = (playerId: string): boolean =>
    this.lifecycle.hasPlayer(playerId);

  /** Somebody asked for this host, so it is not let go just now. */
  noteWanted = (): void => this.lifecycle.noteWanted();

  /**
   * The teardown of `closeMatch` without its write: the stored row and events
   * stay, and the next host is rebuilt from them.
   */
  stopServing = (refusal?: { code: IErrorCode; reason: string }): void => {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.unsentRetry);
    // A socket that dropped must not leave a grace timer behind.
    this.releaseCampaignPause?.();
    this.stopClocks();
    this.dropAllSockets(refusal);
  };

  /**
   * Gives the battle to the server, which fights it itself: takes no more
   * orders, sends everybody away with the reason, and answers what the battle
   * is fought on once the order under way has finished.
   *
   * Null while a saved order is held: without it the battle would be fought on
   * from a state its record has left behind. It is first tried to be sent, and
   * if that fails the battle goes on being served. An order held only after the
   * stop is in the record from which the next host is built.
   */
  handOver = async (refusal: {
    code: IErrorCode;
    reason: string;
  }): Promise<IHandedOverBattle | null> => {
    if (this.pendingJournalCommandId !== undefined) {
      await this.queueCommand(() => this.retryPendingPublication());
      if (this.pendingJournalCommandId !== undefined) return null;
    }
    this.stopServing(refusal);
    await this.whenIdle();
    if (this.pendingJournalCommandId !== undefined) return null;
    return {
      session: this.session.getSession(),
      playerUnits: this.journalPlayerUnits,
      opponentUnits: this.journalOpponentUnits,
      servedBranchId: this.servedBranchId() ?? undefined,
    };
  };

  private dropAllSockets(
    refusal: { code?: IErrorCode; reason: string } = { reason: 'Match closed' },
  ): void {
    for (const socket of this.lifecycle.snapshot()) {
      this.safeSend(socket, {
        kind: 'Close',
        matchId: this.matchId,
        ts: nowIso(),
        ...refusal,
      });
      this.detachSocket(socket);
    }
  }

  /**
   * Delegate to the outcome-publisher safety net. A host method so the context
   * builders can pass a stable callback.
   */
  private tryPublishOutcome = (): void => {
    if (!this.opensAtLaunch) this.outcomePublisher.tryPublish();
  };

  /**
   * A saved result belongs to its durable row. The event-at-a-time
   * fallback has no transaction and keeps the engine's close safeguard.
   * False when a campaign failed to take it. The order that ended the battle
   * stands all the same, so this throws nothing at its sender: the result is
   * owed like an unsent order and offered again with the same pauses.
   */
  private publishDurableCombatOutcome = async (): Promise<boolean> => {
    const settled = await publishDurableCombatOutcome(
      this.store,
      this.matchId,
      this.outcomePublisher,
    );
    if (!settled) this.deferPublication(`campaign-outcome:${this.matchId}`);
    return settled;
  };

  /** Test/observability: number of currently-connected sockets. */
  socketCount = (): number => this.lifecycle.count();

  /** Test/observability: most recent broadcast sequence (or -1). */
  highestSeq = (): number => this.lastBroadcastSeq;

  /** Test/observability: frames issued to this viewer. */
  viewerIssued = (playerId: string): number =>
    this.deliveryCursors.issued(playerId);

  /** Test/observability: unacked window that admit() compares to the cap. */
  viewerUnacked = (playerId: string): number =>
    this.deliveryCursors.unacked(playerId);

  /** Test/observability: authority resume start for this delivery cursor. */
  viewerFirstMissedAuthority = (
    playerId: string,
    cursor: number,
  ): number | null =>
    this.deliveryCursors.firstMissedAuthoritySequence(playerId, cursor);

  /** Test/observability: this viewer is in the recoverable-behind isolation. */
  viewerIsolated = (playerId: string): boolean =>
    this.deliveryCursors.isIsolated(playerId);

  /** Test/observability: pull the live session (for assertions). */
  getSessionForTests = (): IGameSession => this.session.getSession();

  /** Diagnostic: a committed batch's applied digest diverged. */
  hasDetectedDivergence = (): boolean => this.divergenceDetected;

  /** Host-side recovery arm from the last journal-authority command. */
  getLastJournalRecovery = (): JournalAuthorityRecovery | null =>
    this.lastJournalRecovery;

  /** True when this match was admitted to the journal-authority path. */
  isJournalAuthorityEnabled = (): boolean => this.journalAuthorityEnabled;

  /** Host-queryable admission refusal; null when creation was not refused. */
  getJournalAuthorityAdmissionRefusal =
    (): IJournalAuthorityAdmissionRefusal | null =>
      this.admissionRefusal ??
      getJournalAuthorityAdmissionRefusal(this.matchId);

  /** Whether `closeMatch` has run. */
  isClosed = (): boolean => this.closed;

  /** Test/observability: is the match currently paused? */
  isPausedForReconnect = (): boolean =>
    this.isPaused || this.opponentFaulted || this.isGmAwaited();

  /** Test/observability: the seats the match waits for. */
  getAwaitedSlotsForTests = (): readonly string[] => this.awaitedSlots();

  /**
   * Assemble the `IServerMatchHostInternals` port the context builders
   * consume. A fresh object per call so the `closed` / `isPaused` fields are
   * captured by value when a context is built. All callbacks are bound arrows
   * so the function modules can hold them without `this` rebinding.
   */
  private internals(
    internalCommand = false,
    connectionKey?: string,
  ): IServerMatchHostInternals {
    return {
      matchId: this.matchId,
      store: this.store,
      session: this.session,
      closed: this.closed,
      isPaused: this.isPausedForReconnect(),
      playerRefs: this.playerRefs,
      pendingPeers: this.pendingPeers,
      setPaused: (paused) => {
        this.isPaused = paused;
      },
      pauseSnapshot: this.pauseSnapshot,
      pauseRefusal: pauseRefusalReason(this.pauseSnapshot()?.reason ?? null),
      broadcast: (message) => this.broadcast(message),
      sendRefusal: (message) => {
        const socket =
          connectionKey == null
            ? undefined
            : this.intentConnections.get(connectionKey);
        if (socket != null) this.safeSend(socket, message);
      },
      broadcastEvent: (message) => this.broadcastEvent(message),
      broadcastUndeliveredEvent: (message) =>
        this.broadcastUndeliveredEvent(message),
      deferPublication: this.deferPublication,
      safeSend: this.safeSend,
      closeMatch: () => this.closeMatch(),
      maybeResume: () => this.maybeResume(),
      takeOverUnits: this.takeOverUnits,
      takeOverMissionUnits: this.takeOverMissionUnits,
      handOver: this.letPlay,
      refreshWait: this.refreshWait,
      awaitedSlots: this.awaitedSlots,
      admitForfeit: (envelope) => this.admitForfeit(envelope, connectionKey),
      prepareBattle: this.prepareBattle,
      presence: this.presence,
      tellSide: this.tellSide,
      askWhetherHere: (playerId) => this.questions.start(playerId),
      installFreshCapture: () => this.capture.installFresh(),
      peekNewEvents: () =>
        drainNewEvents(this.session.getSession().events, this.lastBroadcastSeq)
          .events,
      drainNewEvents: () => this.drainNewEvents(),
      stampRollsOnNewEvents: (events) =>
        this.capture.stampRollsOnNewEvents(events),
      tryPublishOutcome: () => this.tryPublishOutcome(),
      durableOutcome: {
        claim: () => this.outcomePublisher.useDurableOutcome(),
        publish: this.publishDurableCombatOutcome,
      },
      handleLobbyIntent: (envelope) =>
        this.handleLobbyIntent(envelope, connectionKey),
      rateLimiter: this.rateLimiter,
      acceptedIntents: this.acceptedIntents,
      viewerResolver: this.viewerResolver,
      deliveryCursors: this.deliveryCursors,
      fogFrames: this.fogFrames,
      rewindReplayCeiling: this.rewindReplayCeiling,
      wentBackTo: this.wentBackTo,
      servedBranchId: this.servedBranchId(),
      commandRejectionAudit: this.commandRejectionAudit ?? undefined,
      rollbackBlockReason: this.rollbackBlockReason ?? undefined,
      journalAuthority:
        internalCommand || this.ordersUseJournal()
          ? {
              pendingCommandId: this.pendingJournalCommandId,
              beforeDecision:
                this.unsentOrder === undefined
                  ? undefined
                  : this.finishDelivery,
              deferPublication: this.deferPublication,
              decideDeps: {
                randomSeed: this.journalRandomSeed,
                diceSeed: this.journalDiceSeed,
                playerUnits: this.journalPlayerUnits,
                opponentUnits: this.journalOpponentUnits,
                d6Roller: () => this.capture.d6(),
              },
              d6: () => this.capture.d6(),
              replaceSession: (session) => {
                this.session = session;
              },
              markDivergence: (commandId) => {
                this.divergenceDetected = true;
                this.heldOrder.hold(commandId);
              },
              adoptCommitted: ({ commandId, session, sequence }) => {
                // First, because it refuses an order other than the held one.
                this.heldOrder.release(commandId);
                this.session = session;
                this.lastBroadcastSeq = sequence;
                this.extendRewindReplay(sequence);
              },
              publishDurableCombatOutcome: this.publishDurableCombatOutcome,
              recordRecovery: (recovery) => {
                if (recovery?.kind === 'mirror-pending')
                  this.heldOrder.hold(recovery.commandId);
                this.lastJournalRecovery = recovery;
              },
            }
          : undefined,
    };
  }

  private deferPublication = (commandId: string): void => {
    this.unsentOrder ??= commandId;
  };

  /** New events since the broadcast cursor; moves the cursor, not the events. */
  private drainNewEvents(): readonly IGameEvent[] {
    const drained = drainNewEvents(
      this.session.getSession().events,
      this.lastBroadcastSeq,
    );
    this.lastBroadcastSeq = drained.lastBroadcastSeq;
    return drained.events;
  }

  /**
   * Persist whatever events the session emitted at construction time
   * (typically `GameCreated` + `GameStarted`). Rejects on the first
   * refused event; the constructor turns that into `failOpening`.
   */
  private async persistInitialEvents(
    events: readonly IGameEvent[],
  ): Promise<void> {
    await persistInitialEvents({
      matchId: this.matchId,
      store: this.store,
      events,
      setLastBroadcastSeq: (sequence) => {
        this.lastBroadcastSeq = sequence;
      },
    });
  }

  /**
   * Send to every attached socket. Failures (closed socket, etc.) are
   * swallowed — the heartbeat timer will reap dead sockets.
   */
  private broadcast = (message: IServerMessage): void => {
    // A proposal to give up is for the players of that side alone.
    if (
      message.kind === 'LobbyUpdated' &&
      message.away?.votes.some(({ standIn }) => standIn === GIVES_UP)
    )
      this.sendLobby(message);
    else this.broadcaster.broadcast(message);
  };

  /** To each player what `awayFor` lets them read; only to `players` if given. */
  private sendLobby(
    { away: told, ...lobby }: ILobbyUpdated,
    players?: readonly string[],
  ): void {
    const { units } = this.session.getSession();
    for (const { playerId, socket } of this.lifecycle.attachedSockets()) {
      if (players && !players.includes(playerId)) continue;
      if (!this.broadcaster.admitForSend(socket)) continue;
      const away = awayFor(told, lobby.seats, units, playerId);
      this.safeSend(socket, { ...lobby, ...(away && { away }) });
    }
  }

  /** That the side talks about giving up shows in no message to the others. */
  private tellSide = (meta: IMatchMeta, side: string): void => {
    const { units } = this.session.getSession();
    this.sendLobby(
      this.lobbyNow(meta),
      sideAssignmentsOfSeats((meta.seats ?? []).filter(isPlayingSeat), units)
        .filter((each) => each.side === side)
        .map(({ playerId }) => playerId),
    );
  };

  /**
   * Broadcast one live game event. Recipient selection resolves each
   * attached socket's admitted viewer (cached by playerId) and applies
   * the publication boundary. Fog filtering still runs in the events
   * module when enabled.
   */
  private async broadcastEvent(message: IEventMessage): Promise<void> {
    // Legacy, outbox and host-command publishers all persist before send.
    this.extendRewindReplay((message.event as IGameEvent).sequence);
    await this.restartChangedStreams();
    await broadcastEventWithContext(this.broadcastEventContext(message));
  }

  /**
   * Undelivered-only broadcast: identical recipient
   * selection and boundary, but a viewer whose delivery cursor already
   * records the frame is skipped. The outbox drains route through this
   * so a resumed frame never assigns fresh numbers to viewers who
   * already hold it.
   */
  private async broadcastUndeliveredEvent(
    message: IEventMessage,
  ): Promise<void> {
    await this.restartChangedStreams();
    await broadcastUndeliveredEventWithContext(
      this.broadcastEventContext(message),
    );
  }

  private broadcastEventContext(message: IEventMessage) {
    return {
      matchId: this.matchId,
      store: this.store,
      session: this.session,
      lifecycle: this.lifecycle,
      broadcaster: this.broadcaster,
      fogFrames: this.fogFrames,
      deliveryCursors: this.deliveryCursors,
      viewerResolver: this.viewerResolver,
      message,
    };
  }

  /**
   * Persist a participant's delivery acknowledgement.
   *
   * The playerId is the connection's VERIFIED principal: the envelope carries
   * no player field, so an ack can only ever move its own sender's receipt.
   * Monotonicity lives in the store's SQL; a stale or replayed ack is a
   * durable no-op. A store without the capability ignores acks entirely.
   */
  handleDeliveryAck = async (
    playerId: string,
    deliverySequence: number,
    streamGeneration?: string,
  ): Promise<void> => {
    if (
      streamGeneration !== this.viewerHead(playerId)?.streamGeneration ||
      deliverySequence >= this.deliveryCursors.issued(playerId)
    )
      return;
    this.deliveryCursors.acknowledge(playerId, deliverySequence);
    if (hasViewerDeliveryAcknowledgementStore(this.store)) {
      try {
        await this.store.acknowledgeViewerDelivery({
          matchId: this.matchId,
          playerId,
          deliverySequence,
        });
      } catch (error) {
        logger.warn(
          "[ServerMatchHost] delivery ack persist failed; the client's next ack retries the same receipt",
          error,
        );
      }
    }
    await this.catchUpLackingTabs(playerId);
  };

  /**
   * Resume this player's connections that lack events the same way a reconnect
   * does, once little is unconfirmed and the connection has room. It starts
   * after what the connection was handed, not after the last receipt: the rest
   * is still on its way, or the receipt is another tab's. A client that lost
   * something on the way asks for it itself. A connection whose last event is
   * confirmed resumes however much is not: no other receipt will follow.
   */
  private async catchUpLackingTabs(playerId: string): Promise<void> {
    const fewUnconfirmed =
      this.deliveryCursors.unacked(playerId) < MAX_VIEWER_UNACKED;
    const confirmed = this.confirmedThrough(playerId);
    const isolated = this.deliveryCursors.isIsolated(playerId);
    // Claimed together: a catch-up can publish the opponent's reply, which
    // must not overtake what this player's other tabs still lack.
    const lacking = this.lifecycle
      .attachedSockets()
      .filter(
        (attached) =>
          attached.playerId === playerId &&
          (fewUnconfirmed ||
            (this.broadcaster.deliveredCursor(attached.socket) ?? -1) <=
              confirmed) &&
          this.broadcaster.claimCatchUp(attached.socket, isolated),
      );
    for (const { socket } of lacking) {
      try {
        await this.handleSessionJoin(
          socket,
          playerId,
          undefined,
          this.matchId,
          undefined,
          this.socketReaderMaxVersions.get(socket),
          undefined,
          undefined,
          true,
        );
      } catch (error) {
        // Thrown on, it would close the connection that sent the receipt.
        // Closed, the one that lacks events comes back and resumes.
        logger.warn(
          '[ServerMatchHost] catching a connection up failed; it resumes when it reconnects',
          error,
        );
        this.tearDownRefusedJoin(socket);
      }
    }
  }

  /**
   * A replay to one tab can number events that another tab of this player was
   * not sent: held-back ones, or a saved order whose sending failed. That tab
   * is behind: its next live event would leave a gap, and its catch-up would
   * start after that gap.
   */
  private holdBackLackingTabs(playerId: string): void {
    const newest = this.deliveryCursors.issued(playerId) - 1;
    for (const { socket, playerId: owner } of this.lifecycle.attachedSockets())
      if (
        owner === playerId &&
        (this.broadcaster.deliveredCursor(socket) ?? -1) < newest
      )
        this.broadcaster.fallBehind(socket);
  }

  /**
   * Drain publications a previous run committed but never sent. The registry bootstrap calls this after recovery
   * restores the viewer delivery cursors - the cursors are what let the
   * undelivered-only broadcast skip viewers who already hold a frame.
   * Safe to call any time; a store without the outbox is a no-op.
   */
  resumePendingEventPublications = async (): Promise<void> => {
    if (!hasPublicationOutbox(this.store)) return;
    await resumePendingPublications({
      matchId: this.matchId,
      publications: this.store,
      broadcastEvent: (message) => this.broadcastUndeliveredEvent(message),
    });
  };

  private readonly safeSend = this.broadcaster.safeSend;

  /** Remember a player's name for the seat they take. */
  registerPlayerRef = ({ playerId, displayName }: IPlayerRef): void =>
    void this.playerRefs.set(playerId, { playerId, displayName });

  /**
   * Repeats their own choices to every connection of a player, or of every
   * player when seats changed, because a choice belongs to a seat.
   */
  private async tellOwnPicks(chosenBy?: string): Promise<void> {
    const meta = await this.store.getMatchMeta(this.matchId);
    if (!picksUnitsInLobby(meta)) return;
    for (const { playerId, socket } of this.lifecycle.attachedSockets())
      if (chosenBy === undefined || playerId === chosenBy)
        this.safeSend(socket, ownPicks(meta, playerId));
  }

  /**
   * Top-level lobby intent dispatcher. Loads the current meta, routes
   * by kind, persists the new seats, and broadcasts a `LobbyUpdated`
   * envelope to every attached socket. Returns the broadcasts (errors +
   * the LobbyUpdated message) so tests can assert without reaching
   * into the socket mock.
   */
  private async handleLobbyIntent(
    envelope: IIntent,
    connectionKey?: string,
  ): Promise<readonly IServerMessage[]> {
    const wasPaused = this.isPausedForReconnect();
    const messages = await handleLobbyIntentWithContext(
      buildLobbyContext(this.internals(false, connectionKey)),
      envelope,
    );
    if (envelope.intent.kind === 'PickUnit') {
      if (!messages.some((message) => message.kind === 'Error'))
        await this.tellOwnPicks(envelope.playerId);
    } else if (messages.some((message) => message.kind === 'LobbyUpdated'))
      await this.tellOwnPicks();
    // Seats may have changed - revoked members
    // lose publication + reconnect access immediately.
    await this.revalidateAttachedViewers();
    if (envelope.intent.kind === 'ForfeitMatch') {
      // Only a forfeit that ended the match lifts its pause. A
      // refused one (non-host, engine refusal) leaves every cause intact.
      if (!messages.some((message) => message.kind === 'Error')) {
        this.isPaused = false;
        this.opponentFaulted = false;
        if (wasPaused) this.broadcastPauseState();
      }
    }
    return messages;
  }
}

/**
 * Recovery's rollback-reader decision, exported so the fail-closed boundary
 * is assertable directly: `isJournalAuthorityEnabled()` collapses
 * `legacy-compatible` and `blocked` into the same `false`, and those two
 * are exactly the outcomes this function must not confuse.
 */
export async function selectRecoveredMatchRollbackReader(
  matchId: string,
  store: IMatchStore,
  session: InteractiveSession,
): Promise<MatchRollbackReaderDecision> {
  try {
    const baseline = isJournalAuthorityBaselineStore(store)
      ? store.getJournalAuthorityBaseline(matchId)
      : null;
    const derived = deriveMatchJournalAuthorityStartedHead(store, matchId);
    const events = session.getSession().events;

    // The mirrored effective head alone says whether the journal started. A
    // `mp_journal_authority_started` row of an older version is not read.
    //
    // An unreadable head reads as no head: while the capability database is
    // closed nothing can say whether one exists.
    // `mp_journal_authority_baseline` cannot stand in for it, because it says
    // the match was ADMITTED, and a match can be admitted while its events
    // never reached the journal. Refusing on it would block a match whose log
    // is readable. matchMarkerRetirementRecovery.sqlite.test.ts pins this.
    const startedHead: IMatchJournalAuthorityStartedHead | null =
      derived.kind === 'started' ? derived.head : null;

    if (startedHead == null) {
      const legacyHead = headFromLegacyEvents(
        matchId,
        events,
        baseline?.effectiveGeneration ?? MATCH_BASELINE_FIRST_GENERATION,
      );
      return selectMatchRollbackReader({
        baseline,
        started: null,
        recordedHead: legacyHead,
        refoldedHead: legacyHead,
        supportedEffectiveGeneration: MATCH_BASELINE_FIRST_GENERATION,
      });
    }

    const receipt = store.getLastCommandReceipt
      ? await store.getLastCommandReceipt(matchId)
      : null;
    const recordedHead = journalHeadFromReceipt(startedHead, receipt);
    const refoldedHead = refoldedJournalHead(
      startedHead,
      receipt?.lastRevision ?? null,
      session,
    );
    return selectMatchRollbackReader({
      baseline,
      started: startedHead,
      recordedHead,
      refoldedHead,
      supportedEffectiveGeneration: await supportedRecoveredGeneration(
        matchId,
        store,
        startedHead,
        session,
      ),
    });
  } catch (error) {
    logger.warn('[ServerMatchHost] rollback reader selection failed', error);
    return { kind: 'blocked', reason: 'recovery-fact-read-failed' };
  }
}

/**
 * The generation this reader reads for a started head. The live path is
 * the first generation. A rewound head's generation is supported only when
 * `proveRewoundEffectiveGeneration` re-derives it from the journal path,
 * the supersession chain and the cut match log; the stored head alone never
 * raises it. The selector still holds the head to the receipt.
 */
async function supportedRecoveredGeneration(
  matchId: string,
  store: IMatchStore,
  startedHead: IMatchJournalAuthorityStartedHead,
  session: InteractiveSession,
): Promise<number> {
  if (isLivePathBranchId(startedHead.branchId))
    return MATCH_BASELINE_FIRST_GENERATION;
  const proof = await proveRewoundEffectiveGeneration(
    matchId,
    store,
    startedHead,
    session.getSession().events,
  );
  if (proof.kind === 'proven') return proof.effectiveGeneration;
  logger.warn(
    `[ServerMatchHost] rewound generation ${startedHead.effectiveGeneration} of match ${matchId} is unproven: ${proof.reason}`,
  );
  return MATCH_BASELINE_FIRST_GENERATION;
}

function headFromLegacyEvents(
  matchId: string,
  events: readonly IGameEvent[],
  effectiveGeneration: number,
): IMatchJournalAuthorityHead {
  return {
    streamType: 'match',
    streamId: matchId,
    branchId: MATCH_BASELINE_BRANCH_ID,
    revision:
      events.length > 0 ? itemAt(events, events.length - 1).sequence : -1,
    digest: digestRetainedMatchHistory(events),
    effectiveGeneration,
  };
}

function journalHeadFromReceipt(
  startedHead: IMatchJournalAuthorityStartedHead,
  receipt: Awaited<
    ReturnType<NonNullable<IMatchStore['getLastCommandReceipt']>>
  >,
): IMatchJournalAuthorityHead | null {
  if (receipt?.expectedPostStateDigest == null) return null;
  return {
    ...startedHead,
    revision: receipt.lastRevision,
    digest: receipt.expectedPostStateDigest,
  };
}

function refoldedJournalHead(
  startedHead: IMatchJournalAuthorityStartedHead,
  expectedRevision: number | null,
  session: InteractiveSession,
): IMatchJournalAuthorityHead | null {
  const events = session.getSession().events;
  const last = events[events.length - 1];
  if (
    last == null ||
    expectedRevision == null ||
    last.sequence !== expectedRevision
  ) {
    return null;
  }
  return {
    ...startedHead,
    revision: last.sequence,
    digest: digestCommandPostState(session.getSession()),
  };
}

/**
 * Bootstrap default for a host created without an explicit request.
 * An explicit `bootstrap.journalAuthority` wins; otherwise the runtime
 * mode getter selects authority. Tests can select a fixture mode without
 * changing the production constant.
 */
export function resolveBootstrapJournalAuthority(
  requested: boolean | undefined,
): boolean {
  return requested ?? getCombatJournalAuthorityMode() === 'enabled';
}
