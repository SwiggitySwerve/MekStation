/**
 * Game Engine
 * Orchestrates battles with auto-resolve and interactive modes.
 */

import type { IWeapon } from '@/simulation/ai/types';
import type { IBattleLaunchLinkage } from '@/types/gameplay/GameplaySessionPort';

import {
  calculateGameOutcome,
  isGameEnded,
  type IGameOutcome,
} from '@/services/game-resolution/GameOutcomeCalculator';
import { BotPlayer } from '@/simulation/ai/BotPlayer';
import { SeededD6Roller, SeededRandom } from '@/simulation/core';
import { MAX_TURNS } from '@/simulation/runner/SimulationRunnerConstants';
import {
  GameSide,
  type IGameEndedPayload,
  type IGameSession,
  type IGameConfig,
  type IGameUnit,
  type IGameState,
} from '@/types/gameplay/GameSessionInterfaces';
import {
  type IHexGrid,
  type IMovementCapability,
} from '@/types/gameplay/HexGridInterfaces';
import { type D6Roller, type DiceRoller } from '@/utils/gameplay/diceTypes';
import {
  createGameSession,
  startGame,
  advancePhase,
  rollInitiative,
  resolveAllAttacks,
  resolveHeatPhase,
  resolvePendingPSRs,
  endGame,
} from '@/utils/gameplay/gameSession';
import { createLocationIndexRollerFromD6 } from '@/utils/gameplay/gameSessionHeat.helpers';
import { rollSessionStuckRecovery } from '@/utils/gameplay/gameSessionStuckRecovery';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';
import { waterDepthAtPosition } from '@/utils/gameplay/waterDepth';

import type { IGameEngineConfig, IAdaptedUnit } from './types';

import { createMinimalGrid, toMovementCapability } from './GameEngine.helpers';
import {
  runMovementPhase,
  runAttackPhase,
  runPhysicalAttackPhase,
} from './GameEngine.phases';
import { InteractiveSession } from './InteractiveSession';
import { gameUnitsWithAdaptedCombatSeeds } from './InteractiveSession.setup';

export { InteractiveSession };

type GameEndedReason = IGameEndedPayload['reason'];

function gameOutcomeWinnerToGameEndedWinner(
  winner: IGameOutcome['winner'],
): GameSide | 'draw' {
  if (winner === 'draw') return 'draw';
  return winner === 'player' ? GameSide.Player : GameSide.Opponent;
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
    case 'timeout':
      // Legacy adapter behavior: these reasons also became destruction.
      // Correcting their semantics is a follow-up; preserve seeded outcomes.
      return 'destruction';
    default: {
      const exhaustive: never = reason;
      throw new Error(`Unhandled game outcome reason: ${exhaustive}`);
    }
  }
}

// =============================================================================
// Game Engine
// =============================================================================

export class GameEngine {
  private readonly mapRadius: number;
  private readonly turnLimit: number;
  private readonly victoryConditions: readonly string[];
  private readonly seed: number;
  private readonly random: SeededRandom;
  private readonly grid: IHexGrid;
  private readonly optionalRules: readonly string[];

  constructor(config: IGameEngineConfig = {}) {
    this.mapRadius = config.mapRadius ?? config.grid?.config.radius ?? 7;
    this.turnLimit = config.turnLimit ?? 30;
    this.victoryConditions = config.victoryConditions ?? ['elimination'];
    this.seed = config.seed ?? Date.now();
    this.random = new SeededRandom(this.seed);
    this.grid = config.grid ?? createMinimalGrid(this.mapRadius);
    this.optionalRules = config.optionalRules ?? [];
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
  ): IGameSession {
    const autoResolveTurnLimit =
      this.turnLimit > 0 ? this.turnLimit : MAX_TURNS;
    const weaponsByUnit = new Map<string, readonly IWeapon[]>();
    const movementByUnit = new Map<string, IMovementCapability>();
    const gunneryByUnit = new Map<string, number>();
    // Per `wire-bot-ai-helpers-and-capstone`: piloting needed by
    // `runPhysicalAttackPhase` for to-hit calculation.
    const pilotingByUnit = new Map<string, number>();

    for (const u of [...playerUnits, ...opponentUnits]) {
      weaponsByUnit.set(u.id, u.weapons);
      movementByUnit.set(u.id, toMovementCapability(u));
    }
    for (const gu of gameUnits) {
      gunneryByUnit.set(gu.id, gu.gunnery);
      pilotingByUnit.set(gu.id, gu.piloting);
    }

    const gameConfig: IGameConfig = {
      mapRadius: this.mapRadius,
      turnLimit: autoResolveTurnLimit,
      victoryConditions: [...this.victoryConditions],
      optionalRules: [...this.optionalRules],
      encounterId: linkage.encounterId ?? null,
      campaignId: linkage.campaignId ?? null,
      contractId: linkage.contractId ?? null,
      scenarioId: linkage.scenarioId ?? null,
      // Per `add-sp-combat-determinism` design D3: persist the engine's
      // resolved seed so a session recovered from this config can
      // re-seed its dice + AI random deterministically (D4).
      seed: this.seed,
    };

    // Same combat-seed splice as the interactive constructor — without it,
    // auto-resolved battles ran every BattleMech at 0 armor / 0 structure
    // (one penetrating hit destroyed the location).
    let session = createGameSession(
      gameConfig,
      gameUnitsWithAdaptedCombatSeeds(gameUnits, playerUnits, opponentUnits),
      { encounterMeta: linkage.encounterMeta, quickMeta: linkage.quickMeta },
    );
    session = startGame(session, GameSide.Player);

    const botPlayer = new BotPlayer(this.random);

    // Per `add-quick-resolve-monte-carlo`: thread the engine's
    // `SeededRandom` into every PRNG-consuming phase call so the
    // Monte Carlo wrapper can replay batches deterministically. Without
    // this, `resolveAllAttacks` / `resolveHeatPhase` / `rollInitiative`
    // fall back to `Math.random()` and the same seed produces different
    // aggregate outcomes across runs.
    const d6Roller: D6Roller = () => this.random.nextInt(6) + 1;
    const diceRoller: DiceRoller = () => {
      const die1 = d6Roller();
      const die2 = d6Roller();
      const total = die1 + die2;
      return {
        dice: [die1, die2] as const,
        total,
        isSnakeEyes: total === 2,
        isBoxcars: total === 12,
      };
    };

    for (let turn = 0; turn < autoResolveTurnLimit; turn++) {
      session = rollInitiative(session, undefined, d6Roller);
      session = advancePhase(session);
      session = rollSessionStuckRecovery(session, this.grid, d6Roller);

      session = runMovementPhase(
        session,
        this.grid,
        botPlayer,
        weaponsByUnit,
        movementByUnit,
        gunneryByUnit,
      );
      session = advancePhase(session);

      session = runAttackPhase(
        session,
        botPlayer,
        weaponsByUnit,
        gunneryByUnit,
        this.grid,
        this.optionalRules,
      );
      session = resolveAllAttacks(session, diceRoller);
      session = advancePhase(session);
      // Per `wire-bot-ai-helpers-and-capstone`: PhysicalAttack phase
      // body — declare melee attacks via the bot, then resolve them.
      session = runPhysicalAttackPhase({
        session,
        botPlayer,
        weaponsByUnit,
        gunneryByUnit,
        pilotingByUnit,
        d6Roller,
        grid: this.grid,
      });
      session = advancePhase(session);
      // Per `wire-heat-generation-and-effects` task 5: pass a
      // grid-aware water depth resolver so flooded hexes dissipate
      // +2 (depth 1) / +4 (depth ≥2). Current `createMinimalGrid`
      // only emits `'clear'` hexes, yielding 0 bonus today — zero
      // behavioural change until water-tagged grids arrive.
      const grid = this.grid;
      session = resolveHeatPhase(session, diceRoller, {
        getWaterDepth: (unitId, position) => {
          const unit = session.currentState.units[unitId];
          return waterDepthAtPosition(grid, unit?.position ?? position);
        },
        // Per `add-sp-combat-determinism` design D7: the MaxTech
        // heat-scale critical-location roll defaults to `Math.random`
        // when this option is omitted — derive it from this mode's
        // existing `d6Roller` closure (itself backed by `this.random`)
        // so a failed heat-scale crit check in auto-resolve stays
        // seeded like every other roll in this loop.
        maxTechCriticalLocationRoller:
          createLocationIndexRollerFromD6(d6Roller),
      });
      session = advancePhase(session);
      // End phase: drain the PSR queue with the seeded dice, as the
      // interactive session does, before the game-over check and before the
      // next turn boundary would clear any PSR left unresolved.
      session = resolvePendingPSRs(session, diceRoller);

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
   * Per `wire-encounter-to-campaign-round-trip` Wave 5: optional
   * `linkage` argument propagates campaign linkage (contract / scenario
   * / encounter ids) onto the resulting session. The campaign
   * orchestrator passes these so `InteractiveSession.tryFinalizeAndPublish`
   * can stamp them onto the published `ICombatOutcome`.
   *
   * Per `add-sp-combat-determinism` design D1/D3: injects a dedicated
   * `SeededD6Roller(this.seed)` stream (independent of `this.random`,
   * which also feeds `BotPlayer` decisions — a shared stream would
   * reshuffle dice outcomes whenever bot logic changes its draw count)
   * and stamps the resolved `seed` onto the session config so recovery
   * can re-seed deterministically (D4). Direct `InteractiveSession`
   * constructions that omit these args (MP, most tests) are unaffected.
   */
  createInteractiveSession(
    playerUnits: readonly IAdaptedUnit[],
    opponentUnits: readonly IAdaptedUnit[],
    gameUnits: readonly IGameUnit[],
    linkage?: IBattleLaunchLinkage,
  ): InteractiveSession {
    return new InteractiveSession(
      this.mapRadius,
      this.turnLimit,
      this.random,
      this.grid,
      playerUnits,
      opponentUnits,
      gameUnits,
      linkage,
      new SeededD6Roller(this.seed).asD6Roller(),
      this.optionalRules,
      this.victoryConditions,
      this.seed,
    );
  }

  private determineWinnerFromState(state: IGameState): GameSide | 'draw' {
    const remainsInForce = (u: IGameState['units'][string]): boolean =>
      getUnitOperability(u).onField;

    const playerAlive = Object.values(state.units).some(
      (u) => u.side === GameSide.Player && remainsInForce(u),
    );
    const opponentAlive = Object.values(state.units).some(
      (u) => u.side === GameSide.Opponent && remainsInForce(u),
    );

    if (!playerAlive && !opponentAlive) return 'draw';
    if (!opponentAlive) return GameSide.Player;
    if (!playerAlive) return GameSide.Opponent;
    // Turn limit — compare surviving counts
    const pCount = Object.values(state.units).filter(
      (u) => u.side === GameSide.Player && remainsInForce(u),
    ).length;
    const oCount = Object.values(state.units).filter(
      (u) => u.side === GameSide.Opponent && remainsInForce(u),
    ).length;
    if (pCount > oCount) return GameSide.Player;
    if (oCount > pCount) return GameSide.Opponent;
    return 'draw';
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
