/**
 * Interactive Session
 * Turn-by-turn game session with player and AI control.
 */

import type { IGameOutcome } from '@/services/game-resolution/GameOutcomeCalculator';
import type { IWeapon } from '@/simulation/ai/types';
import type { IAssignedCatalogUnit } from '@/types/campaign/AssignedDesign';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';
import type {
  IBattleLaunchLinkage,
  IGameplaySessionIntents,
  IGameplaySessionPort,
} from '@/types/gameplay/GameplaySessionPort';
import type { IRuntimeMovementStateChangedPayload } from '@/types/gameplay/GameSessionMovementEvents';
import type {
  IIndirectFireResolution,
  WeaponFireMode,
} from '@/types/gameplay/IndirectFireInterfaces';
import type { D6Roller } from '@/utils/gameplay/diceTypes';
import type {
  PhysicalAttackLimb,
  PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks';

import { type IDeriveCombatOutcomeOptions } from '@/lib/combat/outcome/combatOutcome';
import { matchLogStorage } from '@/lib/p2p/matchLogStorage';
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededD6Roller, SeededRandom } from '@/simulation/core';
import {
  GameEventType,
  GameSide,
  GameStatus,
  type IGameSession,
  type IGameConfig,
  type IGameCreatedPayload,
  type IGameUnit,
  type IGameEvent,
  type IGameState,
  type MovementEnhancementActivationKind,
  type StandUpMode,
} from '@/types/gameplay/GameSessionInterfaces';
import {
  Facing,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
} from '@/types/gameplay/HexGridInterfaces';
import {
  dispatchVibroClawAttack,
  type VibroClawDispatchResult,
} from '@/utils/gameplay/battlearmor/vibroClawDispatch';
import { createGameSession, startGame } from '@/utils/gameplay/gameSession';

import type { IVolleyGroup } from './InteractiveSession.actions';
import type { IInteractiveSessionRuntimeContext } from './InteractiveSession.runtime';
import type { IAdaptedUnit, IAvailableActions } from './types';

import { CombatOutcomeJournal } from './combatOutcomeJournal';
import { seedHexTerrainFromGrid } from './GameEngine.helpers';
import {
  computeInteractiveSessionIndirectFireContext,
  getInteractiveSessionAvailableActions,
  getInteractiveSessionGrid,
  getInteractiveSessionMovementCapability,
  getInteractiveSessionSession,
  getInteractiveSessionState,
  getInteractiveSessionUnitWeapons,
} from './InteractiveSession.accessors';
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
  goInteractiveSessionProne,
  requestInteractiveSessionSpot,
  pivotInteractiveSessionTurret,
  twistInteractiveSessionTorso,
  type ApplyMovementArgs,
  type IInteractiveSessionPhysicalAttackOptions,
} from './InteractiveSession.commands';
import {
  abortInteractiveSession,
  advanceInteractiveSession,
  concedeInteractiveSession,
  getInteractiveSessionOutcome,
  getInteractiveSessionResult,
  hasInteractiveSessionPublishedOutcome,
  isInteractiveSessionGameOver,
  runInteractiveSessionAI,
  tryFinalizeAndPublishInteractiveSession,
} from './InteractiveSession.lifecycle';
import {
  hydrateRecoverableSessionFromMatchLog,
  hydrateSessionFromMatchLog,
  loadSessionOutcomePublication,
  type OutcomePublicationStorage,
  type MatchLogHydrationStorage,
} from './InteractiveSession.persistence';
import {
  createRecoveredGridFromSession,
  deriveAdaptedUnitsFromSession,
  type ReadCustomCombatDefinition,
} from './InteractiveSession.recovery';
import {
  appendAndPersistInteractiveSessionEvent,
  persistNewInteractiveSessionEvents,
} from './InteractiveSession.sessionEvents';
import {
  buildInteractiveSessionGameConfig,
  buildInteractiveSessionUnitMaps,
  gameUnitsWithAdaptedCombatSeeds,
} from './InteractiveSession.setup';
import { createLegacyUnseededRecoveryD6Roller } from './legacyUnseededRecoveryD6Roller';

export {
  deriveAdaptedUnitsFromSession,
  type ReadCustomCombatDefinition,
} from './InteractiveSession.recovery';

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
  // Per `add-sp-combat-determinism` design D3: the resolved seed the
  // caller's `d6Roller` (and, for engine callers, `random`) was
  // derived from. Persisted onto `IGameConfig.seed` so recovery can
  // re-seed deterministically (D4). Omitted by every caller that
  // predates this change (MP, most direct test constructions) —
  // those sessions persist no seed, unchanged behavior.
  seed?: number,
  environmentalConditions?: IGameConfig['environmentalConditions'],
];

function copyRecoveredStringList(
  values: readonly string[] | undefined,
): readonly string[] {
  return Array.isArray(values)
    ? values.filter((entry): entry is string => typeof entry === 'string')
    : [];
}

function cloneRecoveredGameConfig(config: IGameConfig): IGameConfig {
  return {
    mapRadius: config.mapRadius,
    turnLimit: config.turnLimit,
    victoryConditions: copyRecoveredStringList(config.victoryConditions),
    optionalRules: copyRecoveredStringList(config.optionalRules),
    ...(config.neuralInterfaceMode !== undefined
      ? { neuralInterfaceMode: config.neuralInterfaceMode }
      : {}),
    ...(config.fogOfWar !== undefined ? { fogOfWar: config.fogOfWar } : {}),
    ...(config.environmentalConditions !== undefined
      ? { environmentalConditions: { ...config.environmentalConditions } }
      : {}),
    ...(config.encounterId !== undefined
      ? { encounterId: config.encounterId }
      : {}),
    ...(config.campaignId !== undefined
      ? { campaignId: config.campaignId }
      : {}),
    ...(config.contractId !== undefined
      ? { contractId: config.contractId }
      : {}),
    ...(config.scenarioId !== undefined
      ? { scenarioId: config.scenarioId }
      : {}),
    ...(config.forcedWithdrawal !== undefined
      ? { forcedWithdrawal: config.forcedWithdrawal }
      : {}),
    ...(config.seed !== undefined ? { seed: config.seed } : {}),
  };
}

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
  private session: IGameSession;
  private gameConfig: IGameConfig;
  private readonly weaponsByUnit: Map<string, readonly IWeapon[]>;
  private readonly movementByUnit: Map<string, IMovementCapability>;
  private readonly gunneryByUnit: Map<string, number>;
  // Per `wire-bot-ai-helpers-and-capstone`: piloting + tonnage are
  // required by `declarePhysicalAttack` / `resolveAllPhysicalAttacks`.
  // Sourced from `IGameUnit` (piloting) and the adapter (tonnage stays
  // as the Phase 1 default until catalog data flows through).
  private readonly pilotingByUnit: Map<string, number>;
  private readonly tonnageByUnit: Map<string, number>;
  private readonly random: SeededRandom;
  private readonly grid: IHexGrid;
  private readonly botPlayer: BotPlayer;
  private runtimeContext: IInteractiveSessionRuntimeContext;
  /**
   * Per `add-authoritative-roll-arbitration` (Wave 3a): on the server
   * path, callers (`ServerMatchHost`) inject a roller backed by
   * `crypto.randomBytes` (or by a debug `SeededRandom` when the
   * `?seed=N` query param is set) so the server is the SOLE source of
   * randomness for game events.
   *
   * Per `add-sp-combat-determinism` (design D2): the engine's
   * interactive-session factory now always injects a roller too, so
   * resolvers reading `context.d6Roller` get full stream uniformity
   * on that SP path. Per design D4, `fromSessionAsync` re-derives this
   * same roller (re-seeded from `session.config.seed`, position zero —
   * NOT a stream continuation) for recovered SP sessions that carry a
   * persisted seed. The `?? defaultD6Roller` (`Math.random`) fallback
   * in the resolvers remains reachable ONLY for roller-less
   * constructions — MP-recovered sessions (which never carry a seed)
   * and direct test constructions that omit this arg.
   */
  private readonly d6Roller?: D6Roller;
  private startedAt: string;
  private readonly outcomeJournal = new CombatOutcomeJournal();
  private outcomePublicationStorage: OutcomePublicationStorage =
    matchLogStorage;

  /** Scratch flag: finalize state on game-over but never touch the bus. */
  private suppressOutcomePublication = false;
  private deferCommandEffects = false;
  private matchLogDiverged = false;
  private linkage: IBattleLaunchLinkage;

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
    ] = args;
    this.random = random;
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

    this.gameConfig = buildInteractiveSessionGameConfig(
      mapRadius,
      turnLimit,
      linkage,
      optionalRules,
      victoryConditions,
      seed,
      environmentalConditions,
    );
    this.linkage = linkage;

    const gameUnitsWithCombatSeeds = gameUnitsWithAdaptedCombatSeeds(
      gameUnits,
      playerUnits,
      opponentUnits,
    );

    this.session = createGameSession(
      this.gameConfig,
      gameUnitsWithCombatSeeds,
      {
        encounterMeta: linkage.encounterMeta,
        quickMeta: linkage.quickMeta,
        hexTerrain: seedHexTerrainFromGrid(this.grid),
      },
    );
    this.session = startGame(this.session, GameSide.Player);
    this.runtimeContext = this.createRuntimeContext();
  }

  private createRuntimeContext(): IInteractiveSessionRuntimeContext {
    return {
      gameConfig: this.gameConfig,
      weaponsByUnit: this.weaponsByUnit,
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
      setSession: (session) => {
        const previousSession = this.session;
        this.session = session;
        if (!this.suppressOutcomePublication && !this.deferCommandEffects)
          persistNewInteractiveSessionEvents(
            this.runtimeContext,
            previousSession,
          );
      },
      outcomeJournal: this.outcomeJournal,
      getOutcomePublicationStorage: () => this.outcomePublicationStorage,
      getSuppressOutcomePublication: () => this.suppressOutcomePublication,
      getDeferCommandEffects: () => this.deferCommandEffects,
      markMatchLogDiverged: () => {
        this.matchLogDiverged = true;
      },
      hasMatchLogDiverged: () => this.matchLogDiverged,
    };
  }

  /** Stage a synchronous command until its complete event batch is accepted.
   * A refused host command must not advance the live session, terrain, browser
   * journal or outcome publication. Callers validate before draining cursors.
   */
  withValidatedCommand(
    command: () => void,
    validate: (events: readonly IGameEvent[]) => Promise<void>,
  ): Promise<void>;
  withValidatedCommand(
    command: () => void,
    validate: (events: readonly IGameEvent[]) => void,
  ): void;
  withValidatedCommand(
    command: () => void,
    validate: (events: readonly IGameEvent[]) => void | Promise<void>,
  ): void | Promise<void> {
    if (this.deferCommandEffects) throw new Error('Command already staged');
    const previousSession = this.session;
    const previousHexes = new Map(this.grid.hexes);
    const previousRandom = this.random.snapshot();
    this.deferCommandEffects = true;
    const refuse = (error: unknown): never => {
      this.session = previousSession;
      this.grid.hexes.clear();
      for (const [key, hex] of previousHexes) this.grid.hexes.set(key, hex);
      this.random.restore(previousRandom);
      this.deferCommandEffects = false;
      throw error;
    };
    const accept = (): void => {
      this.deferCommandEffects = false;
      if (!this.suppressOutcomePublication)
        persistNewInteractiveSessionEvents(
          this.runtimeContext,
          previousSession,
        );
      if (this.session.currentState.status === GameStatus.Completed)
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
    storage: MatchLogHydrationStorage = matchLogStorage,
  ): Promise<IGameSession> {
    return hydrateSessionFromMatchLog(matchId, storage);
  }

  /**
   * Per `harden-multiplayer-transport` (M2), design D3 — adopt a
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
   * The constructor would normally `createGameSession` + `startGame`
   * from scratch; here we skip that and splice the already-derived
   * session in over the freshly-created one so `currentState` reflects
   * the full replayed history rather than a fresh Setup-phase board.
   */
  private static adoptRecoveredSession(
    instance: InteractiveSession,
    session: IGameSession,
  ): void {
    instance.session = session;
    instance.gameConfig = cloneRecoveredGameConfig(session.config);
    instance.linkage = recoveredLinkageFromSession(session);
    instance.runtimeContext = instance.createRuntimeContext();
  }

  static fromSession(
    session: IGameSession,
    d6Roller: D6Roller,
  ): InteractiveSession {
    // Required, and checked at run time too: a missing roller used to
    // fall through to `Math.random` in the End-phase PSR drain.
    if (typeof d6Roller !== 'function') {
      throw new TypeError(
        'InteractiveSession.fromSession needs a dice roller: pass a seeded one, or the mirror roller for a guest',
      );
    }
    const instance = new InteractiveSession(
      session.config.mapRadius,
      session.config.turnLimit,
      new SeededRandom(0xc0ffee),
      createRecoveredGridFromSession(session),
      [],
      [],
      session.units,
      {},
      d6Roller,
      session.config.optionalRules,
      session.config.victoryConditions,
    );
    // Replace the fresh Setup-phase session with the replayed one so
    // `currentState`, `gameConfig`, `linkage`, and `runtimeContext` match history.
    InteractiveSession.adoptRecoveredSession(instance, session);
    instance.outcomeJournal.adopt(session);
    return instance;
  }

  /**
   * Adopt a session rebuilt from an event log, injecting RNG and dice
   * rather than re-seeding from `config.seed`. The combat decision
   * seam uses this so a command can be decided on a scratch projection.
   * The constructor's throwaway create+start log is replaced with
   * `session` so currentState matches history.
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
    const instance = new InteractiveSession(
      session.config.mapRadius,
      session.config.turnLimit,
      options.random,
      createRecoveredGridFromSession(session),
      options.playerUnits ?? [],
      options.opponentUnits ?? [],
      session.units,
      {},
      options.d6Roller,
      session.config.optionalRules,
      session.config.victoryConditions,
    );
    InteractiveSession.adoptRecoveredSession(instance, session);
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
   * Callers that need the recovered session to accept new intents
   * (move, attack) MUST use `fromSessionAsync`. The sync `fromSession`
   * remains for callers that only need the data-shape adoption
   * (terminal-outcome derivation, replay streaming) — those paths
   * don't need adapted-units maps.
   *
   * Canonical units whose `unitRef` is not in the catalog are skipped
   * with a console.warn. Custom units never skip: a present invalid
   * snapshot refuses without live lookup, and a missing snapshot may
   * resolve only through `readCustom` (server callers inject
   * `readServerCustomCombatDefinition`).
   */
  static async fromSessionAsync(
    session: IGameSession,
    readCustom?: ReadCustomCombatDefinition,
    publicationStorage?: OutcomePublicationStorage,
    assignedCatalogUnits?: readonly IAssignedCatalogUnit[],
  ): Promise<InteractiveSession> {
    const adapted = await deriveAdaptedUnitsFromSession(
      session,
      readCustom,
      assignedCatalogUnits,
    );
    const playerAdapted = adapted.filter((u) => u.side === GameSide.Player);
    const opponentAdapted = adapted.filter((u) => u.side === GameSide.Opponent);

    // Per `add-sp-combat-determinism` design D4: recovery re-seeds from
    // position zero, not mid-stream continuation. When the persisted
    // config carries a finite seed (SP sessions created after this
    // change), rebuild both the AI random stream and the dice stream
    // from that seed so recovered-and-replayed runs are reproducible
    // across identical recovery inputs (proof: 2.3's recover-twice
    // jest). Sessions with no persisted seed — every pre-change session
    // and every MP-recovered match (`buildHostSession` never stamps a
    // seed, R1) — keep the legacy AI stream; their dice are named below.
    const recoverySeed = session.config.seed;
    const hasRecoverySeed =
      typeof recoverySeed === 'number' && Number.isFinite(recoverySeed);
    const recoveredRandom = hasRecoverySeed
      ? new SeededRandom(recoverySeed)
      : new SeededRandom(0xc0ffee);
    // No persisted seed: an explicitly named legacy unseeded roller that
    // rolls as `main` did for these saves (OPEN D-8, resume design (b)).
    // Never a fixed seed: that would give every old save the same dice.
    const recoveredD6Roller = hasRecoverySeed
      ? new SeededD6Roller(recoverySeed).asD6Roller()
      : createLegacyUnseededRecoveryD6Roller();

    const instance = new InteractiveSession(
      session.config.mapRadius,
      session.config.turnLimit,
      recoveredRandom,
      createRecoveredGridFromSession(session),
      playerAdapted,
      opponentAdapted,
      session.units,
      {},
      recoveredD6Roller,
      session.config.optionalRules,
      session.config.victoryConditions,
    );
    // Replace the fresh Setup-phase session with the replayed one so
    // `currentState`, `gameConfig`, `linkage`, and `runtimeContext` match history.
    InteractiveSession.adoptRecoveredSession(instance, session);
    instance.outcomePublicationStorage = publicationStorage ?? matchLogStorage;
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
    return getInteractiveSessionState(this.runtimeContext);
  };

  getSession = (): IGameSession => {
    return getInteractiveSessionSession(this.runtimeContext);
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
   * Per `add-movement-phase-ui` § 2: surface the cached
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

  /**
   * Per `add-movement-phase-ui` § 2: expose the cached `IHexGrid`
   * the engine builds at session start. The UI's
   * `deriveReachableHexes` + A* path-preview helpers both need the
   * same grid the pathfinder uses so movement costs stay in lockstep
   * with simulation outcomes.
   */
  getGrid = (): IHexGrid => {
    return getInteractiveSessionGrid(this.runtimeContext);
  };

  getAvailableActions = (unitId: string): IAvailableActions => {
    return getInteractiveSessionAvailableActions(this.runtimeContext, unitId);
  };

  /**
   * Per `add-indirect-fire-and-spotter-network` §1 (Engine Integration Contract):
   * single integration point between the engine and the indirect-fire helper.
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
   *
   * @spec openspec/changes/add-indirect-fire-and-spotter-network/specs/indirect-fire-system/spec.md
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
    this.assertActiveForAction();
    applyInteractiveSessionMovementCommand(this.runtimeContext, ...args);
  };

  attemptStandUp = (unitId: string, mode?: StandUpMode): void => {
    attemptInteractiveSessionStandUp(this.runtimeContext, unitId, mode);
  };

  goProne = (unitId: string): void => {
    goInteractiveSessionProne(this.runtimeContext, unitId);
  };

  activateMovementEnhancement = (
    unitId: string,
    enhancement: MovementEnhancementActivationKind,
  ): void => {
    activateInteractiveSessionMovementEnhancement(
      this.runtimeContext,
      unitId,
      enhancement,
    );
  };

  pivotTurret = (unitId: string, secondaryFacing: Facing): void => {
    this.assertActiveForAction();
    pivotInteractiveSessionTurret(this.runtimeContext, unitId, secondaryFacing);
  };

  torsoTwist = (unitId: string, secondaryFacing: Facing): void => {
    twistInteractiveSessionTorso(this.runtimeContext, unitId, secondaryFacing);
  };

  applyRuntimeMovementState = (
    unitId: string,
    patch: Omit<IRuntimeMovementStateChangedPayload, 'unitId'>,
  ): void => {
    this.assertActiveForAction();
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
    this.assertActiveForAction();
    applyInteractiveSessionVolleyCommand(
      this.runtimeContext,
      attackerId,
      groups,
    );
  };

  applyPhysicalAttack = (
    attackerId: string,
    targetId: string,
    attackType: PhysicalAttackType,
    limb?: PhysicalAttackLimb,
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
   * Per `add-combat-morale-and-withdrawal` (D4): the player-facing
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

  ejectUnit = (unitId: string): void => {
    ejectInteractiveSessionUnit(this.runtimeContext, unitId);
  };

  /**
   * Per `wire-vibroclaw-attack-dispatch` (battle-armor-combat "Vibroclaw
   * Attack"): declare and resolve a BA vibro-claw melee attack. Legality
   * (squad attacker with claws, adjacency, supported target type) is
   * checked in the dispatch; success appends the `VibroClawAttackResolved`
   * record event plus per-cluster `DamageApplied` events; rejections
   * return the typed reason for the UI.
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

  advancePhase = (): void => {
    advanceInteractiveSession(this.runtimeContext);
  };

  runAITurn = (side: GameSide, unitId?: string): void => {
    runInteractiveSessionAI(this.runtimeContext, side, unitId);
  };

  /**
   * Per `add-victory-and-post-battle-summary` task 1.3 + B3 from the
   * Phase 1 review: end the match by surrender from `side`. Appends a
   * `GameEnded` event with `reason: 'concede'` and the OPPOSITE side
   * as winner.
   *
   * Per `add-victory-and-post-battle-summary` design D2 + spec scenario
   * "Concede rejected after completion": when the session is not in
   * `GameStatus.Active` (e.g., already `Completed` because the AI just
   * destroyed the player force, or the session is still in `Setup`),
   * the call SHALL throw `Error('Game is not active')` rather than
   * silently no-op. Surfacing the contract violation is what lets
   * tests + UI guards catch a wrongly-routed concede press.
   *
   * Wave 5 (`wire-encounter-to-campaign-round-trip`): every entry point
   * that may transition the session into `Completed` (concede here,
   * advancePhase / runAITurn / applyAttack indirectly via the auto-end
   * check) routes through `tryFinalizeAndPublish` so the
   * `CombatOutcomeReady` bus event fires exactly once per session.
   */
  concede = (side: GameSide): void => {
    concedeInteractiveSession(this.runtimeContext, side);
  };

  /**
   * Wave 4 reconnect timeout: an expired grace window is neither side's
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
   * Per `add-combat-outcome-model` task 3.1: derive the campaign-facing
   * `ICombatOutcome` for the just-finished match. Only valid once the
   * session has reached `GameStatus.Completed`; throws
   * `CombatNotCompleteError` otherwise so callers cannot accidentally
   * persist outcomes mid-match.
   *
   * `options.contractId` / `options.scenarioId` are the Wave 5 wiring
   * hooks: the engine never knows them, but the campaign orchestrator
   * passes them through here so the persisted outcome is self-describing.
   */
  getOutcome = (options: IDeriveCombatOutcomeOptions = {}): ICombatOutcome => {
    return getInteractiveSessionOutcome(this.runtimeContext, options);
  };
}

export async function recoverInteractiveSession(
  matchId: string,
  storage: MatchLogHydrationStorage = matchLogStorage,
  readCustom?: ReadCustomCombatDefinition,
): Promise<InteractiveSession> {
  const session = await hydrateRecoverableSessionFromMatchLog(matchId, storage);
  const acknowledge = storage.acknowledgeOutcomePublication;
  const publicationStorage: OutcomePublicationStorage = {
    getOutcomePublication: (publicationMatchId, terminalEventId) =>
      storage.getOutcomePublication?.(publicationMatchId, terminalEventId) ??
      Promise.resolve(undefined),
    acknowledgeOutcomePublication: acknowledge
      ? (publicationMatchId, terminalEventId) =>
          acknowledge.call(storage, publicationMatchId, terminalEventId)
      : undefined,
  };
  const metadata = session.config.campaignId
    ? await storage.getMatchMetadata?.(matchId)
    : undefined;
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
