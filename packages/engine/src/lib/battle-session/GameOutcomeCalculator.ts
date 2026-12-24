/**
 * Game Outcome Calculator
 * Shared logic for calculating game outcomes across quick games and campaign games.
 * Extracts and centralizes victory determination logic.
 */

import {
  type IGameState,
  type IGameEvent,
  GameEventType,
  GameSide,
  GameStatus,
  type IGameConfig,
  type IUnitGameState,
  type IDamageAppliedPayload,
  type ICriticalHitPayload,
} from '@/types/gameplay';
import { ScenarioObjectiveType } from '@/types/scenario/ScenarioInterfaces';
import { damageCreditsByEvent } from '@/utils/gameplay/combatStatistics';
import { criticalHitEventCount } from '@/utils/gameplay/criticalHitEventCount';
import { deriveState } from '@/utils/gameplay/gameState';
import { hasReinforcementsComing } from '@/utils/gameplay/gameState/reinforcementState';
import { missionResult } from '@/utils/gameplay/objectives/battleMissionText';
import { evaluateObjectiveOutcome } from '@/utils/gameplay/objectives/objectiveEngine';
import {
  hasReachedTurnLimit,
  resolveTurnLimitWinner,
} from '@/utils/gameplay/turnLimitOutcome';
import { getUnitOperability } from '@/utils/gameplay/unitOperability';

// =============================================================================
// Types
// =============================================================================

/**
 * Reason for game ending.
 */
export type VictoryReason =
  | 'elimination'
  | 'mutual_destruction'
  | 'turn_limit'
  | 'objective'
  | 'concede'
  | 'aborted'
  | 'timeout';

/**
 * Game outcome result.
 */
export interface IGameOutcome {
  readonly winner: 'player' | 'opponent' | 'draw';
  readonly reason: VictoryReason;
  readonly description: string;
  readonly playerUnitsDestroyed: number;
  readonly opponentUnitsDestroyed: number;
  readonly playerUnitsSurviving: number;
  readonly opponentUnitsSurviving: number;
  readonly playerDamageDealt: number;
  readonly opponentDamageDealt: number;
  readonly turnsPlayed: number;
  readonly durationMs: number;
}

type OutcomeWinner = IGameOutcome['winner'];

interface IOutcomeDecision {
  readonly winner: OutcomeWinner;
  readonly reason: VictoryReason;
}

/**
 * Combat statistics extracted from game events.
 */
export interface ICombatStats {
  readonly playerDamageDealt: number;
  readonly opponentDamageDealt: number;
  readonly criticalHits: number;
}

/**
 * Input for calculating game outcome.
 */
export interface IOutcomeCalculationInput {
  readonly state: IGameState;
  readonly events: readonly IGameEvent[];
  readonly config: IGameConfig;
  readonly startedAt: string;
  readonly endedAt: string;
}

// =============================================================================
// Helper Functions
// =============================================================================

function countSurvivingUnits(state: IGameState, side: GameSide): number {
  return Object.values(state.units).filter(
    (u) => u.side === side && getUnitOperability(u).onField,
  ).length;
}

function countDestroyedUnits(state: IGameState, side: GameSide): number {
  return Object.values(state.units).filter(
    (u) => u.destroyed && u.side === side,
  ).length;
}

function isSideEliminated(state: IGameState, side: GameSide): boolean {
  return (
    countSurvivingUnits(state, side) === 0 &&
    !hasReinforcementsComing(state, side)
  );
}

/**
 * A recorded source can be on the same side as intercepted cover.
 * Older events name only the victim and retain the opposite-side fallback.
 */
function sumDamageBySide(
  events: readonly IGameEvent[],
  units: Record<string, IUnitGameState>,
): { playerDamageDealt: number; opponentDamageDealt: number } {
  let playerDamageDealt = 0;
  let opponentDamageDealt = 0;
  for (const [event, { damage }] of damageCreditsByEvent(events)) {
    const payload = event.payload as IDamageAppliedPayload;
    const target = units[payload.unitId];
    if (!target) continue;
    const sourceSide =
      payload.sourceUnitId === undefined
        ? target.side === GameSide.Opponent
          ? GameSide.Player
          : GameSide.Opponent
        : units[payload.sourceUnitId]?.side;
    if (sourceSide === GameSide.Player) {
      playerDamageDealt += damage;
    } else if (sourceSide === GameSide.Opponent) {
      opponentDamageDealt += damage;
    }
  }
  return { playerDamageDealt, opponentDamageDealt };
}

function generateVictoryDescription(
  winner: OutcomeWinner,
  reason: VictoryReason,
  playerSurviving: number,
  opponentSurviving: number,
  crippleThreshold: number | undefined,
  byDamage: boolean,
  byRetreat: boolean,
  mission: IGameState['mission'],
  byDeclaration: boolean,
): string {
  switch (reason) {
    case 'elimination':
      if (winner === 'player') {
        return `Victory! All enemy units destroyed or exited combat. ${playerSurviving} ${playerSurviving === 1 ? 'unit' : 'units'} survived.`;
      } else {
        return `Defeat. All friendly units destroyed or exited combat.`;
      }

    case 'mutual_destruction':
      return 'Mutual destruction. Both forces were annihilated.';

    case 'turn_limit':
      if (winner === 'draw') {
        return 'Turn limit reached with both sides standing - match is a draw.';
      } else if (byDamage) {
        return winner === 'player'
          ? 'Victory! Turn limit reached and your side dealt more damage.'
          : 'Defeat. Turn limit reached and the enemy dealt more damage.';
      } else if (winner === 'player') {
        return `Victory! Turn limit reached with ${playerSurviving} vs ${opponentSurviving} units surviving.`;
      } else {
        return `Defeat. Turn limit reached with ${playerSurviving} vs ${opponentSurviving} units surviving.`;
      }

    case 'objective':
      if (mission) return missionResult(mission, winner).sentence;
      if (crippleThreshold !== undefined) {
        const share = `At least ${crippleThreshold}% of`;
        const fate = 'force is crippled, destroyed or gone.';
        if (winner === 'draw') return `Draw. ${share} each ${fate}`;
        return winner === 'player'
          ? `Victory! ${share} the enemy ${fate}`
          : `Defeat. ${share} your ${fate}`;
      }
      if (byRetreat) {
        if (winner === 'draw')
          return 'Draw. Both forces were made to withdraw.';
        return winner === 'player'
          ? 'Victory! The enemy force was made to withdraw.'
          : 'Defeat. Your force was made to withdraw.';
      }
      if (byDeclaration) {
        if (winner === 'draw') return 'Draw. The battle was declared a draw.';
        return winner === 'player'
          ? 'Victory! The custom objective was met.'
          : 'Defeat. The custom objective was not met.';
      }
      if (winner === 'player') {
        return 'Victory! Objective completed.';
      } else {
        return 'Defeat. Enemy completed their objective.';
      }

    case 'concede':
      if (winner === 'draw') {
        return 'Match ended by concession with no winner.';
      }
      if (winner === 'player') {
        return 'Victory! Enemy forces withdrew.';
      } else {
        return 'Player conceded the battle.';
      }

    case 'timeout':
      return 'Game timed out. No winner determined.';

    case 'aborted':
      return 'Battle aborted. No winner determined.';

    default:
      return 'Game ended.';
  }
}

function objectiveOutcomeDecision(
  state: IGameState,
  turnLimit: number,
): IOutcomeDecision | null {
  const objectiveOutcome = evaluateObjectiveOutcome(state, turnLimit);
  if (
    objectiveOutcome === null ||
    objectiveOutcome.objectiveType === ScenarioObjectiveType.Destroy
  ) {
    return null;
  }

  return {
    winner: `${objectiveOutcome.winningSide}`,
    reason: 'objective',
  };
}

function completedOutcomeDecision(state: IGameState): IOutcomeDecision | null {
  const result = state.result;
  if (state.status !== GameStatus.Completed || !result) return null;

  let reason: VictoryReason;
  if (result.reason === 'destruction') {
    reason = result.winner === 'draw' ? 'mutual_destruction' : 'elimination';
  } else if (
    result.reason === 'concede' ||
    result.reason === 'turn_limit' ||
    result.reason === 'objective' ||
    result.reason === 'aborted'
  ) {
    reason = result.reason;
  } else {
    return null;
  }
  return { winner: result.winner, reason };
}

function eliminationOutcomeDecision(
  playerEliminated: boolean,
  opponentEliminated: boolean,
): IOutcomeDecision | null {
  if (playerEliminated && opponentEliminated) {
    return { winner: 'draw', reason: 'mutual_destruction' };
  }

  if (opponentEliminated) {
    return { winner: 'player', reason: 'elimination' };
  }

  if (playerEliminated) {
    return { winner: 'opponent', reason: 'elimination' };
  }

  return null;
}

function turnLimitOutcomeDecision(
  state: IGameState,
  turnLimit: number,
): IOutcomeDecision | null {
  if (!hasReachedTurnLimit(state, turnLimit)) {
    return null;
  }

  return {
    winner: `${resolveTurnLimitWinner(state)}`,
    reason: 'turn_limit',
  };
}

function survivorComparisonOutcomeDecision(
  playerSurviving: number,
  opponentSurviving: number,
): IOutcomeDecision {
  if (playerSurviving > opponentSurviving) {
    return { winner: 'player', reason: 'objective' };
  }

  if (opponentSurviving > playerSurviving) {
    return { winner: 'opponent', reason: 'objective' };
  }

  return { winner: 'draw', reason: 'objective' };
}

// =============================================================================
// Main Calculator
// =============================================================================

/**
 * Calculate game outcome from state and events.
 * This is the primary entry point for determining game results.
 */
export function calculateGameOutcome(
  input: IOutcomeCalculationInput,
): IGameOutcome {
  const { state, events, config, startedAt, endedAt } = input;

  const startTime = new Date(startedAt).getTime();
  const endTime = new Date(endedAt).getTime();
  const durationMs = endTime - startTime;

  const playerSurviving = countSurvivingUnits(state, GameSide.Player);
  const opponentSurviving = countSurvivingUnits(state, GameSide.Opponent);
  const playerDestroyed = countDestroyedUnits(state, GameSide.Player);
  const opponentDestroyed = countDestroyedUnits(state, GameSide.Opponent);
  const playerEliminated = isSideEliminated(state, GameSide.Player);
  const opponentEliminated = isSideEliminated(state, GameSide.Opponent);
  const { playerDamageDealt, opponentDamageDealt } = sumDamageBySide(
    events,
    state.units,
  );

  // Recorded terminal decisions are final; evaluate objectives only when needed.
  // Markerless destroy scenarios fall through to the richer elimination labels.
  const decision =
    completedOutcomeDecision(state) ??
    objectiveOutcomeDecision(state, config.turnLimit) ??
    eliminationOutcomeDecision(playerEliminated, opponentEliminated) ??
    turnLimitOutcomeDecision(state, config.turnLimit) ??
    survivorComparisonOutcomeDecision(playerSurviving, opponentSurviving);
  const { winner, reason } = decision;

  const judged = evaluateObjectiveOutcome(state)?.objectiveType;
  const description = generateVictoryDescription(
    winner,
    reason,
    playerSurviving,
    opponentSurviving,
    judged === 'cripple' ? state.crippleVictory?.threshold : undefined,
    state.pointsAtOpening !== undefined,
    judged === 'retreat',
    state.mission,
    state.customVictory !== undefined,
  );

  return {
    winner,
    reason,
    description,
    playerUnitsDestroyed: playerDestroyed,
    opponentUnitsDestroyed: opponentDestroyed,
    playerUnitsSurviving: playerSurviving,
    opponentUnitsSurviving: opponentSurviving,
    playerDamageDealt,
    opponentDamageDealt,
    turnsPlayed: state.turn,
    durationMs,
  };
}

/**
 * Calculate outcome directly from events (derives state internally).
 */
export function calculateOutcomeFromEvents(
  gameId: string,
  events: readonly IGameEvent[],
  config: IGameConfig,
  startedAt: string,
  endedAt: string,
): IGameOutcome {
  const state = deriveState(gameId, events);
  return calculateGameOutcome({
    state,
    events,
    config,
    startedAt,
    endedAt,
  });
}

/**
 * Calculate combat statistics from events.
 */
export function calculateCombatStats(
  events: readonly IGameEvent[],
  units: Record<string, IUnitGameState>,
): ICombatStats {
  const { playerDamageDealt, opponentDamageDealt } = sumDamageBySide(
    events,
    units,
  );
  return {
    playerDamageDealt,
    opponentDamageDealt,
    criticalHits: countCriticalHits(events),
  };
}

/**
 * One critical hit per resolved slot, for display. Interactive weapon,
 * vehicle and ProtoMech crits emit only `CriticalHitResolved`; heat,
 * physical and AirMek landing crits, and every runner crit, pair each
 * `CriticalHitResolved` with a `CriticalHit` (`count: 1`). One log can
 * mix both, so the paired `CriticalHit` events never outnumber the
 * resolved ones and the larger tally counts each slot once. Logs holding
 * only `CriticalHit` events keep their legacy count via
 * `criticalHitEventCount`.
 */
function countCriticalHits(events: readonly IGameEvent[]): number {
  let resolved = 0;
  let legacy = 0;
  for (const event of events) {
    if (event.type === GameEventType.CriticalHitResolved) {
      resolved++;
    } else if (event.type === GameEventType.CriticalHit) {
      legacy += criticalHitEventCount(event.payload as ICriticalHitPayload);
    }
  }
  return Math.max(resolved, legacy);
}

/**
 * Check if a game has ended based on current state.
 */
export function isGameEnded(state: IGameState, config: IGameConfig): boolean {
  // Per `add-scenario-objective-engine` (task 5): an objective win
  // ends the game even with units alive on both sides.
  if (evaluateObjectiveOutcome(state, config.turnLimit) !== null) {
    return true;
  }

  const playerEliminated = isSideEliminated(state, GameSide.Player);
  const opponentEliminated = isSideEliminated(state, GameSide.Opponent);

  if (playerEliminated || opponentEliminated) {
    return true;
  }

  return hasReachedTurnLimit(state, config.turnLimit);
}

/**
 * Determine the winning side (without full outcome calculation).
 */
export function determineWinner(
  state: IGameState,
  config: IGameConfig,
): 'player' | 'opponent' | 'draw' | null {
  // Per `add-scenario-objective-engine` (task 5): consult the objective
  // evaluator first so an objective win is reported even while units
  // survive on both sides.
  const objectiveOutcome = evaluateObjectiveOutcome(state, config.turnLimit);
  if (objectiveOutcome !== null) {
    return `${objectiveOutcome.winningSide}`;
  }

  const playerEliminated = isSideEliminated(state, GameSide.Player);
  const opponentEliminated = isSideEliminated(state, GameSide.Opponent);

  if (playerEliminated && opponentEliminated) {
    return 'draw';
  }

  if (opponentEliminated) {
    return 'player';
  }

  if (playerEliminated) {
    return 'opponent';
  }

  if (hasReachedTurnLimit(state, config.turnLimit)) {
    return `${resolveTurnLimitWinner(state)}`;
  }

  return null;
}
