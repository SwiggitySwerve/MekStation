/**
 * ServerMatchHost — server-side wrapper around one `InteractiveSession`.
 *
 * Responsibilities:
 *   - Own the lifetime of one `InteractiveSession` per active match.
 *   - Accept `Intent` envelopes, validate, dispatch into the engine.
 *   - Compute the *diff* of new events produced by the engine call,
 *     append each one to the `IMatchStore` (write-through), and
 *     broadcast `Event` envelopes to every connected socket for this
 *     match (including the originator — clients drive their state from
 *     broadcasts, not local optimism).
 *   - Manage per-socket heartbeats (server pings every 20s; missing
 *     inbound traffic for >60s is treated as a dead connection).
 *   - Expose `closeMatch` for clean shutdown (clears sockets, kills
 *     heartbeats, marks the store closed).
 *
 * Wave 3a — authoritative roll arbitration:
 *   - The host owns a single `IServerDiceRoller` (crypto-backed by
 *     default, `SeededDiceRoller` when the debug `?seed=N` query was
 *     supplied) and exposes it to `InteractiveSession` via a stable
 *     indirection callback. Per-intent, the host swaps in a fresh
 *     `RollCapture` so every d6 the engine consumes lands in a buffer
 *     scoped to the intent. After the engine returns, the host stamps
 *     the captured rolls onto the new event payloads (via `payload.rolls`)
 *     and ALSO rejects any inbound intent whose payload smuggles dice
 *     fields (zod refinement on `IntentSchema`).
 *
 * Architecture: this class is a thin orchestrator. The heavy concerns
 * live in co-located collaborators — `ServerMatchSocketLifecycle`,
 * `ServerMatchBroadcaster`, `ServerMatchHostCapture` (roll capture),
 * `ServerMatchHostOutcomePublisher` (Wave 5 publish safety net), and
 * the `ServerMatchHost*` free-function modules for replay / intent /
 * lobby / reconnect logic. `ServerMatchHostContexts` assembles the
 * plain context objects those free functions consume.
 *
 * Out of scope for this wave:
 *   - Lobby intents (Wave 3b)
 *   - Outcome bus passthrough (Wave 5 wires it).
 */

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IAdaptedUnit } from '@/engine/types';
import type { CampaignSyncSession } from '@/lib/multiplayer/server/CampaignSyncSession';
import type { IServerDiceRoller } from '@/lib/multiplayer/server/IServerDiceRoller';
import type { IPublishNetworkedCommandResultInput } from '@/lib/multiplayer/server/ServerMatchHostCommandResults';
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
  refuseFogSocket,
  socketRefusal,
} from '@/lib/multiplayer/server/fogMatchAdmission';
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
  recordProcessShadowComparison,
  type IMatchJournalAuthorityHead,
  type JournalAuthorityRecovery,
  type ShadowComparisonRecord,
} from '@/lib/multiplayer/server/matchJournalAuthority';
import {
  MATCH_ROLLBACK_PRESERVED_FACTS,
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
  bindCampaignGmHostProbe,
  type ICampaignGmHostProbe,
} from '@/lib/multiplayer/server/reconnection/campaignGmHostProbe';
import {
  migrateHostIfNeeded,
  type IHostMigrationResult,
} from '@/lib/multiplayer/server/reconnection/HostMigration';
import { IntentRateLimiter } from '@/lib/multiplayer/server/reconnection/IntentRateLimiter';
import { PendingPeerTracker } from '@/lib/multiplayer/server/reconnection/PendingPeerTracker';
import { SeededDiceRoller } from '@/lib/multiplayer/server/RollCapture';
import {
  isSaturated,
  ServerMatchBroadcaster,
} from '@/lib/multiplayer/server/ServerMatchBroadcaster';
import { publishNetworkedCommandResult } from '@/lib/multiplayer/server/ServerMatchHostCommandResults';
import {
  buildCommandResultContext,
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
  sendReplay,
} from '@/lib/multiplayer/server/ServerMatchHostReplay';
import { ServerMatchSocketLifecycle } from '@/lib/multiplayer/server/ServerMatchSocketLifecycle';
import {
  matchLogStorage,
  type MatchLogStorage,
} from '@/lib/p2p/matchLogStorage';
import { readServerCustomCombatDefinition } from '@/services/units/serverCustomCombatDefinition';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import {
  type IIntent,
  type IEventMessage,
  type IMatchPaused,
  type IServerMessage,
  nowIso,
} from '@/types/multiplayer/Protocol';
import { itemAt } from '@/utils/indexed';
import { logger } from '@/utils/logger';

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
import { holdsLobbySeat } from './lobby/lobbyPresence';
import { launchedUnits, ownPicks } from './lobby/sealedPicks';
import { updateMatchSeats } from './lobby/seatUpdate';
import { lobbyUpdate } from './lobbyUpdate';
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
import {
  bindBootstrapMatchId,
  buildHostSession,
  type IMatchHostBootstrap,
} from './ServerMatchHostBootstrap';
import { ServerMatchHostCapture } from './ServerMatchHostCapture';
import {
  decideCommandBatch,
  digestCommandPostState,
} from './ServerMatchHostDecision';
import {
  broadcastEvent as broadcastEventWithContext,
  broadcastUndeliveredEvent as broadcastUndeliveredEventWithContext,
  persistInitialEvents,
} from './ServerMatchHostEvents';
import { handleIntent as handleIntentWithContext } from './ServerMatchHostIntent';
import {
  commitJournalAuthorityCommand,
  resumeCommittedCommand,
} from './ServerMatchHostJournalAuthority';
import {
  concedeSides,
  handleLobbyIntent as handleLobbyIntentWithContext,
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
type PendingPeerSnapshot = {
  readonly playerId: string;
  readonly slotId: string;
};

// =============================================================================
// Socket abstraction
// =============================================================================

// Re-exported for external consumers (e.g. websocket upgrade handler) so the
// canonical home (`ServerMatchSocketTypes`) doesn't force a path change.
export type { IMatchSocket } from './ServerMatchSocketTypes';

// =============================================================================
// Engine bootstrap input — Wave 1 keeps it minimal
// =============================================================================

// =============================================================================
// Host
// =============================================================================

import {
  AuthorizedViewerError,
  AuthorizedViewerResolver,
  type IAuthorizedViewer,
} from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import { mintVerifiedPrincipal } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';
import { MatchSeatMembershipSource } from '@/lib/multiplayer/server/authorization/MatchSeatMembershipSource';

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
  /** Per-viewer gapless delivery numbering (umbrella 11.1). */
  private readonly deliveryCursors: ViewerDeliveryCursors;
  private session: InteractiveSession;
  private lastBroadcastSeq: number;
  private closed = false;
  private divergenceDetected = false;
  private lastJournalRecovery: JournalAuthorityRecovery | null = null;
  private pendingJournalCommandId?: string;
  private lastShadowComparison: ShadowComparisonRecord | null = null;
  private shadowComparisons = 0;
  private shadowMismatches = 0;
  private journalAuthorityEnabled: boolean;
  private readonly journalAuthorityShadow: boolean;
  private admissionRefusal: IJournalAuthorityAdmissionRefusal | null;
  private readonly rollbackBlockReason: MatchRollbackBlockedReason | null;
  /**
   * Where a terminal command refusal is recorded (umbrella 18.2).
   * Resolved once per host: the selection reads process configuration,
   * not per-match state, and a host that outlives a database swap is
   * not a case this codebase has.
   */
  private readonly commandRejectionAudit: ICommandRejectionAuditPort | null;
  private readonly journalRandomSeed: number;
  private readonly journalDiceSeed: number;
  private journalPlayerUnits: readonly IAdaptedUnit[];
  private journalOpponentUnits: readonly IAdaptedUnit[];
  /**
   * Wave 3b: cache of `playerId -> IPlayerRef` so OccupySeat intents
   * can resolve a display name. `admitSocket` fills it from the name the
   * player signed in with.
   */
  private readonly playerRefs = new Map<string, IPlayerRef>();

  /**
   * Wave 4: per-pending-player grace timer registry. Owns the 120s
   * timeout per disconnected human seat. Cleared on reconnect, on
   * `MarkSeatAi`, or on `closeMatch` (the last via `clearAll`).
   */
  private readonly pendingPeers = new PendingPeerTracker();

  /**
   * Durable GM-host probe (LAW 62). Bound at construction from the
   * store's optional participant port so this class never value-imports
   * SQLite. Absent a ready GM row the probe is a silent no, which is
   * why ordinary tactical matches still migrate.
   */
  private readonly campaignGmHost: ICampaignGmHostProbe;

  /**
   * Wave 4: when at least one human seat is `pending`, the host pauses
   * engine-mutating intents (`Move`, `Attack`, `AdvancePhase`,
   * `Concede`). Lobby intents — including the `MarkSeatAi`/
   * `ForfeitMatch` host overrides — are still allowed.
   */
  private isPaused = false;
  private opponentEpoch = 0;
  private opponentFaulted = false;
  private campaignPause: CampaignSyncSession | null = null;
  private releaseCampaignPause: (() => void) | undefined;

  /**
   * Wave 3a: the roll-capture cluster (source roller + per-intent
   * `RollCapture` swap + per-event stamping). A dedicated collaborator
   * so the host stays a thin orchestrator.
   */
  private capture: ServerMatchHostCapture;
  /** Only an explicitly seeded debug host may reseed its dice after rewind. */
  private readonly seededRewindDice: boolean;

  /**
   * Wave 5: server-side `CombatOutcomeReady` publish safety net. A
   * dedicated collaborator owning the idempotency guard; the host
   * calls `tryPublish()` from `closeMatch` and the `ForfeitMatch` path.
   */
  private outcomePublisher: ServerMatchHostOutcomePublisher;

  /**
   * harden-multiplayer-transport (M2), design D6 — per-connection
   * token-bucket intent rate limiter. One limiter per host; each
   * connection gets its own bucket keyed by socket identity.
   */
  private readonly rateLimiter = new IntentRateLimiter();

  /**
   * harden-multiplayer-transport (M2), design D7 — per-match
   * accepted-intent-id set for replay-attack detection. Reconstructed
   * from the event log when a match is recovered on server restart so
   * the replay window does not reopen.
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
  /**
   * M-H4: a committed rewind whose live rebuild failed before the host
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
   * Construct directly from an existing `InteractiveSession`. Used by
   * tests + by the registry once it has a session ready.
   *
   * Per Wave 3a: when the caller pre-built the session, they are
   * responsible for wiring the host's `dispatchD6Roller` into the
   * `InteractiveSession` constructor (or accepting that the engine will
   * fall back to its default `Math.random`). For the production code
   * path, prefer `ServerMatchHost.create()` which threads the dice
   * plumbing automatically.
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
    this.campaignGmHost = bindCampaignGmHostProbe(store);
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
        preserved: MATCH_ROLLBACK_PRESERVED_FACTS,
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
    this.journalAuthorityShadow =
      !options.recovered &&
      !this.journalAuthorityEnabled &&
      getCombatJournalAuthorityMode() === 'shadow';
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
      onLastSocketDropped: (playerId) => {
        if (this.closed) return;
        // Fire-and-forget — meta lookup is async but socket close is
        // sync. Failures here just skip the degradation path; the match
        // keeps running rather than crashing.
        // harden-multiplayer-transport (M2): a host-connection loss
        // runs BOTH paths — host migration (design D4, privilege
        // reassignment to a survivor) AND the grace path (design D5,
        // pause-not-abort). They are independent: migration keeps
        // privileged ops available while the pause waits out the
        // dropped seat's grace window.
        this.opponentEpoch += 1;
        void this.queueCommand(() => this.handleSocketDropped(playerId)).catch(
          (error) => {
            logger.error('[ServerMatchHost] disconnect handling failed', error);
          },
        );
      },
    });
    if (options.recovered) {
      // Recovery path (design D3): the session was rebuilt by replaying
      // the durable event log, so the store already holds every event.
      // Do NOT re-persist — set the broadcast cursor to the tail and
      // reconstruct the replay-attack window from the stored log so a
      // restart does not reopen it (design D7).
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
   * Convenience factory: build a `ServerMatchHost` from a bootstrap
   * blob without forcing the caller to import `InteractiveSession`.
   *
   * Per Wave 3a: this is THE production code path for spinning up a
   * server-authoritative session. Sets up the dice plumbing
   * (crypto-backed by default; `SeededDiceRoller` if `bootstrap.diceSeed`
   * is set) and threads a stable indirection callback into the engine
   * so per-intent `RollCapture` swaps stay invisible to resolvers.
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
   * harden-multiplayer-transport (M2), design D3 — recovery factory.
   *
   * Build a `ServerMatchHost` for a match recovered from the durable
   * store on server startup. The caller has already replayed the
   * stored event log into `session` (via `hydrateGameSessionFromEvents`
   * wrapped in an `InteractiveSession`). This constructor variant skips
   * the initial-event persist (the events are already durably stored)
   * and reconstructs the replay-attack window from the log so a
   * restart does not reopen it.
   *
   * A reconnecting client's `SessionJoin` with its `lastSeq` then
   * streams the missing events through the already-built replay path —
   * recovery does not need to do anything special for that.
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
      opponentUnits: units.filter((unit) => unit.side === GameSide.Opponent),
    });
    if (mission) {
      await host.unitControl.load();
      await host.bindCampaignPause(mission.sessionId);
    }
    // Pass 0 for terminal combat: a crash after the terminal transaction but
    // before notification resumes from the row before this host accepts work.
    await host.publishDurableCombatOutcome();
    return host;
  }

  /**
   * Reload persisted delivery slots and their applied receipts. A store
   * without the delivery port, or a slot load error, leaves the mapping
   * empty so SessionJoin falls back to a full replay. Missing/unreadable
   * receipts leave only that viewer's restored slots unacked.
   */
  restorePersistedViewerDeliveries = async (): Promise<void> => {
    if (!hasViewerDeliveryStore(this.store)) return;
    try {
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
            ack.deliverySequence >= 0 &&
            ack.deliverySequence < issued
          ) {
            this.deliveryCursors.acknowledge(playerId, ack.deliverySequence);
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
    }
  };

  /**
   * Rebuild the live engine from the activated rewind branch. The
   * commit route calls this after `kind === 'committed'`. A failure
   * still rejects; one before the branch claim leaves the rebuild
   * pending (M-H4).
   */
  rebuildFromActivatedBranch = (
    input: IRewindRebuildRequest,
  ): Promise<void> => {
    this.opponentEpoch += 1;
    return this.queueCommand(async () => {
      // A closed host serves nobody and a restart folds the branch, so
      // a rebuild here would only rewrite a dead session. Checked inside
      // the queue: the host may close while this waits its turn (D-2b).
      if (this.closed) return;
      await this.runRewindRebuild(input);
      await this.settleUnitControl();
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
   * M-H4: inside the command queue, retry a pending rebuild the same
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
   * folds onto an activated branch (D-2c).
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
    );
  }

  /**
   * After replaceSession (or a recovered fold) the host serves this
   * activated branch. A failed rebuild must not call this.
   */
  adoptServedBranch = (branchId: string): void => {
    if (this.liveServedBranchId !== branchId)
      this.pendingJournalCommandId = undefined;
    this.liveServedBranchId = branchId;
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
      setServedBranchId: (branchId) => {
        this.adoptServedBranch(branchId);
      },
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
        this.fogFrames.reset();
      },
      markViewersForResync: this.markViewersForResync,
      setRewindReplayCeiling: (sequence) => {
        this.boundReplayToEffectiveHead(sequence);
      },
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
   * throws is logged; the rebuild itself has already completed.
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
        this.fogStreamChanges.knows(playerId) &&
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

  // ---------------------------------------------------------------------------
  // Socket management
  // ---------------------------------------------------------------------------

  /**
   * Attach a socket to this match. Spins up the per-socket heartbeat
   * timer. Caller is responsible for sending the replay stream
   * (`ReplayStart` + `ReplayChunk` + `ReplayEnd`) right after — the
   * host doesn't send replay automatically because the WebSocket
   * upgrade handler also needs to react to `BAD_ENVELOPE` rejections
   * before then.
   */
  /**
   * Membership-gated admission (authority-audit PR 2): the ONLY
   * production path onto the socket registry. The resolver must return
   * an active authorized viewer for this match session BEFORE the
   * socket attaches - no baseline, replay, lobby, or event payload is
   * ever sent to an unadmitted socket. Client-supplied role/ownership
   * fields play no part: the upgrade handler's verified player id is
   * the identity, and the durable seat/roster row is the authority.
   * Failure sends a typed AUTH_REJECTED and closes.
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
   * mutation (authority-audit PR 2): revocation closes subsequent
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
    // Wave 4: a (re)connecting socket whose playerId was on the
    // pending list resolves the pause (or at least one slot of it).
    // Clear the timer here; the actual MatchResumed broadcast happens
    // in `handleSessionJoin` after we've re-bound the seat metadata,
    // so the order matches the proposal: replay → LobbyUpdated →
    // MatchResumed.
    this.pendingPeers.clearPending(playerId);
    this.unitControl.noteReturned(playerId);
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

  /**
   * The reconnect time of `playerId` ran out. A teammate takes over inside
   * the match queue; false when their side has nobody left and concedes.
   */
  private takeOverUnits = (playerId: string): boolean => {
    if (!this.unitControl.noteLost(playerId, this.pendingPeers.isPending))
      return false;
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
    return true;
  };

  /** Commit a server-made end of the game like any other order. */
  private async commitConcession(
    envelope: Pick<IIntent, 'playerId' | 'intentId'>,
    sides: readonly GameSide[],
    connectionKey?: string,
  ): Promise<readonly IServerMessage[] | null> {
    if (!this.journalAuthorityEnabled) return null;
    const result = await commitJournalAuthorityCommand(
      buildIntentContext(this.internals(false, connectionKey)),
      envelope,
      (deps) =>
        decideCommandBatch(
          this.session,
          (scratch) => concedeSides(scratch, sides),
          deps,
        ),
    );
    return result.messages;
  }

  /**
   * The reconnect time of a player ran out and nobody stands in: with two or
   * more other sides left, theirs leaves and the battle goes on.
   */
  private leaveFreeForAll = (playerId: string): boolean => {
    if (!this.unitControl.sideLeaving(playerId)) return false;
    void this.queueCommand(async () => {
      // Orders queued before this one may have thinned the field.
      const side = this.unitControl.sideOf(playerId);
      if (side) await this.unitControl.concede(side);
      if (!this.maybeResume() && this.isPaused && !this.closed)
        this.broadcastPauseState();
      await this.driveOpponent();
    }).catch((error) => {
      logger.error('[ServerMatchHost] side removal failed', error);
    });
    return true;
  };

  /** The host does not wait for the reconnect time of an awaited teammate. */
  private takeOverSeat = async (
    playerId: string,
  ): Promise<readonly IServerMessage[]> => {
    this.pendingPeers.clearPending(playerId);
    this.unitControl.noteLost(playerId, this.pendingPeers.isPending);
    const messages = await this.settleUnitControl();
    // Another seat may still be awaited; the pause then names only that one.
    if (this.isPaused && !this.closed) this.broadcastPauseState();
    return messages;
  };

  /** Commit the unit handovers due now and lift a pause they resolve. */
  private async settleUnitControl(): Promise<readonly IServerMessage[]> {
    const messages = await this.unitControl.settle();
    if (messages.length > 0) this.maybeResume();
    return messages;
  }

  /**
   * Start the reconnect time of each absent commander who is due one and has
   * none running (see `unannouncedAbsentees`). A rewind drops the delivery
   * numbers, so after one everybody counts as having opened the battle.
   */
  private async startMissingReconnectTimes(): Promise<void> {
    for (const playerId of this.unitControl.unannouncedAbsentees(
      (id) =>
        this.rewindReplayCeiling !== null ||
        this.deliveryCursors.issued(id) > 0,
    ))
      if (!this.pendingPeers.isPending(playerId))
        await this.maybeMarkPlayerPending(playerId);
  }

  /**
   * Wave 4: look up whether `playerId` occupies a `human` seat in an
   * `active` match. If so, register the grace timer and broadcast
   * `MatchPaused` (idempotent — broadcast only on first pending peer).
   */
  private async maybeMarkPlayerPending(playerId: string): Promise<void> {
    await maybeMarkPlayerPending(
      buildReconnectContext(this.internals()),
      playerId,
    );
  }

  /**
   * harden-multiplayer-transport (M2): a socket fully dropping for
   * `playerId` runs two independent paths:
   *   - design D4 — if the dropped player held `hostPlayerId`, host
   *     migration promotes the longest-connected surviving human seat
   *     so privileged operations stay available. Campaign GM hosts
   *     refuse that promotion; `hostPlayerId` stays the GM.
   *   - design D5 — the dropped seat enters the pending/grace path so
   *     the match pauses rather than aborting. GM refusal still takes
   *     this path so the session reaches the durable paused state.
   * Migration runs first so a privileged op issued during the pause
   * window is authorized against the already-migrated host.
   */
  private async handleSocketDropped(playerId: string): Promise<void> {
    if (this.closed || this.lifecycle.snapshotConnectedSince().has(playerId))
      return;
    const meta = await this.store.getMatchMeta(this.matchId);
    // Socket admission can run while the queued drop is reading metadata.
    if (this.closed || this.lifecycle.snapshotConnectedSince().has(playerId))
      return;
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
          this.lifecycle.snapshotConnectedSince().has(playerId) ||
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
    this.announceLobbyPresence(meta, playerId);
    await this.migrateHostIfNeeded(playerId);
    // A stand-in who leaves hands units back to an owner who is here now.
    await this.settleUnitControl();
    if (!this.unitControl.battleNeeds(playerId)) {
      // The drop stopped the computer's turn; nobody is awaited, so go on.
      await this.driveOpponent();
      return;
    }
    await this.maybeMarkPlayerPending(playerId);
  }

  /** The lobby as every member sees it now. */
  private lobbyNow(meta: IMatchMeta) {
    return lobbyUpdate(
      meta,
      this.session.getSession(),
      this.lifecycle.hasPlayer,
    );
  }

  /**
   * Sends the lobby again when a seated player's connection is lost or back.
   * A match that has started pauses instead.
   */
  private announceLobbyPresence(meta: IMatchMeta, playerId: string): void {
    if (holdsLobbySeat(meta, playerId)) this.broadcast(this.lobbyNow(meta));
  }

  /**
   * Design D4 — promote a survivor to `hostPlayerId` when the host's
   * connection is lost. A no-op when `playerId` was not the host, when
   * no human seat survives, or when the dropped host is the campaign GM
   * (the grace path then pauses the match with hostPlayerId unchanged).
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
        campaignGmHost: this.campaignGmHost,
      },
      playerId,
    );
  }

  /**
   * Wave 4: resolve the pause when the last pending peer reconnects.
   */
  private maybeResume(): boolean {
    return maybeResume({
      matchId: this.matchId,
      isPaused: this.isPaused,
      pendingPeers: this.pendingPeers,
      unattended: this.unitControl.unattended(),
      setPaused: (paused) => {
        this.isPaused = paused;
      },
      broadcast: (message) => this.broadcast(message),
      pauseSnapshot: this.pauseSnapshot,
    });
  }

  /**
   * M-H3: one snapshot across every pause cause - pending peers, an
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

  /** M-H3: broadcast the snapshot, or `MatchResumed` once no cause remains. */
  private broadcastPauseState(): void {
    this.broadcast(
      this.pauseSnapshot() ?? {
        kind: 'MatchResumed',
        matchId: this.matchId,
        ts: nowIso(),
      },
    );
  }

  /** M-H3: human players and the GM may retry a faulted opponent. */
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

  /**
   * Bookkeeping called by the upgrade handler whenever ANY message
   * comes in for this socket. Resets the dead-connection timer.
   */
  noteInbound = (socket: IMatchSocket): void => {
    this.lifecycle.noteInbound(socket);
  };

  // ---------------------------------------------------------------------------
  // Replay
  // ---------------------------------------------------------------------------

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

  /** A committed command can outlive its author. Resume in the match queue
   * before building the next viewer's context. No connection key is bound,
   * so a private reply can never reach the seat that triggered recovery. */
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
    if (!journal?.enabled) return false;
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
          commandId: id,
        });
        return false;
      }
      const result = await resumeCommittedCommand(
        ctx,
        journal,
        { playerId: receipt.actorId, intentId: id },
        receipt,
      );
      return (
        result.recovery === null && this.pendingJournalCommandId === undefined
      );
    } catch (error) {
      logger.warn(
        '[ServerMatchHost] committed batch still awaiting publication',
        error,
      );
      return false;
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
      const view = this.viewerHead(playerId);
      const streamGeneration = view?.streamGeneration;
      // A restart may have lost the best-effort delivery map. The client
      // must then admit a new numbering from zero, even on the same branch.
      const missingDeliveries =
        view !== undefined &&
        heldGeneration === view.streamGeneration &&
        deliveryCursor !== undefined &&
        deliveryCursor > view.deliveryCursor;
      // A cursor from an older host has no generation. Its delivery
      // numbers cannot be interpreted as positions on this branch.
      const unmarkedResume =
        view !== undefined &&
        heldGeneration === undefined &&
        (deliveryCursor !== undefined ||
          (lastSeq !== undefined && this.rewindResyncViewers.has(playerId)));
      const otherStream =
        (await this.fogStreamChanges.changed(playerId)) &&
        this.deliveryCursors.issued(playerId) > 0;
      if (otherStream) this.deliveryCursors.forget(playerId);
      const replacesStream =
        otherStream ||
        unmarkedResume ||
        missingDeliveries ||
        previousBranch !== this.liveServedBranchId ||
        (heldGeneration !== undefined && heldGeneration !== streamGeneration);
      // A legacy lastSeq names the last event held. A delivery cursor is
      // viewer-local, so walk its missing suffix for the inclusive authority
      // start and omit any held events interleaved with a late reveal.
      // A rewind invalidates both cursors and the entire old receipt set.
      const fullReplay =
        this.rewindResyncViewers.has(playerId) || replacesStream;
      const cursor = fullReplay ? undefined : deliveryCursor;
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
        this.rewindResyncViewers.delete(playerId);
        // What this player missed has its numbers now.
        if (catchesUp || this.deliveryCursors.mayResume(playerId))
          this.endIsolation(playerId);
        if (socket.readyState !== 1) return;
        // A player's first socket ends their absence; a second one changes
        // nothing for the others.
        const own = this.lifecycle
          .attachedSockets()
          .filter((entry) => entry.playerId === playerId);
        if (own.length === 1)
          this.announceLobbyPresence(
            await this.store.getMatchMeta(this.matchId),
            playerId,
          );
        // M-H3 fault exit: a seated participant's join retries a faulted
        // opponent once. A spectator's join leaves the fault latched.
        const retry =
          this.opponentFaulted && (await this.isSeatedParticipant(playerId));
        if (retry) this.opponentFaulted = false;
        await this.settleUnitControl();
        await this.startMissingReconnectTimes();
        await this.driveOpponent();
        if (retry && !this.opponentFaulted) this.broadcastPauseState();
      }
    });

  // ---------------------------------------------------------------------------
  // Intent dispatch
  // ---------------------------------------------------------------------------

  /**
   * Apply an intent. Returns published events and private refusal replies.
   * Refusals are sent only to the submitting connection. Returning
   * them lets tests assert without reaching into the socket mock.
   *
   * `connectionKey` identifies the inbound socket so the per-connection
   * rate limiter (design D6) debits the right bucket. The WebSocket
   * upgrade handler passes the per-socket identity; tests may pass any
   * stable string (or omit it for a shared bucket).
   *
   * `verifiedPrincipalId` is required on the production socket path
   * (the binder passes the connection's admitted player id). Direct
   * host.handleIntent test callers may omit it; the intent module then
   * uses SERVER_INTERNAL_INTENT_CALLER so those in-process callers keep
   * working. That marker is not a wire grant of authority.
   */
  /**
   * Umbrella 4.1 - one serialized executor per match. Every intent -
   * validation, reducer execution, batch creation, publication - runs
   * to completion before the next begins, so concurrent player intents
   * cannot interleave inside a command's async windows. The chain is
   * per-host, so unrelated matches progress independently, and it
   * survives a rejected intent: each link resolves its own errors into
   * frames, and the tail swallows rejections so one failure cannot wedge
   * every later command (the same law as the campaign save chain).
   */
  private intentChain: Promise<unknown> = Promise.resolve();

  private queueCommand<T>(run: () => Promise<T>): Promise<T> {
    const queued = this.intentChain.then(run, run);
    this.intentChain = queued.catch(() => this.sendUnsentLater());
    return queued;
  }

  private unsentRetry?: ReturnType<typeof setTimeout>;
  private unsentAttempts = 0;

  /**
   * A command that failed may have saved events it could not send, for want of
   * a read. The next order would send them; this does not wait for one. The
   * pause doubles with each failure, up to ten seconds.
   */
  private sendUnsentLater(): void {
    if (this.closed || this.unsentRetry !== undefined) return;
    const pause = Math.min(250 * 2 ** this.unsentAttempts, 10_000);
    this.unsentAttempts += 1;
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
    await this.resumePendingEventPublications();
    await markMatchCompleted(
      this.store,
      this.matchId,
      this.session.getSession().events,
    );
    if (this.journalAuthorityEnabled) await this.publishDurableCombatOutcome();
    else this.tryPublishOutcome();
    await this.settleUnitControl();
    await this.driveOpponent();
    this.unsentAttempts = 0;
  };

  private async bindCampaignPause(sessionId: string): Promise<void> {
    if (this.campaignPause || this.closed) return;
    const entry = await getCampaignHostRegistry().getOrCreate(sessionId);
    if (!entry || this.closed) return;
    this.campaignPause = entry.syncSession;
    this.releaseCampaignPause = entry.syncSession.onPauseChanged(() => {
      this.opponentEpoch += 1;
      // M-H3: players learn the GM left or returned.
      if (!this.closed) this.broadcastPauseState();
      if (!this.isPausedForReconnect())
        void this.queueCommand(() => this.driveOpponent()).catch((error) => {
          logger.error('[ServerMatchHost] opponent resume failed', error);
        });
    });
  }

  private driveOpponent = (): Promise<readonly IServerMessage[]> => {
    const epoch = this.opponentEpoch;
    return driveCoopOpponent({
      context: () => buildIntentContext(this.internals(true)),
      current: () =>
        epoch === this.opponentEpoch &&
        !this.closed &&
        !this.isPausedForReconnect(),
      bindCampaign: (sessionId) => this.bindCampaignPause(sessionId),
      connected: (playerId) =>
        this.lifecycle.snapshotConnectedSince().has(playerId),
      crewConnected: () => this.unitControl.crewConnected(),
      halt: () => {
        this.opponentFaulted = true;
        this.broadcastPauseState();
      },
    });
  };

  handleIntent = async (
    envelope: IIntent,
    connectionKey?: string,
    verifiedPrincipalId?: string,
    source?: 'socket',
  ): Promise<readonly IServerMessage[]> => {
    // Capture wire provenance before enqueueing. A disconnected socket may
    // disappear from the registry before its already queued command runs.
    const fromSocket =
      source === 'socket' ||
      (connectionKey !== undefined &&
        this.intentConnections.has(connectionKey));
    return this.queueCommand(async () => {
      await this.retryPendingRewindRebuild();
      // A recovered order may start an automated activation even when the
      // arriving command will be refused for naming the previous view.
      if (await this.retryPendingPublication(envelope.intentId))
        await this.driveOpponent();
      // A takeover the store refused is tried again before the next order.
      if (this.unitControl.unattended().length > 0)
        await this.settleUnitControl();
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
      await this.acknowledgeHiddenOrder(envelope, connectionKey);
      // The order may have opened the phase in which units change hands, and
      // so may the opponent's reply.
      const answered = [...messages, ...(await this.settleUnitControl())];
      // A launch or a seat handed to the computer can leave a player away
      // whose reconnect time never began.
      if (messages.some((message) => message.kind === 'LobbyUpdated'))
        await this.startMissingReconnectTimes();
      answered.push(
        ...(await this.driveOpponent()),
        ...(await this.settleUnitControl()),
      );
      this.compareWithRecord();
      return answered;
    });
  };

  /**
   * With hidden information no frame names the order behind it: that would
   * tell the others of one. Only the sender learns that it was carried out.
   */
  private async acknowledgeHiddenOrder(
    { intentId }: IIntent,
    connectionKey?: string,
  ): Promise<void> {
    if (intentId === undefined || connectionKey === undefined) return;
    const { config } = await this.store.getMatchMeta(this.matchId);
    if (config.fogOfWar !== true) return;
    this.internals(false, connectionKey).sendRefusal({
      kind: 'IntentAck',
      matchId: this.matchId,
      ts: nowIso(),
      intentId,
    });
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

  publishHostCommandResult = async (
    input: IPublishNetworkedCommandResultInput,
  ): Promise<IEventMessage> => {
    if (this.closed) {
      throw new Error('Match is closed');
    }

    const message = await publishNetworkedCommandResult(
      buildCommandResultContext(this.internals()),
      input,
    );
    this.lastBroadcastSeq = Math.max(
      this.lastBroadcastSeq,
      (message.event as IGameEvent).sequence,
    );
    return message;
  };

  /**
   * harden-multiplayer-transport (M2) test/observability: drop a
   * connection's rate-limit bucket. The WebSocket upgrade handler calls
   * this on socket detach so per-socket state is not retained forever.
   */
  releaseConnection = (connectionKey: string): void => {
    this.intentConnections.delete(connectionKey);
    this.rateLimiter.release(connectionKey);
  };

  /** Test/observability: number of accepted intent ids retained. */
  acceptedIntentCount = (): number => this.acceptedIntents.size();

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  /**
   * Close the match: drop all sockets, kill heartbeats, mark the store.
   * Idempotent.
   */
  closeMatch = async (): Promise<void> => {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.unsentRetry);
    this.releaseCampaignPause?.();
    // Wave 4: cancel every pending grace timer so a finished match
    // doesn't keep Node alive (and so a delayed timer doesn't fire a
    // SeatTimedOut envelope on a closed host).
    this.pendingPeers.clearAll();
    // Wave 5: last-chance publish before we tear everything down.
    // If the match ended naturally (engine reached Completed) the bus
    // already fired through `InteractiveSession.tryFinalizeAndPublish`
    // and the publisher's `hostOutcomePublished` guard makes this a
    // no-op. If the match was force-closed mid-fight (host crash, admin
    // kill) and the win-condition predicate happens to trip, this
    // catches it.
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
    this.closed = true;
    clearTimeout(this.unsentRetry);
    // Same teardown as closeMatch minus the store write: a socket that
    // dropped mid-save must not leave a grace timer behind.
    this.releaseCampaignPause?.();
    this.pendingPeers.clearAll();
    this.dropAllSockets();
  };

  private dropAllSockets(): void {
    for (const socket of this.lifecycle.snapshot()) {
      this.safeSend(socket, {
        kind: 'Close',
        matchId: this.matchId,
        ts: nowIso(),
        reason: 'Match closed',
      });
      this.detachSocket(socket);
    }
  }

  /**
   * Wave 5: delegate to the outcome-publisher safety net. Kept as a
   * host method so the context builders can pass a stable callback.
   */
  private tryPublishOutcome = (): void => {
    if (!this.opensAtLaunch) this.outcomePublisher.tryPublish();
  };

  /**
   * Publish the terminal campaign handoff only from its durable row. This is
   * intentionally separate from the legacy engine-primary bus path: legacy
   * event-at-a-time commits have no terminal transaction to join.
   */
  private publishDurableCombatOutcome = async (): Promise<void> => {
    if (await publishDurableCombatOutcome(this.store, this.matchId)) {
      this.outcomePublisher.markPublishedFromDurableOutbox();
    }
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

  /** Most recent shadow compare; null when mode is not shadow. */
  getLastShadowComparison = (): ShadowComparisonRecord | null =>
    this.lastShadowComparison;

  /** Shadow compare counters for tests and the 4.2 cutover gate. */
  getShadowComparisonStats = (): {
    readonly comparisons: number;
    readonly mismatches: number;
  } => ({
    comparisons: this.shadowComparisons,
    mismatches: this.shadowMismatches,
  });

  /** True when this match was admitted to the journal-authority path. */
  isJournalAuthorityEnabled = (): boolean => this.journalAuthorityEnabled;

  /** Host-queryable admission refusal; null when creation was not refused. */
  getJournalAuthorityAdmissionRefusal =
    (): IJournalAuthorityAdmissionRefusal | null =>
      this.admissionRefusal ??
      getJournalAuthorityAdmissionRefusal(this.matchId);

  /** Whether `closeMatch` has run. */
  isClosed = (): boolean => this.closed;

  /** Wave 4 test/observability: is the match currently paused? */
  isPausedForReconnect = (): boolean =>
    this.isPaused || this.opponentFaulted || this.isGmAwaited();

  /** Wave 4 test/observability: snapshot pending peers (slot+player). */
  getPendingPeersForTests = (): ReadonlyArray<PendingPeerSnapshot> =>
    this.pendingPeers.getAllPending().map((p) => ({
      playerId: p.playerId,
      slotId: p.slotId,
    }));

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  /**
   * Assemble the `IServerMatchHostInternals` port the context builders
   * consume. A fresh object per call so the `closed` / `isPaused`
   * fields are captured by value at the moment a context is built —
   * matching the prior inline `*Context()` semantics exactly. All
   * callbacks are bound arrows so the free-function modules can hold
   * stable references without `this` rebinding.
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
      safeSend: (socket, message) => this.safeSend(socket, message),
      closeMatch: () => this.closeMatch(),
      maybeResume: () => this.maybeResume(),
      takeOverUnits: this.takeOverUnits,
      leaveFreeForAll: this.leaveFreeForAll,
      takeOverSeat: this.takeOverSeat,
      noteSeatReplaced: this.unitControl.noteSeatReplaced,
      commitConcession: (envelope, sides) =>
        this.commitConcession(envelope, sides, connectionKey),
      prepareBattle: this.prepareBattle,
      queueTimeout: (run) =>
        void this.queueCommand(async () => {
          if (this.closed) return;
          await this.retryPendingRewindRebuild();
          await this.retryPendingPublication();
          await run();
        }).catch((error) => {
          logger.error('[ServerMatchHost] reconnect timeout failed', error);
        }),
      unattendedSlots: this.unitControl.unattendedSlots(),
      isConnected: this.lifecycle.hasPlayer,
      installFreshCapture: () => this.capture.installFresh(),
      peekNewEvents: () =>
        drainNewEvents(this.session.getSession().events, this.lastBroadcastSeq)
          .events,
      drainNewEvents: () => this.drainNewEvents(),
      stampRollsOnNewEvents: (events) =>
        this.capture.stampRollsOnNewEvents(events),
      tryPublishOutcome: () => this.tryPublishOutcome(),
      handleLobbyIntent: (envelope) =>
        this.handleLobbyIntent(envelope, connectionKey),
      rateLimiter: this.rateLimiter,
      acceptedIntents: this.acceptedIntents,
      viewerResolver: this.viewerResolver,
      deliveryCursors: this.deliveryCursors,
      fogFrames: this.fogFrames,
      rewindReplayCeiling: this.rewindReplayCeiling,
      servedBranchId: this.servedBranchId(),
      commandRejectionAudit: this.commandRejectionAudit ?? undefined,
      rollbackBlockReason: this.rollbackBlockReason ?? undefined,
      journalAuthority:
        internalCommand ||
        this.journalAuthorityEnabled ||
        this.journalAuthorityShadow
          ? {
              enabled: internalCommand || this.journalAuthorityEnabled,
              pendingCommandId: this.pendingJournalCommandId,
              shadow: this.journalAuthorityShadow,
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
                this.pendingJournalCommandId = commandId;
              },
              setLastBroadcastSeq: (sequence) => {
                this.pendingJournalCommandId = undefined;
                this.lastBroadcastSeq = sequence;
                this.extendRewindReplay(sequence);
              },
              publishDurableCombatOutcome: () =>
                this.publishDurableCombatOutcome(),
              recordRecovery: (recovery) => {
                if (recovery?.kind === 'mirror-pending')
                  this.pendingJournalCommandId = recovery.commandId;
                this.lastJournalRecovery = recovery;
              },
              recordShadowComparison: (record) => {
                this.lastShadowComparison = record;
                this.shadowComparisons += 1;
                if (!record.equal) this.shadowMismatches += 1;
                recordProcessShadowComparison(record);
              },
            }
          : undefined,
    };
  }

  /**
   * Snapshot any events the engine appended since our last broadcast
   * cursor and advance the cursor. Pure read against the live session.
   */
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
  private broadcast = (message: IServerMessage): void =>
    void this.broadcaster.broadcast(message);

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
   * Undelivered-only broadcast (umbrella 7.1): identical recipient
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
   * Persist a participant's delivery acknowledgement (umbrella 5.1).
   *
   * The playerId is the connection's VERIFIED principal - the envelope
   * carries no player field at all, so an ack can only ever move its
   * own sender's receipt. Monotonicity lives in the store's SQL; a
   * stale or replayed ack is a durable no-op. A store without the
   * capability ignores acks entirely - the client keeps working off
   * its in-memory cursor exactly as before the frame existed.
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
    // Resume the same way a reconnect does, once little is unconfirmed and
    // the connection has room. It starts after what this connection was
    // handed, not after the receipt: the rest is still on its way, or the
    // receipt is another tab's. A client that lost something on the way asks
    // for it itself.
    if (this.deliveryCursors.unacked(playerId) >= MAX_VIEWER_UNACKED) return;
    const isolated = this.deliveryCursors.isIsolated(playerId);
    // Claimed together: a catch-up can publish the opponent's reply, which
    // must not overtake what this player's other tabs still lack.
    const lacking = this.lifecycle
      .attachedSockets()
      .filter(
        (attached) =>
          attached.playerId === playerId &&
          this.broadcaster.claimCatchUp(attached.socket, isolated),
      );
    for (const { socket } of lacking) {
      try {
        await this.handleSessionJoin(
          socket,
          playerId,
          undefined,
          this.matchId,
          this.broadcaster.deliveredCursor(socket),
          this.socketReaderMaxVersions.get(socket),
          streamGeneration,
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
  };

  /**
   * Let live events be numbered again. Another tab of this player that was
   * not sent everything yet is behind: its next live event would leave a
   * gap, and its catch-up would start after that gap.
   */
  private endIsolation(playerId: string): void {
    this.deliveryCursors.resume(playerId);
    const newest = this.deliveryCursors.issued(playerId) - 1;
    for (const { socket, playerId: owner } of this.lifecycle.attachedSockets())
      if (
        owner === playerId &&
        (this.broadcaster.deliveredCursor(socket) ?? -1) < newest
      )
        this.broadcaster.fallBehind(socket);
  }

  /**
   * Drain publications a previous run committed but never sent
   * (umbrella 7.1). The registry bootstrap calls this after recovery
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

  /**
   * Send to a single socket, swallowing send errors. Used for join +
   * replay paths where we don't want a single bad socket to throw out
   * of the upgrade handler.
   */
  private safeSend = (socket: IMatchSocket, message: IServerMessage): void =>
    void this.broadcaster.safeSend(socket, message);

  // ---------------------------------------------------------------------------
  // Wave 3b — lobby intent handlers
  // ---------------------------------------------------------------------------

  /** Remember a player's name for the seat they take. */
  registerPlayerRef = ({ playerId, displayName }: IPlayerRef): void =>
    void this.playerRefs.set(playerId, { playerId, displayName });

  /** Repeats a player's own choices to every connection they have. */
  private async tellOwnPicks(playerId: string): Promise<void> {
    const picks = ownPicks(
      await this.store.getMatchMeta(this.matchId),
      playerId,
    );
    for (const attached of this.lifecycle.attachedSockets())
      if (attached.playerId === playerId) this.safeSend(attached.socket, picks);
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
    if (
      envelope.intent.kind === 'PickUnit' &&
      !messages.some((message) => message.kind === 'Error')
    )
      await this.tellOwnPicks(envelope.playerId);
    // Authority-audit PR 2: seats may have changed - revoked members
    // lose publication + reconnect access immediately.
    await this.revalidateAttachedViewers();
    if (envelope.intent.kind === 'ForfeitMatch') {
      // M-H3: only a forfeit that ended the match lifts its pause. A
      // refused one (non-host, engine refusal) leaves every cause intact.
      if (!messages.some((message) => message.kind === 'Error')) {
        this.isPaused = false;
        this.opponentFaulted = false;
        if (wasPaused) this.broadcastPauseState();
      }
      this.tryPublishOutcome();
    }
    // A seat handed to the computer may leave others awaited: name only those.
    if (envelope.intent.kind === 'MarkSeatAi' && this.isPausedForReconnect()) {
      this.broadcastPauseState();
    }
    return messages;
  }
}

/**
 * Recovery's rollback-reader decision, exported so the fail-closed
 * boundary it now owns is assertable directly: `isJournalAuthorityEnabled()`
 * collapses `legacy-compatible` and `blocked` into the same `false`, and
 * those two are exactly the outcomes this function must not confuse.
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

    // ONE SOURCE OF "STARTED" (task 1.3, sub-prefix 3). The mirrored
    // effective head is it. S3-b's transition rule kept the
    // `mp_journal_authority_started` marker as a fallback wherever no
    // head could be read; that arm is gone here, and with it the second
    // fact that could disagree with the first. A marker row left behind
    // by the older, still-off task-2.3/2.4 path is now inert: it is not
    // read, and nothing writes one any more.
    //
    // AN UNREADABLE HEAD STILL READS AS NO HEAD, AND THAT IS STILL
    // TEMPORARY - BUT IT IS NOW S7-d's TO CLOSE, NOT THIS SLICE'S. A
    // store that could journal but has no open capability database
    // cannot say whether a head exists, and there is no
    // capability-db-independent record of whether this stream was ever
    // MIRRORED to discriminate on. `mp_journal_authority_baseline` is
    // not that record: it says the match was ADMITTED, and admission
    // and mirroring diverge in exactly this process state, because
    // `DurableMatchStore.mirrorCommittedBatch` returns early when the
    // capability database is closed. Refusing on the admission record
    // would block a match that is legitimately legacy-readable, which
    // task 1.7's own text protects. The durable per-match migration
    // state S7-d owes is the record that makes the refusal decidable;
    // the row "still selects the legacy reader for an admitted match
    // whose head is unreadable" in
    // matchMarkerRetirementRecovery.sqlite.test.ts pins today's answer
    // so that slice turns it red on purpose.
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
    return {
      kind: 'blocked',
      reason: 'recovery-fact-read-failed',
      preserved: MATCH_ROLLBACK_PRESERVED_FACTS,
    };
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
