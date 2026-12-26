/**
 * Game Engine
 * Orchestrates battles with auto-resolve and interactive modes.
 */

import type { IBattleLaunchLinkage } from '@/types/gameplay/GameplaySessionPort';

import {
  calculateGameOutcome,
  isGameEnded,
  type IGameOutcome,
} from '@/lib/battle-session/GameOutcomeCalculator';
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededRandom } from '@/simulation/core';
import { MAX_TURNS } from '@/simulation/runner/SimulationRunnerConstants';
import {
  GameSide,
  type IGameEndedPayload,
  type IGameSession,
  type IGameConfig,
  type IGameUnit,
  type IGameState,
} from '@/types/gameplay/GameSessionInterfaces';
import { type IHexGrid } from '@/types/gameplay/HexGridInterfaces';
import { weaponsAboard } from '@/utils/gameplay/aerospace/podWeapons';
import { resolveAirExposure } from '@/utils/gameplay/airExposure';
import { resolveSwarmsAfterMovement } from '@/utils/gameplay/battlearmor/swarmAfterMove';
import { ALL_GAME_SIDES, lastSideStanding } from '@/utils/gameplay/battleSides';
import { collapseBuildings } from '@/utils/gameplay/buildingCollapse';
import { convoyDeployRow } from '@/utils/gameplay/convoy/convoy';
import { type D6Roller, diceRollerFromD6 } from '@/utils/gameplay/diceTypes';
import {
  checkAndQueueDamagePSRs,
  createGameSession,
  startGame,
  advancePhase,
  rollInitiative,
  resolveHeatPhase,
  resolvePendingPSRs,
  endGame,
} from '@/utils/gameplay/gameSession';
import { rollSessionControlRolls } from '@/utils/gameplay/gameSessionControlRolls';
import { createLocationIndexRollerFromD6 } from '@/utils/gameplay/gameSessionHeat.helpers';
import { rollSessionStuckRecovery } from '@/utils/gameplay/gameSessionStuckRecovery';
import { getGridTerrainHeatEffect } from '@/utils/gameplay/heat';
import { resolveIncomingArtillery } from '@/utils/gameplay/hexAttackResolution';
import { endTurnFires } from '@/utils/gameplay/hexFire';
import {
  resolveSuffocation,
  withHullBreaches,
} from '@/utils/gameplay/hullBreach';
import { resolveBattleSeed } from '@/utils/gameplay/identitySeed';
import { layMinefields } from '@/utils/gameplay/minefields/minefieldSetting';
import { searchForMines } from '@/utils/gameplay/minefields/probeSearch';
import {
  forcedWithdrawalApplies,
  runMoraleAndWithdrawalPass,
} from '@/utils/gameplay/morale';
import { recordedMission } from '@/utils/gameplay/objectives/missionCondition';
import { settlePhaseEnd } from '@/utils/gameplay/phaseEnd';
import { rollSessionPilotWakeUps } from '@/utils/gameplay/pilotWakeUp';
import {
  applyChangedSessionTerrain,
  copySessionGrid,
  seedHexTerrainFromGrid,
} from '@/utils/gameplay/sessionTerrain';
import { resolveTurnLimitWinner } from '@/utils/gameplay/turnLimitOutcome';
import { burnUnitsInFire } from '@/utils/gameplay/unitsInFire';

import type { IGameEngineConfig, IAdaptedUnit } from './types';

import { createMinimalGrid } from './GameEngine.helpers';
import {
  runMovementPhase,
  runAttackPhase,
  runPhysicalAttackPhase,
} from './GameEngine.phases';
import { InteractiveSession } from './InteractiveSession';
import { LocalRandomRecorder } from './InteractiveSession.localRandom';
import { physicalContextByUnit } from './InteractiveSession.resolvers';
import {
  buildInteractiveSessionGameConfig,
  buildInteractiveSessionUnitMaps,
  gameUnitsWithAdaptedCombatSeeds,
} from './InteractiveSession.setup';
import { resolveWeaponPhaseAttacks } from './resolveWeaponPhaseAttacks';
import { finishSpectatorBattle } from './spectatorTurn';

export { InteractiveSession };

type GameEndedReason = IGameEndedPayload['reason'];

function gameOutcomeWinnerToGameEndedWinner(
  winner: IGameOutcome['winner'],
): GameSide | 'draw' {
  return ALL_GAME_SIDES.find((side) => `${side}` === winner) ?? 'draw';
}

function gameOutcomeReasonToGameEndedReason(
  reason: IGameOutcome['reason'],
): GameEndedReason {
  switch (reason) {
    case 'concede':
      return 'concede';
    case 'turn_limit':
      return 'turn_limit';
    case 'objective':
      return 'objective';
    case 'elimination':
    case 'mutual_destruction':
      return 'destruction';
    case 'aborted':
      // Legacy adapter behavior: an abort also becomes destruction.
      // Correcting its semantics is a follow-up; preserve seeded outcomes.
      return 'destruction';
    default: {
      const exhaustive: never = reason;
      throw new Error(`Unhandled game outcome reason: ${exhaustive}`);
    }
  }
}

// Game Engine

export class GameEngine {
  private readonly mapRadius: number;
  private readonly turnLimit: number;
  private readonly victoryConditions: readonly string[];
  private readonly seed: number;
  private readonly random: SeededRandom;
  private readonly grid: IHexGrid;
  private readonly optionalRules: readonly string[];
  private readonly opening: Pick<
    IGameEngineConfig,
    'hidden' | 'houseRules' | 'minefields' | 'mission' | 'sequencedTurns'
  >;
  private readonly environmentalConditions?: IGameConfig['environmentalConditions'];

  constructor(config: IGameEngineConfig = {}) {
    this.mapRadius = config.mapRadius ?? config.grid?.config.radius ?? 7;
    this.turnLimit = config.turnLimit ?? 30;
    this.victoryConditions = [...(config.victoryConditions ?? ['elimination'])];
    this.seed = resolveBattleSeed(config.seed);
    this.random = new SeededRandom(this.seed);
    this.grid = config.grid ?? createMinimalGrid(this.mapRadius);
    this.opening = {
      sequencedTurns: config.sequencedTurns,
      houseRules: config.houseRules,
      mission: config.mission,
      hidden: config.hidden,
      minefields:
        config.minefields ??
        layMinefields(
          this.grid,
          this.seed,
          config.minefieldSetting,
          config.hidden?.deployRow ??
            convoyDeployRow(
              recordedMission(this.victoryConditions),
              this.mapRadius,
            ),
        ),
    };
    this.optionalRules = [...(config.optionalRules ?? [])];
    if (config.environmentalConditions !== undefined) {
      this.environmentalConditions = { ...config.environmentalConditions };
    }
  }

  /**
   * Run a fully automated battle (both sides AI-controlled).
   * Returns the completed game session.
   */
  runToCompletion(
    playerUnits: readonly IAdaptedUnit[],
    opponentUnits: readonly IAdaptedUnit[],
    gameUnits: readonly IGameUnit[],
    linkage: IBattleLaunchLinkage = {},
    /** The session's id, for a caller whose battles must repeat; else random. */
    id?: string,
  ): IGameSession {
    const autoResolveTurnLimit =
      this.turnLimit > 0 ? this.turnLimit : MAX_TURNS;
    // A recorded auto-resolve follows the same activations and dice as live
    // play. Its caller owns the completed log and any campaign publication.
    // The standalone simulator retains its historical loop and random stream.
    if (this.opening.sequencedTurns) {
      return finishSpectatorBattle(
        this.createInteractiveSession(
          playerUnits,
          opponentUnits,
          gameUnits,
          linkage,
          {
            id,
            turnLimit: autoResolveTurnLimit,
          },
        ),
      );
    }
    const grid = copySessionGrid(this.grid);
    const {
      weaponsByUnit: builtWeapons,
      movementByUnit,
      gunneryByUnit,
      pilotingByUnit,
      tonnageByUnit,
    } = buildInteractiveSessionUnitMaps(playerUnits, opponentUnits, gameUnits);
    const gameConfig = buildInteractiveSessionGameConfig(
      this.mapRadius,
      autoResolveTurnLimit,
      linkage,
      this.optionalRules,
      this.victoryConditions,
      this.seed,
      this.environmentalConditions,
      this.opening.houseRules,
    );

    // Same combat-seed splice as the interactive constructor — without it,
    // auto-resolved battles ran every BattleMech at 0 armor / 0 structure
    // (one penetrating hit destroyed the location).
    let session = createGameSession(
      gameConfig,
      gameUnitsWithAdaptedCombatSeeds(
        gameUnits,
        playerUnits,
        opponentUnits,
        gameConfig.environmentalConditions,
      ),
      {
        id,
        encounterMeta: linkage.encounterMeta,
        quickMeta: linkage.quickMeta,
        hexTerrain: seedHexTerrainFromGrid(grid),
        minefields: this.opening.minefields,
      },
    );
    session = startGame(session, GameSide.Player);
    const withdraws = forcedWithdrawalApplies(gameConfig);

    const botPlayer = new BotPlayer(this.random);

    // Thread the engine's
    // `SeededRandom` into every PRNG-consuming phase call so the
    // Monte Carlo wrapper can replay batches deterministically. Without
    // this, `resolveAllAttacks` / `resolveHeatPhase` / `rollInitiative`
    // fall back to `Math.random()` and the same seed produces different
    // aggregate outcomes across runs.
    const d6Roller: D6Roller = () => this.random.nextInt(6) + 1;
    const diceRoller = diceRollerFromD6(d6Roller);
    // Locations the last step holed, in air too thin to breathe.
    const breached = (next: IGameSession): IGameSession =>
      withHullBreaches(next, session.events.length, d6Roller);

    for (let turn = 0; turn < autoResolveTurnLimit; turn++) {
      let weaponsByUnit = weaponsAboard(
        builtWeapons,
        session.currentState.units,
      );
      session = rollInitiative(session, undefined, d6Roller);
      session = advancePhase(session);
      session = rollSessionStuckRecovery(session, grid, d6Roller);

      session = breached(
        runMovementPhase(
          session,
          grid,
          botPlayer,
          weaponsByUnit,
          movementByUnit,
          gunneryByUnit,
          d6Roller,
        ),
      );
      session = breached(
        resolveSwarmsAfterMovement(session, { d6Roller, grid }),
      );
      session = searchForMines(session, d6Roller);
      session = burnUnitsInFire(session, d6Roller, grid);
      // Artillery of earlier turns comes down before anyone fires.
      const shelled = resolveIncomingArtillery(session, () => diceRoller, grid);
      if (shelled !== session)
        session = breached(checkAndQueueDamagePSRs(shelled));
      session = settlePhaseEnd(session, diceRoller, movementByUnit, grid);
      if (withdraws) session = runMoraleAndWithdrawalPass(session);
      session = advancePhase(session);
      // From here on the guns fire from where the units now are.
      weaponsByUnit = weaponsAboard(
        builtWeapons,
        session.currentState.units,
        grid,
      );

      session = runAttackPhase(
        session,
        botPlayer,
        weaponsByUnit,
        gunneryByUnit,
        grid,
        this.optionalRules,
        { pilotingByUnit, tonnageByUnit },
        movementByUnit,
      );
      const declared = session;
      session = breached(
        resolveWeaponPhaseAttacks(session, {
          diceRoller,
          d6Roller,
          weaponRosters: weaponsByUnit,
          physicalContexts: () =>
            physicalContextByUnit(
              declared,
              tonnageByUnit,
              pilotingByUnit,
              grid,
              weaponsByUnit,
            ),
          grid,
        }),
      );
      session = checkAndQueueDamagePSRs(session);
      session = settlePhaseEnd(session, diceRoller, movementByUnit, grid);
      session = advancePhase(session);
      // PhysicalAttack phase
      // body — declare melee attacks via the bot, then resolve them.
      session = breached(
        runPhysicalAttackPhase({
          session,
          botPlayer,
          weaponsByUnit,
          gunneryByUnit,
          pilotingByUnit,
          tonnageByUnit,
          d6Roller,
          grid,
          movementByUnit,
        }),
      );
      session = checkAndQueueDamagePSRs(session);
      session = settlePhaseEnd(session, diceRoller, movementByUnit, grid);
      session = advancePhase(session);
      // The heat phase combines water depth with posture and working sinks.
      session = resolveHeatPhase(session, diceRoller, {
        getEnvironmentHeatEffect: (_unitId, position) =>
          getGridTerrainHeatEffect(grid, position),
        board: grid,
        // The MaxTech
        // heat-scale critical-location roll defaults to `Math.random`
        // when this option is omitted — derive it from this mode's
        // existing `d6Roller` closure (itself backed by `this.random`)
        // so a failed heat-scale crit check in auto-resolve stays
        // seeded like every other roll in this loop.
        maxTechCriticalLocationRoller:
          createLocationIndexRollerFromD6(d6Roller),
      });
      session = breached(session);
      session = advancePhase(session);
      // End phase: drain the PSR queue with the seeded dice, as the
      // interactive session does, before the game-over check and before the
      // next turn boundary would clear any PSR left unresolved.
      session = breached(resolvePendingPSRs(session, diceRoller, grid));
      session = rollSessionControlRolls(session, d6Roller, grid);
      session = rollSessionPilotWakeUps(session, d6Roller);
      session = resolveSuffocation(session, d6Roller);
      session = resolveAirExposure(session, d6Roller);
      session = settlePhaseEnd(session, diceRoller, movementByUnit, grid);
      if (withdraws) session = runMoraleAndWithdrawalPass(session);
      // A building that burned down falls on whoever is in it.
      const burned = collapseBuildings(
        endTurnFires(session, d6Roller, grid),
        session.events.length,
        d6Roller,
        grid,
      );
      applyChangedSessionTerrain(grid, session, burned);
      session = breached(burned);

      if (isGameEnded(session.currentState, gameConfig)) {
        return this.endSessionFromOutcome(session, gameConfig);
      }

      session = advancePhase(session);
    }

    return this.endSessionFromOutcome(session, gameConfig);
  }

  /**
   * Create an interactive turn-by-turn session.
   *
   * Optional
   * `linkage` argument propagates campaign linkage (contract / scenario
   * / encounter ids) onto the resulting session. The campaign
   * orchestrator passes these so `InteractiveSession.tryFinalizeAndPublish`
   * can stamp them onto the published `ICombatOutcome`.
   *
   * Injects a dedicated
   * `SeededD6Roller(this.seed)` stream (independent of `this.random`,
   * which also feeds `BotPlayer` decisions — a shared stream would
   * reshuffle dice outcomes whenever bot logic changes its draw count)
   * and stamps the resolved `seed` onto the session config so recovery
   * can re-seed deterministically (D4). Direct `InteractiveSession`
   * constructions that omit these args (MP, most tests) are unaffected.
   * The local recorder stamps what each batch drew from both streams, so a
   * browser reload resumes them where the log stops.
   */
  createInteractiveSession(
    playerUnits: readonly IAdaptedUnit[],
    opponentUnits: readonly IAdaptedUnit[],
    gameUnits: readonly IGameUnit[],
    linkage?: IBattleLaunchLinkage,
    /** A recording or demo. Skip interactive recovery writes and outcome publication. */
    transient?: { readonly id?: string; readonly turnLimit?: number },
  ): InteractiveSession {
    const localRandom = new LocalRandomRecorder(
      this.random,
      new SeededRandom(this.seed),
    );
    return new InteractiveSession(
      this.mapRadius,
      transient?.turnLimit ?? this.turnLimit,
      this.random,
      copySessionGrid(this.grid),
      playerUnits,
      opponentUnits,
      gameUnits,
      linkage,
      localRandom.d6Roller,
      this.optionalRules,
      this.victoryConditions,
      this.seed,
      this.environmentalConditions,
      undefined,
      transient
        ? {
            ...this.opening,
            id: transient.id,
            suppressOutcomePublication: true,
          }
        : this.opening,
      localRandom,
    );
  }

  private determineWinnerFromState(state: IGameState): GameSide | 'draw' {
    return lastSideStanding(state) ?? resolveTurnLimitWinner(state);
  }

  private endSessionFromOutcome(
    session: IGameSession,
    gameConfig: IGameConfig,
  ): IGameSession {
    const outcome = calculateGameOutcome({
      state: session.currentState,
      events: session.events,
      config: gameConfig,
      startedAt: session.createdAt,
      endedAt: new Date().toISOString(),
    });

    return endGame(
      session,
      gameOutcomeWinnerToGameEndedWinner(outcome.winner),
      gameOutcomeReasonToGameEndedReason(outcome.reason),
    );
  }
}
