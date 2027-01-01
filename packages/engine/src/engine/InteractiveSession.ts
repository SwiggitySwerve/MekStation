/**
 * Interactive Session
 * Turn-by-turn game session with player and AI control.
 */

import type { IGameOutcome } from '@/lib/battle-session/GameOutcomeCalculator';
import type { IDeriveCombatOutcomeOptions } from '@/lib/battle-session/outcome/combatOutcome';
import type { IWeapon } from '@/simulation/ai/types';
import type { IAssignedCatalogUnit } from '@/types/campaign/AssignedDesign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';
import type { FogDetail } from '@/types/gameplay/FogView';
import type {
  IBattleLaunchLinkage,
  IGameplaySessionIntents,
  IGameplaySessionPort,
} from '@/types/gameplay/GameplaySessionPort';
import type { IRuntimeMovementStateChangedPayload } from '@/types/gameplay/GameSessionMovementEvents';
import type { IGmCorrectionAppliedPayload } from '@/types/gameplay/GameSessionStatusEvents';
import type {
  Facing,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
} from '@/types/gameplay/HexGridInterfaces';
import type {
  IIndirectFireResolution,
  WeaponFireMode,
} from '@/types/gameplay/IndirectFireInterfaces';
import type { IBattleMissionSetting } from '@/types/scenario/BattleMission';
import type { IAircraftOrders } from '@/utils/gameplay/aerospace/flightState';
import type { IBombOrder } from '@/utils/gameplay/bombAttack';
import type { D6Roller } from '@/utils/gameplay/diceTypes';
import type { IHexAttackOrder } from '@/utils/gameplay/hexAttack';
import type {
  PhysicalOrderLimb,
  PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks';
import type { VehicleTurret } from '@/utils/gameplay/vehicleTurretLifecycle';

import { movementStateFacts } from '@/lib/battle-session/planning/movementStateContext';
import {
  movementStateChange,
  movementStateRefusal,
} from '@/lib/battle-session/planning/movementStateOrders';
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededD6Roller, SeededRandom } from '@/simulation/core';
import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  isMovementStateOrder,
  type IGameSession,
  type IGameConfig,
  type IGameCreatedPayload,
  type IGameUnit,
  type IGameEvent,
  type IGameState,
  type MovementEnhancementActivationKind,
  type MovementStateOrder,
  type StandUpMode,
  type IUnitOrderChoice,
  type UnitOrder,
} from '@/types/gameplay/GameSessionInterfaces';
import { weaponsAboard } from '@/utils/gameplay/aerospace/podWeapons';
import { chooseArrivalHex } from '@/utils/gameplay/arrivalHex';
import {
  dispatchVibroClawAttack,
  type VibroClawDispatchResult,
} from '@/utils/gameplay/battlearmor/vibroClawDispatch';
import { assertBattleOpeningMatches } from '@/utils/gameplay/battleOpening';
import { battleSides, isFreeForAll } from '@/utils/gameplay/battleSides';
import { agreedSize } from '@/utils/gameplay/boardShape';
import { chooseC3Network } from '@/utils/gameplay/c3Network/order';
import { orderEquipmentSwitch } from '@/utils/gameplay/equipmentSwitch';
import { createGmCorrectionAppliedEvent } from '@/utils/gameplay/gameEvents/gmCorrection';
import { createUnitRevealedEvent } from '@/utils/gameplay/gameEvents/unitRevealed';
import {
  createGameSession,
  lockAttack,
  startGame,
} from '@/utils/gameplay/gameSession';
import {
  assertActiveUnit,
  GameplayActionRefused,
  getActivePhaseUnitId,
} from '@/utils/gameplay/gameSessionActivation';
import { passPhaseActivation } from '@/utils/gameplay/gameSessionCore';
import { canUnitGoProne } from '@/utils/gameplay/gameSessionProne';
import { withGhostTargetRolls } from '@/utils/gameplay/ghostTargetOrders';
import { getGmCorrectionRefusal } from '@/utils/gameplay/gmCorrectionRules';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { withHullBreaches } from '@/utils/gameplay/hullBreach';
import { layMinesAfterMove } from '@/utils/gameplay/minefields/mineLaying';
import {
  altitudeOrderPatch,
  checkedMovementStatePatch,
  type AltitudeDirection,
} from '@/utils/gameplay/movement/altitudeOrder';
import { inPlaceOrderType } from '@/utils/gameplay/movement/postureInPlace';
import { battleMissionOpening } from '@/utils/gameplay/objectives/battleMission';
import { type VictoryWinner } from '@/utils/gameplay/objectives/customVictory';
import { recordedMission } from '@/utils/gameplay/objectives/missionCondition';
import { cloneRecoveredGameConfig } from '@/utils/gameplay/recoveredGameConfig';
import { seedHexTerrainFromGrid } from '@/utils/gameplay/sessionTerrain';
import { orderStealthArmor } from '@/utils/gameplay/stealthArmorSwitch';
import { withPassengerLosses } from '@/utils/gameplay/transport/passengerLosses';
import { enterTunnel } from '@/utils/gameplay/tunnels';
import { giveUnitOrder } from '@/utils/gameplay/unitOrders';
import { mayOrderTurretJamCleared } from '@/utils/gameplay/vehicleTurretLifecycle';
import { mayOrderWeaponJamCleared } from '@/utils/gameplay/vehicleWeaponJam';
import { timed } from '@/utils/timing';

import type { IVolleyGroup } from './InteractiveSession.actions';
import type { IInteractiveSessionRuntimeContext } from './InteractiveSession.runtime';
import type { IAdaptedUnit, IAvailableActions } from './types';

import {
  CombatOutcomeJournal,
  type IOutcomePublicationStorage,
} from './combatOutcomeJournal';
import {
  computeInteractiveSessionIndirectFireContext,
  getInteractiveSessionAvailableActions,
  getInteractiveSessionMovementCapability,
  getInteractiveSessionUnitWeapons,
} from './InteractiveSession.accessors';
import {
  applyInteractiveSessionFlight,
  lockMovementOrFlyOn,
} from './InteractiveSession.actions.flight';
import {
  activateInteractiveSessionMovementEnhancement,
  applyInteractiveSessionAttackCommand,
  applyInteractiveSessionMovementCommand,
  applyInteractiveSessionPhysicalAttackCommand,
  applyInteractiveSessionRuntimeMovementStateCommand,
  applyInteractiveSessionVolleyCommand,
  attemptInteractiveSessionStandUp,
  completeInteractiveSessionPhysicalAttackCommand,
  declareInteractiveSessionWithdrawal,
  ejectInteractiveSessionUnit,
  requestInteractiveSessionSpot,
  pivotInteractiveSessionTurret,
  twistInteractiveSessionTorso,
  type ApplyMovementArgs,
  type IInteractiveSessionPhysicalAttackOptions,
} from './InteractiveSession.commands';
import {
  applyInteractiveSessionBombing,
  applyInteractiveSessionHexAttackCommand,
} from './InteractiveSession.hexAttack';
import {
  getInteractiveSessionHost,
  requireHostMatchLog,
} from './InteractiveSession.host';
import {
  abortInteractiveSession,
  advanceInteractiveSession,
  concedeInteractiveSession,
  declareInteractiveResult,
  getInteractiveSessionOutcome,
  getInteractiveSessionResult,
  hasInteractiveSessionPublishedOutcome,
  isInteractiveSessionGameOver,
  runInteractiveSessionAI,
  tryFinalizeAndPublishInteractiveSession,
} from './InteractiveSession.lifecycle';
import { LocalRandomRecorder } from './InteractiveSession.localRandom';
import {
  hydrateRecoverableSessionFromMatchLog,
  hydrateSessionFromMatchLog,
  loadSessionOutcomePublication,
  type MatchLogHydrationStorage,
} from './InteractiveSession.persistence';
import {
  createRecoveredGridFromSession,
  deriveAdaptedUnitsFromSession,
  type ReadCustomCombatDefinition,
} from './InteractiveSession.recovery';
import { missingDiceRoller } from './InteractiveSession.resolvers';
import {
  appendAndPersistInteractiveSessionEvent,
  persistNewInteractiveSessionEvents,
} from './InteractiveSession.sessionEvents';
import {
  buildInteractiveSessionGameConfig,
  buildInteractiveSessionUnitMaps,
  gameUnitsWithAdaptedCombatSeeds,
} from './InteractiveSession.setup';
import {
  applyInteractiveSessionStrafe,
  type IStrafeOrder,
} from './InteractiveSession.strafing';
import { createLegacyUnseededRecoveryD6Roller } from './legacyUnseededRecoveryD6Roller';

type InteractiveSessionConstructorArgs = [
  mapRadius: number,
  turnLimit: number,
  random: SeededRandom,
  grid: IHexGrid,
  playerUnits: readonly IAdaptedUnit[],
  opponentUnits: readonly IAdaptedUnit[],
  gameUnits: readonly IGameUnit[],
  linkage?: IBattleLaunchLinkage,
  d6Roller?: D6Roller,
  optionalRules?: readonly string[],
  victoryConditions?: readonly string[],
  // The resolved seed the
  // caller's `d6Roller` (and, for engine callers, `random`) was
  // derived from. Hosted private dice always use the injected callback.
  seed?: number,
  environmentalConditions?: IGameConfig['environmentalConditions'],
  recoveredSession?: IGameSession,
  opening?: {
    readonly sequencedTurns?: boolean;
    readonly id?: string;
    /** A transient example must never append to player saves or publish outcomes. */
    readonly suppressOutcomePublication?: boolean;
    readonly houseRules?: IGameConfig['houseRules'];
    readonly minefields?: IGameCreatedPayload['minefields'];
    readonly mission?: IBattleMissionSetting | null;
    readonly hidden?: Pick<IGameConfig, 'fogOfWar' | 'fogDetail' | 'deployRow'>;
    readonly preferOpenStarts?: boolean;
  },
  // Local GameEngine battles only: stamps the random each batch consumed.
  localRandom?: LocalRandomRecorder,
];

function recoveredLinkageFromSession(
  session: IGameSession,
): IBattleLaunchLinkage {
  const created = session.events.find(
    (event) => event.type === GameEventType.GameCreated,
  );
  const payload = created?.payload as IGameCreatedPayload | undefined;
  return {
    campaignId: session.config.campaignId ?? null,
    contractId: session.config.contractId ?? null,
    scenarioId: session.config.scenarioId ?? null,
    encounterId: session.config.encounterId ?? null,
    ...(payload?.encounterMeta !== undefined
      ? { encounterMeta: payload.encounterMeta }
      : {}),
    ...(payload?.quickMeta !== undefined
      ? { quickMeta: payload.quickMeta }
      : {}),
  };
}

export class InteractiveSession
  implements IGameplaySessionPort, IGameplaySessionIntents
{
  /** Commands replace it through `runtimeContext.setSession`, which saves it. */
  private session: IGameSession;
  private gameConfig: IGameConfig;
  private readonly weaponsByUnit: Map<string, readonly IWeapon[]>;
  private readonly movementByUnit: Map<string, IMovementCapability>;
  private readonly gunneryByUnit: Map<string, number>;
  // Piloting + tonnage are
  // required by `declarePhysicalAttack` / `resolveAllPhysicalAttacks`.
  // Sourced from `IGameUnit` (piloting) and the adapter (tonnage falls
  // back to 65t when the catalog value is unusable).
  private readonly pilotingByUnit: Map<string, number>;
  private readonly tonnageByUnit: Map<string, number>;
  private readonly random: SeededRandom;
  private readonly grid: IHexGrid;
  private readonly botPlayer: BotPlayer;
  private runtimeContext: IInteractiveSessionRuntimeContext;
  /**
   * On the server
   * path, callers (`ServerMatchHost`) inject a roller backed by
   * `crypto.randomBytes` (or by a debug `SeededRandom` when the
   * `?seed=N` query param is set) so the server is the SOLE source of
   * randomness for game events.
   *
   * A local GameEngine battle records its own seeded draws. Browser
   * recovery resumes both streams from that evidence. A current
   * projection without a dice owner refuses any attempt to roll.
   * Legacy projections retain their original resolver defaults.
   */
  private readonly d6Roller?: D6Roller;
  private startedAt: string;
  private readonly outcomeJournal = new CombatOutcomeJournal();
  private outcomePublicationStorage: IOutcomePublicationStorage | undefined =
    getInteractiveSessionHost()?.matchLog;

  /** Scratch flag: finalize state on game-over but never touch the bus. */
  private suppressOutcomePublication = false;
  private deferCommandEffects = false;
  private matchLogDiverged = false;
  private failedSave: 'failed' | 'taken' | undefined;
  private endingSave: Promise<void> | undefined;
  private linkage: IBattleLaunchLinkage;
  private readonly localRandom?: LocalRandomRecorder;

  constructor(...args: InteractiveSessionConstructorArgs) {
    const [
      mapRadius,
      turnLimit,
      random,
      grid,
      playerUnits,
      opponentUnits,
      gameUnits,
      linkage = {},
      d6Roller,
      optionalRules = [],
      victoryConditions = ['elimination'],
      seed,
      environmentalConditions,
      recoveredSession,
      opening,
      localRandom,
    ] = args;
    this.random = random;
    this.localRandom = localRandom;
    this.suppressOutcomePublication =
      opening?.suppressOutcomePublication === true;
    this.grid = grid;
    this.botPlayer = new BotPlayer(random);
    this.startedAt = new Date().toISOString();
    this.d6Roller = d6Roller;

    // Per-unit lookup maps + game-config assembly live in
    // `InteractiveSession.setup` so the constructor stays thin wiring.
    const maps = buildInteractiveSessionUnitMaps(
      playerUnits,
      opponentUnits,
      gameUnits,
    );
    this.weaponsByUnit = maps.weaponsByUnit;
    this.movementByUnit = maps.movementByUnit;
    this.gunneryByUnit = maps.gunneryByUnit;
    this.pilotingByUnit = maps.pilotingByUnit;
    this.tonnageByUnit = maps.tonnageByUnit;
    if (recoveredSession) {
      assertBattleOpeningMatches(recoveredSession);
      this.session = recoveredSession;
      this.gameConfig = cloneRecoveredGameConfig(recoveredSession.config);
      this.linkage = recoveredLinkageFromSession(recoveredSession);
      this.startedAt = recoveredSession.createdAt;
      this.runtimeContext = this.createRuntimeContext();
      return;
    }

    const config = buildInteractiveSessionGameConfig(
      agreedSize(mapRadius, grid),
      turnLimit,
      linkage,
      optionalRules,
      victoryConditions,
      seed ?? random.snapshot() >>> 0,
      environmentalConditions,
      opening?.houseRules,
      opening?.hidden,
    );
    this.linkage = linkage;

    const gameUnitsWithCombatSeeds = gameUnitsWithAdaptedCombatSeeds(
      gameUnits,
      playerUnits,
      opponentUnits,
      config.environmentalConditions,
    );

    this.session = createGameSession(config, gameUnitsWithCombatSeeds, {
      id: opening?.id,
      sequencedTurns: opening?.sequencedTurns,
      minefields: opening?.minefields,
      preferOpenStarts: opening?.preferOpenStarts,
      ...battleMissionOpening(
        opening?.mission ?? recordedMission(victoryConditions),
        this.grid,
        gameUnits,
      ),
      encounterMeta: linkage.encounterMeta,
      quickMeta: linkage.quickMeta,
      hexTerrain: seedHexTerrainFromGrid(this.grid),
      tunnels: this.grid.tunnels,
    });
    this.gameConfig = this.session.config;
    this.session = startGame(this.session, GameSide.Player);
    this.runtimeContext = this.createRuntimeContext();
  }

  private createRuntimeContext(): IInteractiveSessionRuntimeContext {
    // Before the shooting the guns reach as on land, for a unit may move on.
    const armedNow = () => {
      const { phase, units } = this.session.currentState;
      return weaponsAboard(
        this.weaponsByUnit,
        units,
        phase === GamePhase.WeaponAttack ? this.grid : undefined,
      );
    };
    const adoptSession = (session: IGameSession): void => {
      const previousSession = this.session;
      this.session = this.localRandom
        ? this.localRandom.adopt(
            previousSession,
            session,
            !this.deferCommandEffects,
          )
        : session;
      if (!this.suppressOutcomePublication && !this.deferCommandEffects)
        persistNewInteractiveSessionEvents(
          this.runtimeContext,
          previousSession,
        );
    };
    return {
      gameConfig: this.gameConfig,
      // An aircraft takes weapons aboard as it takes off.
      get weaponsByUnit() {
        return armedNow();
      },
      movementByUnit: this.movementByUnit,
      gunneryByUnit: this.gunneryByUnit,
      pilotingByUnit: this.pilotingByUnit,
      tonnageByUnit: this.tonnageByUnit,
      grid: this.grid,
      botPlayer: this.botPlayer,
      d6Roller: this.d6Roller,
      startedAt: this.startedAt,
      linkage: this.linkage,
      getSession: () => this.session,
      // Whatever a command or phase just did may have holed a location in thin
      // air; those rolls join the same commit. So do the rolls for ghost
      // targets, once the last unit has named its own, and what becomes of the
      // passengers of a vehicle that was hit or lost.
      setSession: (session) => {
        const from = this.session.events.length;
        const d6Roller = this.d6Roller ?? (() => this.random.nextInt(6) + 1);
        adoptSession(
          withGhostTargetRolls(
            withPassengerLosses(
              withHullBreaches(session, from, d6Roller),
              from,
              {
                grid: this.grid,
                movementByUnit: this.movementByUnit,
                d6Roller,
              },
            ),
            d6Roller,
          ),
        );
      },
      adoptSession: (session) => adoptSession(session),
      outcomeJournal: this.outcomeJournal,
      getOutcomePublicationStorage: () => this.outcomePublicationStorage,
      getSuppressOutcomePublication: () => this.suppressOutcomePublication,
      getDeferCommandEffects: () => this.deferCommandEffects,
      markMatchLogDiverged: () => {
        this.matchLogDiverged = true;
      },
      hasMatchLogDiverged: () => this.matchLogDiverged,
      noteFailedSave: (why) => {
        if (this.failedSave !== 'taken') this.failedSave = why;
      },
      getFailedSave: () => this.failedSave,
      noteEndingSave: (saved) => {
        this.endingSave = saved.then(() => {
          this.endingSave = undefined;
        });
      },
      getEndingSave: () => this.endingSave,
    };
  }

  /** The visible session includes work that its caller can still refuse. */
  isCommandStaged(): boolean {
    return this.deferCommandEffects;
  }

  /** Stage a synchronous command until its complete event batch is accepted.
   * A refused host command must not advance the live session, terrain, browser
   * journal or outcome publication. Callers validate before draining cursors.
   */
  withValidatedCommand(
    command: () => void,
    validate: (events: readonly IGameEvent[]) => Promise<void>,
    outcomeOwner?: 'host',
  ): Promise<void>;
  withValidatedCommand(
    command: () => void,
    validate: (events: readonly IGameEvent[]) => void,
  ): void;
  withValidatedCommand(
    command: () => void,
    validate: (events: readonly IGameEvent[]) => void | Promise<void>,
    outcomeOwner?: 'host',
  ): void | Promise<void> {
    if (this.deferCommandEffects) throw new Error('Command already staged');
    const previousSession = this.session;
    const previousHexes = new Map(this.grid.hexes);
    const previousRandom = this.random.snapshot();
    const previousLocalRandom = this.localRandom?.checkpoint();
    this.deferCommandEffects = true;
    const refuse = (error: unknown): never => {
      this.session = previousSession;
      this.grid.hexes.clear();
      for (const [key, hex] of previousHexes) this.grid.hexes.set(key, hex);
      this.random.restore(previousRandom);
      if (previousLocalRandom) this.localRandom?.rollback(previousLocalRandom);
      this.deferCommandEffects = false;
      throw error;
    };
    const accept = (): void => {
      this.deferCommandEffects = false;
      if (this.localRandom)
        this.session = this.localRandom.adopt(
          previousSession,
          this.session,
          true,
        );
      if (!this.suppressOutcomePublication)
        persistNewInteractiveSessionEvents(
          this.runtimeContext,
          previousSession,
        );
      // A host with its own outcome receipt publishes from the saved batch.
      if (
        outcomeOwner !== 'host' &&
        this.session.currentState.status === GameStatus.Completed
      )
        tryFinalizeAndPublishInteractiveSession(this.runtimeContext);
    };
    let validation: void | Promise<void>;
    try {
      command();
      validation = validate(
        this.session.events.slice(previousSession.events.length),
      );
    } catch (error) {
      return refuse(error);
    }
    if (validation) return validation.then(accept, refuse);
    accept();
  }

  static async fromMatchLog(
    matchId: string,
    storage: MatchLogHydrationStorage = requireHostMatchLog(),
  ): Promise<IGameSession> {
    return hydrateSessionFromMatchLog(matchId, storage);
  }

  /**
   * Adopt a
   * pre-built `IGameSession` (rebuilt by replaying a persisted event
   * log) into a live `InteractiveSession`.
   *
   * Server-startup match recovery uses this to re-instantiate a
   * `ServerMatchHost` for every `active` match after a process restart.
   * The session's `config` + `units` drive the per-unit lookup maps so
   * the recovered host can continue to drive the engine — terminal
   * outcomes (`concede` / `abortMatch`), replay streaming, and host
   * migration all operate on the adopted state directly.
   *
   * Adopt the verified opening directly. Recreating a temporary match
   * under today's production writer loses development-only launch facts.
   */
  private static adoptRecoveredSession(
    session: IGameSession,
    random: SeededRandom,
    d6Roller?: D6Roller,
    playerUnits: readonly IAdaptedUnit[] = [],
    opponentUnits: readonly IAdaptedUnit[] = [],
    localRandom?: LocalRandomRecorder,
  ): InteractiveSession {
    // Dice are always named by the caller: a local browser resume passes its
    // verified recorded stream, hosts their capture, guests their mirror.
    // A recorded-rules projection without an owner must never roll.
    // Older unseeded projections retain the original resolver behavior.
    return new InteractiveSession(
      session.config.mapRadius,
      session.config.turnLimit,
      random,
      createRecoveredGridFromSession(session),
      playerUnits,
      opponentUnits,
      session.units,
      {},
      d6Roller ?? (session.config.houseRules ? missingDiceRoller : undefined),
      session.config.optionalRules,
      session.config.victoryConditions,
      session.config.seed ?? undefined,
      session.config.environmentalConditions,
      session,
      undefined,
      localRandom,
    );
  }

  static fromSession(
    session: IGameSession,
    d6Roller: D6Roller,
  ): InteractiveSession {
    // Required, and checked at run time too: a missing roller used to
    // fall through to `Math.random` in the PSR drain of a phase.
    if (typeof d6Roller !== 'function') {
      throw new TypeError(
        'InteractiveSession.fromSession needs a dice roller: pass a seeded one, or the mirror roller for a guest',
      );
    }
    const instance = InteractiveSession.adoptRecoveredSession(
      session,
      new SeededRandom(0xc0ffee),
      d6Roller,
    );
    instance.outcomeJournal.adopt(session);
    return instance;
  }

  /**
   * Adopt a session rebuilt from an event log, injecting RNG and dice
   * rather than re-seeding from `config.seed`. The combat decision
   * seam uses this so a command can be decided on a scratch projection.
   * The constructor adopts the recorded opening and folded state directly.
   */
  static fromHydratedSession(
    session: IGameSession,
    options: {
      readonly random: SeededRandom;
      readonly d6Roller?: D6Roller;
      readonly playerUnits?: readonly IAdaptedUnit[];
      readonly opponentUnits?: readonly IAdaptedUnit[];
      /**
       * Scratch sessions (decide/shadow comparison) must not announce
       * outcomes: the bus is module-global, so a scratch reaching
       * game-over would duplicate the live publish - or, on a divergent
       * scratch, announce an outcome for an unfinished match. Only the
       * bus publish is skipped; the endGame state work still runs so
       * decided events and digests stay in parity with the live path.
       */
      readonly suppressOutcomePublication?: boolean;
    },
  ): InteractiveSession {
    const instance = InteractiveSession.adoptRecoveredSession(
      session,
      options.random,
      options.d6Roller,
      options.playerUnits,
      options.opponentUnits,
    );
    instance.outcomeJournal.adopt(session);
    instance.suppressOutcomePublication =
      options.suppressOutcomePublication === true;
    return instance;
  }

  /**
   * Per `fix-recovered-session-adapted-units` (closes playtest gap #2):
   * async recovery factory that RE-DERIVES the per-unit adapted state
   * from each game unit's `unitRef` against the canonical unit catalog,
   * matching the bootstrap path's `weaponsByUnit` / `movementByUnit` /
   * gunnery / piloting / tonnage maps.
   *
   * The plain `fromSession` adoption skipped this step, so a session
   * recovered after a server restart had EMPTY adapted-units maps —
   * which broke move/attack play (the engine's `getAvailableActions`
   * returned empty lists, and any action throw'd because the per-unit
   * weapon / movement capability lookup hit `undefined`).
   *
   * Browser play uses this reader. Hosted play uses the server's
   * `recoverServerInteractiveSession` with its disk catalog and host
   * dice. The synchronous `fromSession` supports projections that
   * need no adapted-unit maps, such as replay streaming.
   *
   * Canonical units whose `unitRef` is not in the catalog are skipped
   * with a console.warn. Custom units never skip: a present invalid
   * snapshot refuses without live lookup, and a missing snapshot may
   * resolve only through `readCustom`.
   */
  static async fromSessionAsync(
    session: IGameSession,
    readCustom?: ReadCustomCombatDefinition,
    publicationStorage?: IOutcomePublicationStorage,
    assignedCatalogUnits?: readonly IAssignedCatalogUnit[],
  ): Promise<InteractiveSession> {
    // Refuse a changed identity or settings before resolving any design.
    // The constructor checks again after the asynchronous reads.
    assertBattleOpeningMatches(session);
    const adapted = await deriveAdaptedUnitsFromSession(
      session,
      readCustom,
      assignedCatalogUnits,
    );
    return InteractiveSession.fromLocalSessionWithUnits(
      session,
      adapted,
      publicationStorage,
    );
  }

  /**
   * The browser's adoption of a recovered session once its units are
   * resolved: `fromSessionAsync` after its catalog step. A copy verifier
   * passes its own verified offline units and gets the same streams,
   * continued local recording and outcome journal. A recorded-rules log
   * without verifiable local random evidence is refused.
   */
  static async fromLocalSessionWithUnits(
    session: IGameSession,
    adapted: readonly IAdaptedUnit[],
    publicationStorage?: IOutcomePublicationStorage,
  ): Promise<InteractiveSession> {
    const playerAdapted = adapted.filter((u) => u.side === GameSide.Player);
    const opponentAdapted = adapted.filter((u) => u.side !== GameSide.Player);

    // Older local saves keep the original recovery policy. A recorded
    // seed alone starts their streams at zero. Only the local recorder
    // supplies the draw positions needed for exact continuation.
    const recoverySeed = session.config.seed;
    const hasRecoverySeed =
      typeof recoverySeed === 'number' && Number.isFinite(recoverySeed);
    // A recorded-rules battle in the browser is a local GameEngine battle:
    // both streams resume at its stamped position, and keep stamping.
    const local = session.config.houseRules
      ? LocalRandomRecorder.resume(session)
      : undefined;
    const recoveredRandom =
      local?.random ??
      (hasRecoverySeed
        ? new SeededRandom(recoverySeed)
        : new SeededRandom(0xc0ffee));
    // No persisted seed: an explicitly named legacy unseeded roller that
    // rolls as `main` did for these saves (OPEN D-8, resume design (b)).
    // Never a fixed seed: that would give every old save the same dice.
    const recoveredD6Roller =
      local?.recorder.d6Roller ??
      (hasRecoverySeed
        ? new SeededD6Roller(recoverySeed).asD6Roller()
        : createLegacyUnseededRecoveryD6Roller());

    const instance = InteractiveSession.adoptRecoveredSession(
      session,
      recoveredRandom,
      recoveredD6Roller,
      playerAdapted,
      opponentAdapted,
      local?.recorder,
    );
    instance.outcomePublicationStorage =
      publicationStorage ?? getInteractiveSessionHost()?.matchLog;
    instance.outcomeJournal.adopt(
      session,
      await loadSessionOutcomePublication(
        session,
        instance.outcomePublicationStorage,
      ),
    );
    return instance;
  }

  getState = (): IGameState => {
    return this.runtimeContext.getSession().currentState;
  };

  /** A phase pass and an AI order must use the same effective roster. */
  getActiveUnitId = (): string | null => getActivePhaseUnitId(this.session);

  getSession = (): IGameSession => {
    return this.runtimeContext.getSession();
  };

  appendEvent = (event: IGameEvent): void => {
    appendAndPersistInteractiveSessionEvent(this.runtimeContext, event);
  };

  private assertActiveForAction = (): void => {
    if (this.session.currentState.status !== GameStatus.Active) {
      throw new Error('Game is not active');
    }
  };

  /**
   * Surface the cached
   * `IMovementCapability` (walk/run/jump MP) for a unit so the
   * Movement-phase UI can derive reachable hexes without
   * re-adapting the unit catalog. Returns `null` when the id is
   * unknown (callers treat missing capability as "no movement").
   */
  getMovementCapability = (unitId: string): IMovementCapability | null => {
    return getInteractiveSessionMovementCapability(this.runtimeContext, unitId);
  };

  /**
   * Surface the cached engine weapons for a unit so the gameplay store can
   * derive the record sheet's weapons table (and valid-target derivation)
   * from the same catalog data the resolvers use — previously only the demo
   * fixtures populated that display map, so every real session rendered an
   * empty weapons table (board task #14, same family as the 0/0 armor bug).
   */
  getUnitWeapons = (unitId: string): readonly IWeapon[] => {
    return getInteractiveSessionUnitWeapons(this.runtimeContext, unitId);
  };

  /** The same weapons as built, wherever the unit is now. */
  getBuiltWeapons = (unitId: string): readonly IWeapon[] =>
    this.weaponsByUnit.get(unitId) ?? [];

  /**
   * The existing accessor returns [] for both an unarmed unit and an
   * unknown id. Display projections must preserve that distinction.
   */
  hasUnitWeaponRoster = (unitId: string): boolean =>
    this.weaponsByUnit.has(unitId);

  /**
   * Read-only view of the engine tonnage map (`projectAdaptedUnits`) that the
   * physical command resolves the attacker with. `undefined` for unknown ids.
   */
  getUnitTonnage = (unitId: string): number | undefined =>
    this.tonnageByUnit.get(unitId);

  /**
   * Expose the cached `IHexGrid`
   * the engine builds at session start. The UI's
   * `deriveReachableHexes` + A* path-preview helpers both need the
   * same grid the pathfinder uses so movement costs stay in lockstep
   * with simulation outcomes.
   */
  getGrid = (): IHexGrid => {
    return this.runtimeContext.grid;
  };

  getAvailableActions = (unitId: string): IAvailableActions => {
    return getInteractiveSessionAvailableActions(this.runtimeContext, unitId);
  };

  /**
   * Single integration point between the engine and the indirect-fire helper.
   *
   * Enumerates `ISpotterCandidate[]` from the current `gameState`, calls the
   * existing `resolveIndirectFire` helper, and returns an `IIndirectFireResolution`
   * for the to-hit pipeline to consume before the attack roll resolves.
   *
   * @param attackerId - The unit declaring the attack.
   * @param weaponId   - The weapon slot being fired (used for eligibility check).
   * @param targetHex  - Hex coordinate of the target.
   * @returns `IIndirectFireResolution` with `permitted`, `isIndirect`, `spotterId`,
   *          `basis`, `toHitPenalty`, and optionally `reason`.
   */
  computeIndirectFireContext = (
    attackerId: string,
    weaponId: string,
    targetHex: IHexCoordinate,
  ): IIndirectFireResolution => {
    return computeInteractiveSessionIndirectFireContext(
      this.runtimeContext,
      attackerId,
      weaponId,
      targetHex,
    );
  };

  applyMovement = (...args: ApplyMovementArgs): void => {
    assertActiveUnit(this.session, args[0]);
    this.assertActiveForAction();
    timed('rules', () =>
      applyInteractiveSessionMovementCommand(this.runtimeContext, ...args),
    );
  };

  /** Fly an aircraft; it moves in no other way while it is in the air. */
  fly = (unitId: string, orders: IAircraftOrders): void => {
    assertActiveUnit(this.session, unitId);
    this.assertActiveForAction();
    this.runtimeContext.setSession(
      applyInteractiveSessionFlight(
        this.session,
        unitId,
        orders,
        this.getGrid(),
        this.d6Roller ?? (() => this.random.nextInt(6) + 1),
      ),
    );
    tryFinalizeAndPublishInteractiveSession(this.runtimeContext);
  };

  attemptStandUp = (unitId: string, mode?: StandUpMode): void => {
    assertActiveUnit(this.session, unitId);
    attemptInteractiveSessionStandUp(this.runtimeContext, unitId, mode);
  };

  /** The Go Prone button: the move order that only drops where the unit is. */
  goProne = (unitId: string): void => {
    assertActiveUnit(this.session, unitId);
    const { phase, units } = this.session.currentState;
    const unit = units[unitId];
    if (!unit || phase !== GamePhase.Movement || !canUnitGoProne(unit)) return;
    const { position, facing } = unit;
    const gait = inPlaceOrderType(unit, 'goProne');
    this.applyMovement(unitId, position, facing, gait, [position], undefined, {
      goProneAttempt: true,
    });
  };

  activateMovementEnhancement = (
    unitId: string,
    enhancement: MovementEnhancementActivationKind,
  ): void => {
    assertActiveUnit(this.session, unitId);
    activateInteractiveSessionMovementEnhancement(
      this.runtimeContext,
      unitId,
      enhancement,
    );
  };

  pivotTurret = (
    unitId: string,
    facing: Facing,
    turret?: VehicleTurret,
  ): void => {
    assertActiveUnit(this.session, unitId);
    this.assertActiveForAction();
    pivotInteractiveSessionTurret(this.runtimeContext, unitId, facing, turret);
  };

  /** The crew gives up this turn's fire to clear its jammed turrets. */
  clearTurretJam = (unitId: string): void => {
    assertActiveUnit(this.session, unitId);
    this.assertActiveForAction();
    if (!mayOrderTurretJamCleared(this.session, unitId)) return;
    this.runtimeContext.setSession(lockAttack(this.session, unitId, true));
    tryFinalizeAndPublishInteractiveSession(this.runtimeContext);
  };

  /** The crew gives up this turn's fire to clear one jammed gun. */
  clearWeaponJam = (unitId: string, weaponId: string): void => {
    assertActiveUnit(this.session, unitId);
    this.assertActiveForAction();
    if (!mayOrderWeaponJamCleared(this.session, unitId, weaponId)) return;
    this.runtimeContext.setSession(
      lockAttack(this.session, unitId, false, weaponId),
    );
    tryFinalizeAndPublishInteractiveSession(this.runtimeContext);
  };

  /** An ECM mode, a shutdown or startup, or a dodge (`unitOrders`). */
  giveUnitOrder = (
    unitId: string,
    order: UnitOrder | MovementStateOrder,
    choice?: IUnitOrderChoice,
  ): void => {
    assertActiveUnit(this.session, unitId);
    this.assertActiveForAction();
    if (isMovementStateOrder(order)) {
      this.changeMovementState(unitId, order);
      return;
    }
    this.runtimeContext.setSession(
      giveUnitOrder(
        this.session,
        unitId,
        order,
        {
          d6Roller: this.d6Roller ?? (() => this.random.nextInt(6) + 1),
          grid: this.grid,
        },
        choice,
      ),
    );
  };

  /** Another mode or altitude; throws the reason when the unit may not. */
  private changeMovementState(unitId: string, order: MovementStateOrder): void {
    const { units, phase } = this.session.currentState;
    const unit = units[unitId];
    const ctx = {
      ...movementStateFacts(
        unit,
        unit && this.grid.hexes.get(coordToKey(unit.position)),
      ),
      activeUnitId: unitId,
      canAct: phase === GamePhase.Movement,
      optionalRules: this.session.config.optionalRules,
      movementCapability: this.getMovementCapability(unitId),
    };
    const refusal = movementStateRefusal(ctx, order);
    if (refusal) throw new GameplayActionRefused(refusal);
    this.applyRuntimeMovementState(unitId, movementStateChange(ctx, order));
  }

  /** Who the unit links with, before its side first moves (`c3Network/order`). */
  chooseC3Network = (unitId: string, peerId: string | null): void => {
    this.assertActiveForAction();
    this.runtimeContext.setSession(
      chooseC3Network(this.session, unitId, peerId),
    );
  };

  /** Where a unit still on its way is to arrive (`arrivalHex`). */
  chooseArrivalHex = (unitId: string, hex: IHexCoordinate | null): void => {
    this.assertActiveForAction();
    this.runtimeContext.setSession(
      chooseArrivalHex(this.session, this.grid, unitId, hex),
    );
  };

  /** Spends the unit's movement on going into the tunnel under it (`tunnels`). */
  enterTunnel = (unitId: string, exit: IHexCoordinate): void => {
    this.assertActiveForAction();
    this.runtimeContext.setSession(
      enterTunnel(this.session, this.grid, unitId, exit),
    );
  };

  /** Takes effect next turn; the unit's activation goes on. */
  switchStealthArmor = (unitId: string, on: boolean): void => {
    assertActiveUnit(this.session, unitId);
    this.assertActiveForAction();
    this.runtimeContext.setSession(orderStealthArmor(this.session, unitId, on));
  };

  /** Charge or let go a PPC capacitor, or switch the Blue Shield. */
  switchEquipment = (unitId: string, on: boolean, weaponId?: string): void => {
    assertActiveUnit(this.session, unitId, { namesGhostTarget: true });
    this.assertActiveForAction();
    this.runtimeContext.setSession(
      orderEquipmentSwitch(this.session, unitId, on, weaponId),
    );
  };

  torsoTwist = (unitId: string, secondaryFacing: Facing): void => {
    assertActiveUnit(this.session, unitId);
    twistInteractiveSessionTorso(this.runtimeContext, unitId, secondaryFacing);
  };

  applyRuntimeMovementState = (
    unitId: string,
    patch: Omit<IRuntimeMovementStateChangedPayload, 'unitId'>,
  ): void => {
    assertActiveUnit(this.session, unitId);
    this.assertActiveForAction();
    const checked = checkedMovementStatePatch(
      this.session,
      this.grid,
      this.getMovementCapability(unitId),
      unitId,
      patch,
    );
    if (!checked) return;
    applyInteractiveSessionRuntimeMovementStateCommand(
      this.runtimeContext,
      unitId,
      checked,
    );
  };

  /** Climb or descend one level, if the unit may (`altitudeOrder.ts`). */
  changeAltitude = (unitId: string, direction: AltitudeDirection): void => {
    assertActiveUnit(this.session, unitId);
    this.assertActiveForAction();
    const patch = altitudeOrderPatch(
      this.session,
      this.grid,
      this.getMovementCapability(unitId),
      unitId,
      direction,
    );
    if (!patch) return;
    applyInteractiveSessionRuntimeMovementStateCommand(
      this.runtimeContext,
      unitId,
      patch,
    );
  };

  applyAttack = (
    attackerId: string,
    targetId: string,
    weaponIds: readonly string[],
    weaponModesByWeaponId?: Readonly<Record<string, WeaponFireMode>>,
    selectedAMSWeaponIds?: Readonly<Record<string, string>>,
  ): void => {
    assertActiveUnit(this.session, attackerId);
    this.assertActiveForAction();
    applyInteractiveSessionAttackCommand(
      this.runtimeContext,
      attackerId,
      targetId,
      weaponIds,
      weaponModesByWeaponId,
      selectedAMSWeaponIds,
    );
  };

  /**
   * Commit a composed volley (change `attack-phase-intent-composer`, D2):
   * one declaration group per target, primary first, locked once so the
   * whole volley is atomic. Empty `groups` = explicit Hold Fire (lock-only).
   */
  applyVolley = (attackerId: string, groups: readonly IVolleyGroup[]): void => {
    assertActiveUnit(this.session, attackerId);
    this.assertActiveForAction();
    timed('rules', () =>
      applyInteractiveSessionVolleyCommand(
        this.runtimeContext,
        attackerId,
        groups,
      ),
    );
  };

  /** Declare the unit's fire at a hex (hexAttack.ts); refusals throw. */
  applyHexAttack = (order: IHexAttackOrder): void => {
    this.assertActiveForAction();
    applyInteractiveSessionHexAttackCommand(this.runtimeContext, order);
  };

  /** Fly a strafing run with the aircraft's energy weapons; refusals throw. */
  strafe = (order: IStrafeOrder): void => {
    this.assertActiveForAction();
    applyInteractiveSessionStrafe(this.runtimeContext, order);
  };

  /** Drop bombs on hexes the aircraft flew over; refusals throw. */
  bomb = (order: IBombOrder): void => {
    this.assertActiveForAction();
    applyInteractiveSessionBombing(this.runtimeContext, order);
  };

  applyPhysicalAttack = (
    attackerId: string,
    targetId: string,
    attackType: PhysicalAttackType,
    limb?: PhysicalOrderLimb,
    options?: IInteractiveSessionPhysicalAttackOptions,
  ): void => {
    this.assertActiveForAction();
    applyInteractiveSessionPhysicalAttackCommand(
      this.runtimeContext,
      attackerId,
      targetId,
      attackType,
      limb,
      options,
    );
  };

  completePhysicalAttack = (unitId: string): void => {
    this.assertActiveForAction();
    completeInteractiveSessionPhysicalAttackCommand(
      this.runtimeContext,
      unitId,
    );
  };

  requestSpot = (unitId: string, targetId: string): void => {
    requestInteractiveSessionSpot(this.runtimeContext, unitId, targetId);
  };

  /**
   * The player-facing
   * withdrawal action. Declares withdrawal for an owned unit toward the
   * chosen map `edge`. Emits a `WithdrawalDeclared` event
   * (`declaredBy: 'player'`) — the unit is then routed through the same
   * edge-ward movement + `UnitRetreated` exit the bot uses, and exits
   * when it reaches an edge hex.
   *
   * The declaration is sticky: a unit that is already withdrawing,
   * destroyed, or already retreated is a no-op (the player cannot
   * cancel a declared withdrawal).
   */
  declareWithdrawal = (
    unitId: string,
    edge: 'north' | 'south' | 'east' | 'west',
  ): void => {
    this.assertActiveForAction();
    declareInteractiveSessionWithdrawal(this.runtimeContext, unitId, edge);
  };

  /**
   * The game master tells the other side about a unit on the map: `toSide`
   * where there are several, or all of them without it.
   */
  revealUnit = (unitId: string, detail: FogDetail, toSide?: GameSide): void => {
    this.assertActiveForAction();
    const { id, events, currentState, config } = this.getSession();
    const unit = currentState.units[unitId];
    if (config.fogOfWar !== true || !unit || unit.hasRetreated)
      throw new GameplayActionRefused('There is nothing to reveal');
    const sides = battleSides(currentState.units);
    if (toSide && (toSide === unit.side || !sides.includes(toSide)))
      throw new GameplayActionRefused('That side cannot be told of this unit');
    this.appendEvent(
      createUnitRevealedEvent(
        id,
        events.length,
        currentState.turn,
        currentState.phase,
        {
          unitId,
          detail,
          ...(toSide && isFreeForAll(sides) ? { toSide } : {}),
        },
      ),
    );
  };

  ejectUnit = (unitId: string): void => {
    ejectInteractiveSessionUnit(this.runtimeContext, unitId);
  };

  /**
   * Battle-armor-combat "Vibroclaw Attack": declare and resolve a BA vibro-claw
   * melee attack. Legality (squad attacker with claws, adjacency, supported
   * target type) is checked in the dispatch; success appends the
   * `VibroClawAttackResolved` record event plus per-cluster `DamageApplied`
   * events; rejections return the typed reason for the UI.
   */
  declareVibroClawAttack = (
    squadId: string,
    targetUnitId: string,
  ): VibroClawDispatchResult => {
    this.assertActiveForAction();
    const result = dispatchVibroClawAttack({
      session: this.runtimeContext.getSession(),
      squadId,
      targetUnitId,
      d6Roller: this.d6Roller ?? (() => this.random.nextInt(6) + 1),
    });
    if (result.ok) {
      this.runtimeContext.setSession(result.session);
    }
    return result;
  };

  passActivation = (unitId: string): void => {
    timed('rules', () => {
      this.assertActiveForAction();
      if (this.session.currentState.phase !== GamePhase.Movement) {
        this.runtimeContext.setSession(
          passPhaseActivation(this.session, unitId),
        );
        return;
      }
      assertActiveUnit(this.session, unitId);
      this.runtimeContext.setSession(
        layMinesAfterMove(
          lockMovementOrFlyOn(
            this.session,
            unitId,
            this.getGrid(),
            this.d6Roller ?? (() => this.random.nextInt(6) + 1),
          ),
          unitId,
          this.getGrid(),
        ),
      );
      tryFinalizeAndPublishInteractiveSession(this.runtimeContext);
    });
  };

  /**
   * Records a GM's exact new values, each as a battle event. Refuses, and
   * records nothing, when one of them does not fit the battle as it is now. A
   * rescue that takes a side's last unit ends the battle.
   */
  applyGmCorrection = (
    ...corrections: readonly IGmCorrectionAppliedPayload[]
  ): void => {
    for (const correction of corrections) {
      const refusal = this.getGmCorrectionRefusal(correction);
      if (refusal) throw new Error(refusal);
    }
    for (const correction of corrections) {
      this.appendEvent(
        createGmCorrectionAppliedEvent(this.session, correction),
      );
      if (correction.family === 'rescue')
        tryFinalizeAndPublishInteractiveSession(this.runtimeContext);
    }
  };

  /** Why applyGmCorrection would refuse these values, or undefined. */
  getGmCorrectionRefusal = (
    correction: IGmCorrectionAppliedPayload,
  ): string | undefined =>
    getGmCorrectionRefusal(this.session, this.grid, correction);

  advancePhase = (firstMover?: GameSide): void => {
    timed('rules', () =>
      advanceInteractiveSession(this.runtimeContext, firstMover),
    );
  };

  runAITurn = (side: GameSide, unitId?: string): void => {
    timed('computer', () =>
      runInteractiveSessionAI(this.runtimeContext, side, unitId),
    );
  };

  /**
   * End the match by surrender from `side`. Throws `Error('Game is not active')`
   * outside `GameStatus.Active`. A sole opponent (in a free-for-all, a sole
   * one still standing) wins by `concede`; otherwise `side` withdraws.
   *
   * Every entry point that may transition the session into `Completed` (concede
   * here, advancePhase / runAITurn / applyAttack indirectly via the auto-end
   * check) routes through `tryFinalizeAndPublish` so the `CombatOutcomeReady`
   * bus event fires exactly once per session.
   */
  concede = (side: GameSide): void => {
    concedeInteractiveSession(this.runtimeContext, side);
  };

  /** Claims, agrees, refuses or rules a custom objective's result. */
  declareResult = (
    by: GameSide | undefined,
    winner: VictoryWinner | null,
  ): void => {
    declareInteractiveResult(this.runtimeContext, by, winner);
  };

  /**
   * Reconnect timeout: an expired grace window is neither side's
   * victory, but it must still append a terminal `GameEnded` event so
   * persisted logs and reconnect replay converge on a completed match.
   */
  abortMatch = (): void => {
    abortInteractiveSession(this.runtimeContext);
  };

  /**
   * Test-observability accessor for the once-per-session publish guard.
   * The capstone E2E test asserts double-publish suppression by reading
   * the journal-derived acknowledgement.
   */
  hasPublishedOutcome = (): boolean => {
    return hasInteractiveSessionPublishedOutcome(this.runtimeContext);
  };

  resumeOutcomePublication = (): void => {
    tryFinalizeAndPublishInteractiveSession(this.runtimeContext);
  };

  hasMatchLogDiverged = (): boolean => {
    return this.matchLogDiverged;
  };

  isTaken = async (): Promise<boolean> => {
    await this.endingSave;
    return this.failedSave === 'taken';
  };

  isMatchLogHealthy = (): boolean => {
    return !this.matchLogDiverged;
  };

  isGameOver = (): boolean => {
    return isInteractiveSessionGameOver(this.runtimeContext);
  };

  getResult = (): IGameOutcome | null => {
    return getInteractiveSessionResult(this.runtimeContext);
  };

  /**
   * Derive the campaign-facing
   * `ICombatOutcome` for the just-finished match. Only valid once the
   * session has reached `GameStatus.Completed`; throws
   * `CombatNotCompleteError` otherwise so callers cannot accidentally
   * persist outcomes mid-match.
   *
   * `options.contractId` / `options.scenarioId` override the session's
   * own linkage, so the persisted outcome is self-describing.
   */
  getOutcome = (options: IDeriveCombatOutcomeOptions = {}): ICombatOutcome => {
    return getInteractiveSessionOutcome(this.runtimeContext, options);
  };
}

export async function recoverInteractiveSession(
  matchId: string,
  storage: MatchLogHydrationStorage = requireHostMatchLog(),
  readCustom?: ReadCustomCombatDefinition,
): Promise<InteractiveSession> {
  const session = await hydrateRecoverableSessionFromMatchLog(matchId, storage);
  const metadata = session.config.campaignId
    ? await storage.getMatchMetadata?.(matchId)
    : undefined;
  const acknowledge = storage.acknowledgeOutcomePublication;
  const publicationStorage: IOutcomePublicationStorage = {
    // A battle fought in one go is counted by its campaign, with its launch
    // record (`campaignKeptBattles.ts`). To look at it publishes nothing.
    getOutcomePublication: (publicationMatchId, terminalEventId) =>
      (metadata?.campaignLaunch
        ? undefined
        : storage.getOutcomePublication?.(
            publicationMatchId,
            terminalEventId,
          )) ?? Promise.resolve(undefined),
    acknowledgeOutcomePublication: acknowledge
      ? (publicationMatchId, terminalEventId) =>
          acknowledge.call(storage, publicationMatchId, terminalEventId)
      : undefined,
  };
  const recovered = await InteractiveSession.fromSessionAsync(
    session,
    readCustom,
    publicationStorage,
    metadata?.assignedCatalogUnits,
  );
  if (session.currentState.status === GameStatus.Completed)
    recovered.resumeOutcomePublication();
  return recovered;
}
