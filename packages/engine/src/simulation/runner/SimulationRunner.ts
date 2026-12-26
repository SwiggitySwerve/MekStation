import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';

import {
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IMovementCapability,
  ReplaySource,
  type IGameSession,
} from '@/types/gameplay';
import { GameSide } from '@/types/gameplay';
import { weaponsAboard } from '@/utils/gameplay/aerospace/podWeapons';
import { torsoResetEvents } from '@/utils/gameplay/gameSessionTorsoTwist';
import { applyEvent } from '@/utils/gameplay/gameState';
import { vehiclesSweepingINarcPods } from '@/utils/gameplay/iNarcPodSweep';
import { runObjectiveControlPass } from '@/utils/gameplay/objectives';
import { afterMovementRadicalHeatSinks } from '@/utils/gameplay/radicalHeatSinks';
import { withoutSearchlightGlareIn } from '@/utils/gameplay/searchlights';

import type { IAIPlayer, AIPlayerFactory } from '../ai/IAIPlayer';
import type { IWeapon } from '../ai/types';
import type { ISimulationConfig } from '../core/types';
import type { IViolation } from '../invariants/types';
import type { IDetectorConfig, ISimulationRunResult } from './types';

import { BotPlayer } from '../ai/BotPlayer';
import { SideKeyedAIPlayer } from '../ai/SideKeyedAIPlayer';
import { DEFAULT_BEHAVIOR } from '../ai/types';
import { SeededRandom } from '../core/SeededRandom';
import { KeyMomentDetector } from '../detectors/KeyMomentDetector';
import { InvariantRunner } from '../invariants/InvariantRunner';
import { determineMatchTerminalState } from './matchTerminalState';
import {
  runAttackPhase,
  runControlRollPhase,
  runEarlyPhysicalAttackPhase,
  runHeatPhase,
  runMovementPhase,
  runPhysicalAttackPhase,
  runPSRPhase,
} from './phases';
import { runCollapses, runFires } from './phases/runnerFires';
import {
  checkRunnerCooling,
  checkRunnerSearchlights,
  rollRunnerConsciousness,
  searchRunnerMines,
} from './phases/runnerUnitFall';
import { runInitiativePhase } from './phases/turnOrder';
import {
  createD6Roller,
  createGameEvent,
  createRunnerTurnStartedEvent,
} from './phases/utils';
import { landRunnerArtillery } from './phases/weaponAttackArtillery';
import { queuePhaseDamagePSRs } from './phases/weaponAttackHitResolution.helpers';
import { runRetreatTriggers, runWithdrawalPhase } from './phases/withdrawal';
import {
  appendNativeRunnerDeploymentEvents,
  runnerConstruction,
  runnerHydrationFromSession,
  synchronizeNativeRunnerHeat,
} from './SimulationRunner.nativeUnits';
import { MAX_TURNS } from './SimulationRunnerConstants';
import {
  buildAnomalyBattleState,
  buildKeyMomentBattleState,
  convertAnomaliesToViolations,
  createAnomalyDetectors,
  type IAnomalyDetectors,
  runAllAnomalyDetectors,
} from './SimulationRunnerDetection';
import { createRunnerOpening } from './SimulationRunnerOpening';
import {
  createInitialState,
  determineWinner,
  isGameOver,
  isUnitOperable,
  resetTurnState,
  synthesizeGameUnits,
  type UnitHydrationMap,
} from './SimulationRunnerState';
import { createRunnerBoard } from './SimulationRunnerSupport';
import { appendRunnerGameEndedEvent } from './SimulationRunnerTerminalEvent';

/**
 * Default AI player factory — constructs a `BotPlayer` with the supplied
 * behavior. Used when no factory is injected so existing callsites are
 * unaffected and produce identical battle traces to the pre-Phase-3 code.
 */
const DEFAULT_AI_FACTORY: AIPlayerFactory = (random: SeededRandom, behavior) =>
  new BotPlayer(random, behavior);

export class SimulationRunner {
  static async fromSession(
    seed: number,
    session: IGameSession,
    aiPlayerFactory?: AIPlayerFactory,
  ): Promise<SimulationRunner> {
    return new SimulationRunner(
      seed,
      undefined,
      undefined,
      aiPlayerFactory,
      undefined,
      await runnerHydrationFromSession(session),
    );
  }
  private readonly seed: number;
  private readonly invariantRunner: InvariantRunner;
  private readonly detectorConfig: IDetectorConfig;
  private readonly aiPlayerFactory: AIPlayerFactory;
  private readonly hydration: UnitHydrationMap | undefined;
  private readonly weaponsByUnit: Map<string, readonly IWeapon[]>;
  private readonly criticalSlotManifestSeedsByUnit: ReadonlyMap<
    string,
    CriticalSlotManifest
  >;
  private readonly movementCapabilitiesByUnit: ReadonlyMap<
    string,
    IMovementCapability
  >;
  private readonly keyMomentDetector = new KeyMomentDetector();
  private readonly anomalyDetectors: IAnomalyDetectors =
    createAnomalyDetectors();

  /**
   * @param seed                 RNG seed for this runner instance.
   * @param invariantRunner      Optional invariant checker; defaults to a new instance.
   * @param detectorConfig       Optional anomaly-detector config.
   * @param aiPlayerFactory      Optional factory for the AI player. When omitted the
   *                             runner uses `BotPlayer` with `DEFAULT_BEHAVIOR` —
   *                             preserving existing battle traces. When
   *                             provided, the factory is called once per `run()` with
   *                             the per-run `SeededRandom` and the `DEFAULT_BEHAVIOR`
   *                             so callers can inject alternative implementations
   *                             (e.g. `StandStillAIPlayer` in tests, or a variant
   *                             preset in the swarm harness).
   * @param aiPlayerFactoryBySide Optional side-keyed factory map. When provided,
   *                             a `SideKeyedAIPlayer` is constructed internally that
   *                             routes side-A ("player-*") units to factory A and
   *                             side-B ("opponent-*") units to factory B. When both
   *                             `aiPlayerFactory` and `aiPlayerFactoryBySide` are
   *                             supplied, `aiPlayerFactoryBySide` takes precedence.
   * @param hydration             Optional per-unit hydration map keyed by runner unit
   *                             id (`player-1`, `opponent-2`, …). When present,
   *                             the runner
   *                             builds initial state from real catalog `IFullUnit`
   *                             data — per-location armor, internal structure, and
   *                             a per-mount `IWeapon[]` snapshot for the AI. When
   *                             absent, the legacy synthetic single-medium-laser
   *                             path is used so existing callsites stay green.
   */
  constructor(
    seed: number,
    invariantRunner?: InvariantRunner,
    detectorConfig?: IDetectorConfig,
    aiPlayerFactory?: AIPlayerFactory,
    aiPlayerFactoryBySide?: { A: AIPlayerFactory; B: AIPlayerFactory },
    hydration?: UnitHydrationMap,
  ) {
    this.seed = seed;
    this.invariantRunner = invariantRunner ?? new InvariantRunner();
    this.detectorConfig = detectorConfig ?? {};
    // Factory defaults to BotPlayer so every existing callsite
    // continues to produce identical behavior. When aiPlayerFactoryBySide is
    // provided it takes precedence: wrap side A + B factories via SideKeyedAIPlayer
    // so each unit receives the correct variant without changing runner internals.
    if (aiPlayerFactoryBySide) {
      const { A: factoryA, B: factoryB } = aiPlayerFactoryBySide;
      this.aiPlayerFactory = (random, behavior) =>
        new SideKeyedAIPlayer(
          factoryA(random, behavior),
          factoryB(random, behavior),
        );
    } else {
      this.aiPlayerFactory = aiPlayerFactory ?? DEFAULT_AI_FACTORY;
    }
    // Pre-derive the unitId → IWeapon[] side table once at construction time
    // so each phase invocation just does a Map.get rather than re-iterating
    // hydration data per turn.
    this.hydration = hydration;
    const weaponsMap = new Map<string, readonly IWeapon[]>();
    const manifestSeedMap = new Map<string, CriticalSlotManifest>();
    const movementCapabilityMap = new Map<string, IMovementCapability>();
    if (hydration) {
      // forEach avoids relying on Map iterator protocol — tsconfig target
      // is ES5 and downlevelIteration is off, so `for..of` over a Map
      // would force a transpile flag flip across the whole project.
      hydration.forEach((data, unitId) => {
        const { movement, state, weapons } = runnerConstruction(data);
        weaponsMap.set(unitId, weapons);
        movementCapabilityMap.set(unitId, movement);
        if (state.criticalSlotManifest !== undefined) {
          manifestSeedMap.set(unitId, state.criticalSlotManifest);
        }
      });
    }
    this.weaponsByUnit = weaponsMap;
    this.criticalSlotManifestSeedsByUnit = manifestSeedMap;
    this.movementCapabilitiesByUnit = movementCapabilityMap;
  }

  private createCriticalSlotManifestRunMap():
    | Map<string, CriticalSlotManifest>
    | undefined {
    if (this.criticalSlotManifestSeedsByUnit.size === 0) return undefined;

    const out = new Map<string, CriticalSlotManifest>();
    this.criticalSlotManifestSeedsByUnit.forEach((manifest, unitId) => {
      const clone: Record<string, CriticalSlotManifest[string]> = {};
      for (const [location, slots] of Object.entries(manifest)) {
        clone[location] = slots.map((slot) => ({ ...slot }));
      }
      out.set(unitId, clone);
    });
    return out;
  }

  run(config: ISimulationConfig): ISimulationRunResult {
    const startTime = Date.now();
    const violations: IViolation[] = [];
    const events: IGameEvent[] = [];
    const gameId = `sim-${config.seed}`;

    const units = synthesizeGameUnits(config, this.hydration);
    const initialState = createInitialState(config, this.hydration, units);
    const { grid, seededHexTerrain } = createRunnerBoard(config);
    const manifestsByUnit = this.createCriticalSlotManifestRunMap();

    // Per `emit-game-created-from-runner` (`simulation-system` delta —
    // "Runner Emits GameCreated as Seed Event"): emit `GameCreated` as
    // event 0 so consumers of the persisted NDJSON event log (notably
    // the replay-viewer reducer) can seed their unit roster from
    // `payload.units`. Before this change, the runner produced event
    // logs that started with `movement_declared`, leaving downstream
    // consumers without the unit list; the replay viewer's hex map
    // could not render any tokens.
    const { opening, state } = createRunnerOpening({
      config,
      units,
      initialState,
      seededHexTerrain,
      producerSeed: this.seed,
    });
    events.push(
      createGameEvent(
        gameId,
        events.length, // 0 for the seed event; subsequent emissions
        // continue from `events.length` so sequence numbering stays
        // monotonic and dense.
        GameEventType.GameCreated,
        0, // turn 0 — pre-turn-loop setup
        GamePhase.Initiative,
        opening,
      ),
    );

    appendNativeRunnerDeploymentEvents(state, events, gameId);

    // Construct the AI player through the injected factory so
    // tests and the swarm harness can swap implementations without changing
    // BotPlayer's runtime behavior. DEFAULT_BEHAVIOR is passed so the
    // factory can thread the correct preset into BotPlayer (or any other
    // IAIPlayer implementation).
    const random = new SeededRandom(this.seed);
    const settings = opening.config;
    const fallContext = {
      events,
      gameId,
      grid,
      environmentalConditions: settings.environmentalConditions,
      optionalRules: settings.optionalRules,
      manifestsByUnit,
    };
    const botPlayer: IAIPlayer = this.aiPlayerFactory(random, DEFAULT_BEHAVIOR);
    const meleeContext = {
      ...fallContext,
      botPlayer,
      invariantRunner: this.invariantRunner,
      violations,
      random,
      movementCapabilitiesByUnit: this.movementCapabilitiesByUnit,
    };

    let currentState = state;
    const coolingDice = createD6Roller(random);
    let lightsRolled = events.length;
    const checkLights = () => {
      // A phase ends here: hits roll against lights, and others' light ends.
      currentState = withoutSearchlightGlareIn(
        checkRunnerSearchlights(
          currentState,
          fallContext,
          coolingDice,
          lightsRolled,
        ),
      );
      lightsRolled = events.length;
    };
    const rollConsciousness = () => {
      currentState = rollRunnerConsciousness(
        currentState,
        fallContext,
        coolingDice,
      );
    };
    const checkCooling = () => {
      checkLights();
      rollConsciousness();
      currentState = checkRunnerCooling(currentState, fallContext, coolingDice);
    };
    let turn = 1;
    const turnLimit =
      settings.turnLimit > 0
        ? Math.min(settings.turnLimit, MAX_TURNS)
        : MAX_TURNS;
    let haltedByCriticalAnomaly = false;

    while (turn <= turnLimit) {
      currentState = { ...currentState, turn };
      let weaponsByUnit = weaponsAboard(this.weaponsByUnit, currentState.units);
      const swept = vehiclesSweepingINarcPods(currentState, events, turn - 1);
      currentState = resetTurnState(currentState, swept);
      events.push(
        createRunnerTurnStartedEvent(gameId, events.length, turn, swept),
      );
      for (const event of torsoResetEvents(
        currentState,
        gameId,
        events.length,
      )) {
        events.push(event);
        currentState = applyEvent(currentState, event);
      }

      currentState = runInitiativePhase(
        currentState,
        fallContext,
        createD6Roller(random),
      );

      currentState = runMovementPhase({
        state: runRetreatTriggers(
          currentState,
          GamePhase.Movement,
          fallContext,
          settings,
          botPlayer,
          {
            grid,
            movementByUnit: this.movementCapabilitiesByUnit,
            d6Roller: createD6Roller(random),
          },
        ),
        botPlayer,
        grid,
        environmentalConditions: settings.environmentalConditions,
        optionalRules: settings.optionalRules,
        invariantRunner: this.invariantRunner,
        violations,
        events,
        gameId,
        weaponsByUnit,
        movementCapabilitiesByUnit: this.movementCapabilitiesByUnit,
        random,
        manifestsByUnit,
      });
      currentState = {
        ...currentState,
        units: Object.fromEntries(
          Object.entries(currentState.units).map(([id, unit]) => [
            id,
            afterMovementRadicalHeatSinks(unit),
          ]),
        ),
      };

      currentState = searchRunnerMines(currentState, fallContext, coolingDice);
      currentState = runFires(
        currentState,
        fallContext,
        'movementEnd',
        coolingDice,
      );
      const shelled = landRunnerArtillery(currentState, fallContext, random);
      currentState = runPSRPhase({
        state: queuePhaseDamagePSRs(shelled),
        ...fallContext,
        random,
      });

      currentState = runWithdrawalPhase(currentState, fallContext, settings);
      checkCooling();
      // From here on the guns fire from where the units now are.
      weaponsByUnit = weaponsAboard(
        this.weaponsByUnit,
        currentState.units,
        grid,
      );

      // Buildings a phase's damage brought down fall when it is over.
      let phaseStart = events.length;
      currentState = runEarlyPhysicalAttackPhase({
        ...meleeContext,
        state: currentState,
        weaponsByUnit,
      });
      currentState = runCollapses(
        currentState,
        fallContext,
        phaseStart,
        coolingDice,
      );

      phaseStart = events.length;
      currentState = runAttackPhase({
        state: runRetreatTriggers(
          currentState,
          GamePhase.WeaponAttack,
          fallContext,
          settings,
          botPlayer,
        ),
        botPlayer,
        grid,
        environmentalConditions: settings.environmentalConditions,
        invariantRunner: this.invariantRunner,
        violations,
        events,
        gameId,
        random,
        weaponsByUnit,
        movementCapabilitiesByUnit: this.movementCapabilitiesByUnit,
        manifestsByUnit,
        optionalRules: settings.optionalRules,
      });
      currentState = runFires(
        currentState,
        fallContext,
        'weaponFire',
        coolingDice,
      );
      currentState = runCollapses(
        currentState,
        fallContext,
        phaseStart,
        coolingDice,
      );

      currentState = runPSRPhase({
        state: currentState,
        ...fallContext,
        random,
      });
      checkCooling();

      if (isGameOver(currentState, settings.turnLimit)) {
        break;
      }

      phaseStart = events.length;
      currentState = runPhysicalAttackPhase({
        ...meleeContext,
        state: runRetreatTriggers(
          currentState,
          GamePhase.PhysicalAttack,
          fallContext,
          settings,
          botPlayer,
        ),
      });
      currentState = runCollapses(
        currentState,
        fallContext,
        phaseStart,
        coolingDice,
      );

      currentState = runPSRPhase({
        state: currentState,
        ...fallContext,
        random,
      });
      checkCooling();

      if (isGameOver(currentState, settings.turnLimit)) {
        break;
      }

      currentState = runHeatPhase({
        state: currentState,
        grid,
        environmentalConditions: settings.environmentalConditions,
        events,
        gameId,
        random,
        weaponsByUnit,
        manifestsByUnit,
        optionalRules: settings.optionalRules,
      });

      // MegaMek 48fcb2f64 resolves the heat-shutdown PSR in the phase it is
      // queued; without this the next resetTurnState drops it unrolled.
      currentState = runPSRPhase({
        state: currentState,
        ...fallContext,
        random,
      });

      checkLights();

      currentState = { ...currentState, phase: GamePhase.End };
      currentState = synchronizeNativeRunnerHeat(currentState);
      currentState = runControlRollPhase({
        ...fallContext,
        state: currentState,
        random,
      });
      rollConsciousness();
      currentState = runWithdrawalPhase(currentState, fallContext, settings);
      phaseStart = events.length;
      currentState = runFires(
        currentState,
        fallContext,
        'turnEnd',
        coolingDice,
      );
      currentState = runCollapses(
        currentState,
        fallContext,
        phaseStart,
        coolingDice,
      );
      violations.push(...this.invariantRunner.runAll(currentState));

      // Run the
      // objective control-detection pass once per turn at the End
      // phase. It resolves control + hold progress from unit positions
      // and emits `ObjectiveCaptured` / `ObjectiveLost` /
      // `ObjectiveProgress` events. No-op for markerless runs.
      if (
        currentState.objectives !== undefined &&
        Object.keys(currentState.objectives).length > 0
      ) {
        const pass = runObjectiveControlPass(
          gameId,
          currentState,
          events.length,
          turn,
          GamePhase.End,
        );
        events.push(...pass.events);
        currentState = { ...currentState, objectives: pass.objectives };
      }

      events.push(
        createGameEvent(
          gameId,
          events.length,
          GameEventType.TurnEnded,
          turn,
          currentState.phase,
          { _type: 'turn_ended' as const },
        ),
      );

      // An objective win
      // detected by the End-phase control pass ends the match
      // immediately — even with units alive on both sides.
      if (isGameOver(currentState, settings.turnLimit)) {
        break;
      }

      if (this.detectorConfig.haltOnCritical) {
        const anomalyBattleState = buildAnomalyBattleState(currentState);
        const cycleAnomalies = this.anomalyDetectors.stateCycle.detect(
          events,
          anomalyBattleState,
          this.detectorConfig.stateCycleLength,
        );
        const hasCritical = cycleAnomalies.some(
          (anomaly) => anomaly.severity === 'critical',
        );
        if (hasCritical) {
          haltedByCriticalAnomaly = true;
          break;
        }
      }

      turn++;
    }

    const durationMs = Date.now() - startTime;
    const winner = determineWinner(
      currentState,
      settings.turnLimit,
      haltedByCriticalAnomaly,
    );

    // Engine-layer match terminal state. Survivor counts are
    // derived from the same `isUnitOperable` predicate used by
    // `determineWinner` to keep the two classifications consistent.
    // The existing winner includes objectives; the effective limit and halt
    // flag distinguish timeouts from unresolved stops. Nobody can
    // concede a simulated battle, so there is no forfeit to pass on.
    const allUnits = Object.values(currentState.units);
    const playerUnits = allUnits.filter(
      (unit) => unit.side === GameSide.Player,
    );
    const opforUnits = allUnits.filter(
      (unit) => unit.side === GameSide.Opponent,
    );
    const matchTerminalState = determineMatchTerminalState({
      playerSurvivors: playerUnits.filter(isUnitOperable).length,
      opforSurvivors: opforUnits.filter(isUnitOperable).length,
      playerRosterSize: playerUnits.length,
      opforRosterSize: opforUnits.length,
      turnsElapsed: currentState.turn,
      maxTurns: turnLimit,
      winner,
      haltedByCriticalAnomaly,
      hadWithdrawal: [playerUnits, opforUnits].some(
        (units) =>
          !units.some(isUnitOperable) &&
          units.some(({ hasRetreated }) => hasRetreated),
      ),
    });

    appendRunnerGameEndedEvent({
      events,
      gameId,
      state: currentState,
      turnLimit,
      winner,
      haltedByCriticalAnomaly,
    });

    const keyMomentBattleState = buildKeyMomentBattleState(
      state,
      this.weaponsByUnit,
    );
    const anomalyBattleState = buildAnomalyBattleState(currentState);

    const keyMoments = this.keyMomentDetector.detect(
      events,
      keyMomentBattleState,
    );
    const anomalies = runAllAnomalyDetectors(
      events,
      anomalyBattleState,
      this.anomalyDetectors,
      this.detectorConfig,
    );

    violations.push(...convertAnomaliesToViolations(anomalies));

    // "Event Envelope Replay Source Discriminator": every IGameEvent emitted by
    // the swarm runner SHALL carry `replaySource: Swarm` on the envelope.
    // Threading the discriminator through every one of the 30+
    // `createGameEvent` callsites in `SimulationRunner.run()` and
    // `phases/{movement,physicalAttack,postCombat}.ts` would be a large
    // mechanical churn; the post-stamp pattern below applies the discriminator
    // at the runner boundary right before the events leave `run()` so consumers
    // (NDJSON writers, manifest builders, scenario tests) see the field
    // populated everywhere it matters.
    //
    // Existing `replaySource` values are preserved — a future emitter
    // that explicitly sets a non-Swarm source (e.g. a hypothetical
    // future code path that calls into the runner from a non-swarm
    // context) keeps its value. Only events with an undefined field are
    // back-filled.
    const stampedEvents: readonly IGameEvent[] = events.map((event) =>
      event.replaySource !== undefined
        ? event
        : { ...event, replaySource: ReplaySource.Swarm },
    );

    // Stamp schemaVersion: 1 on the default (non-swarm) path so
    // downstream consumers can branch on the schema explicitly. BatchRunner.runBatch
    // overrides this to schemaVersion: 2 when a participants[] payload is supplied.
    return {
      schemaVersion: 1 as const,
      seed: this.seed,
      winner,
      turns: currentState.turn,
      durationMs,
      events: stampedEvents,
      violations,
      keyMoments,
      anomalies,
      haltedByCriticalAnomaly,
      matchTerminalState,
    };
  }
}
