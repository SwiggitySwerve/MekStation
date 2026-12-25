import type { IHexGrid, IMovementCapability } from '@/types/gameplay';
import type { IElectronicWarfareState } from '@/utils/gameplay/electronicWarfare';
import type { IMovementCostContext } from '@/utils/gameplay/movement/costContext';
import type { IGroundTurnRules } from '@/utils/gameplay/movement/groundTurnRules';

import { STAND_UP_HEAT } from '@/constants/heat';
import { MovementType } from '@/types/gameplay';
import {
  calculateMovementHeat,
  getStandingCost,
  resolveStandingPostureAccounting,
  jumpPostureBlockedReason,
  groundTurnRulesForUnit,
} from '@/utils/gameplay/movement';
import { resolveMovementCostContextForCapability } from '@/utils/gameplay/movement/costContext';
import { getsUpForOrder } from '@/utils/gameplay/movement/declaredHeat';

import type { SeededRandom } from '../core/SeededRandom';
import type { IElectronicWarfareContext } from './AIElectronicWarfareAdvisor';
import type { IAILanceContext } from './AILancePlanner';
import type {
  IAITierAdvancedParameters,
  IAITierResourceParameters,
} from './AITierRegistry';
import type { IVisionContext } from './AIVisionAdvisor';
import type { IAIMoveTurnOptions, IScoreMoveContext } from './MoveAI';
import type { IAIUnitState } from './types';

import { evaluateJump } from './AIJumpTactics';
import { scoreTarget } from './AttackAI';
import { objectiveMoveFields } from './BotPlayerObjectiveDecision';
import { retreatMovementType } from './RetreatAI';

const JUMP_TACTICS_THRESHOLD = 150;

export interface IAIAdvancedContext {
  readonly movingUnitTeamId: string;
  readonly ewState: IElectronicWarfareState;
  readonly optionalRules?: readonly string[];
  readonly occupants?: readonly IAIUnitState[];
}

interface IAIMovementPostureOptions {
  readonly turnRules: IGroundTurnRules;
  readonly standingCost: number;
  readonly startsAfterStanding: boolean;
}

/**
 * Single owner for AI ground turning rules and posture standing / hull-down
 * exit reservation (`groundTurnRulesForUnit`, `getStandingCost`,
 * `getHullDownExitCost`). Shared by `BotPlayer` candidate generation and
 * authoritative AI movement planning (`planAuthoritativeAIMovement`).
 */
export function resolveAIMovementPostureOptions(
  unit: Pick<
    IAIUnitState,
    'isTripod' | 'destroyedLocations' | 'prone' | 'hullDown' | 'hasJustStood'
  >,
  capability: IMovementCapability,
  movementType: MovementType,
): IAIMovementPostureOptions {
  const turnRules = groundTurnRulesForUnit(
    {
      isTripod: unit.isTripod,
      destroyedLocations: unit.destroyedLocations ?? [],
    },
    capability,
  );
  if (
    movementType === MovementType.Jump ||
    movementType === MovementType.Stationary
  ) {
    return {
      turnRules,
      standingCost: 0,
      startsAfterStanding: false,
    };
  }

  const { standingCost, startsAfterStanding } =
    resolveStandingPostureAccounting({
      unit,
      capability,
      movementType,
      hasJustStood: unit.hasJustStood,
    });

  return {
    turnRules,
    standingCost,
    startsAfterStanding,
  };
}

/**
 * Derive ground turn rules and standing/hull-down exit MP options for AI move
 * generation from shared movement owners (`groundTurnRulesForUnit`,
 * `getStandingCost`, `getHullDownExitCost`). Returns `undefined` for unchanged
 * default ground moves, Jump, and Stationary so default biped candidate
 * generation stays byte-identical.
 */
export function resolveAIMoveTurnOptions(
  unit: IAIUnitState,
  capability: IMovementCapability,
  movementType: MovementType,
): IAIMoveTurnOptions | undefined {
  if (
    movementType === MovementType.Jump ||
    movementType === MovementType.Stationary
  ) {
    return undefined;
  }

  const {
    turnRules,
    standingCost: posture,
    startsAfterStanding,
  } = resolveAIMovementPostureOptions(unit, capability, movementType);
  // What a move cut short had used is gone too (MoveStep.java:1053).
  const standingCost = posture + (unit.mpSpent ?? 0);

  const ownTurnRules =
    turnRules.turnsAreFree ||
    turnRules.onlyFirstOfConsecutiveTurnsCosts ||
    turnRules.firstTurnIsFree === true;
  if (!ownTurnRules && standingCost === 0 && !startsAfterStanding) {
    return undefined;
  }

  return {
    ...(ownTurnRules ? { turnRules } : {}),
    ...(standingCost > 0 ? { standingCost } : {}),
    ...(startsAfterStanding ? { startsAfterStanding: true } : {}),
  };
}

/**
 * Build the authoritative `IMovementCostContext` for `BotPlayer` move
 * candidate generation from the shared `resolveMovementCostContextForCapability`
 * owner while preserving any explicit caller environment, optional rules,
 * pilot abilities, and step overrides without letting explicit `undefined`
 * keys overwrite defined capability/unit fields.
 */
export function resolveBotMovementCostContext(
  movementType: MovementType,
  capability: IMovementCapability,
  unit: Pick<
    IAIUnitState,
    | 'abilities'
    | 'animalMimicGait'
    | 'environmentalSpecialty'
    | 'vehicleTerrain'
  >,
  movementContext?: IMovementCostContext,
): IMovementCostContext {
  return resolveMovementCostContextForCapability(
    movementType,
    capability,
    movementContext,
    {
      pilotAbilities: unit.abilities,
      animalMimicGait: unit.animalMimicGait,
      environmentalSpecialty: unit.environmentalSpecialty,
      vehicleTerrain: unit.vehicleTerrain,
    },
  );
}

/**
 * The movement type rolled for the turn, or the fastest cooler one when the
 * heat of the roll does not fit the unit's heat budget. Walking is always
 * open to a unit that can walk.
 */
export function selectMovementType(
  input: IMovementTypeInput & { readonly heatBudget: number },
): MovementType {
  const { unit, capability, heatBudget } = input;
  const { mpSpent = 0 } = unit;
  // It runs already, so its heat is paid. In a live battle `unit.heat` holds
  // the first order's heat too, so the check below then counts up to 2 points
  // twice and errs on the cool side.
  if (mpSpent > capability.walkMP) return MovementType.Run;
  const first = rollMovementType(input);
  // With its walk used up, getting up included, only a run goes on. Princess
  // looks at every path up to the run MP (PathEnumerator.java:318-325).
  const used = mpSpent + (unit.prone ? getStandingCost(capability) : 0);
  const rolled =
    first === MovementType.Walk && used > 0 && used >= capability.walkMP
      ? MovementType.Run
      : first;
  // A try to get up this turn, past or to come, builds its own heat.
  const standUpHeat = (type: MovementType): number =>
    getsUpForOrder(unit, type) ||
    (unit.hasJustStood && type !== MovementType.Jump)
      ? (unit.heatPerStand ?? STAND_UP_HEAT)
      : 0;
  const fits = (type: MovementType, hexes: number): boolean =>
    unit.heat +
      calculateMovementHeat(type, hexes, capability) +
      standUpHeat(type) <=
    heatBudget;
  if (rolled === MovementType.Walk || rolled === MovementType.Stationary)
    return rolled;
  if (rolled === MovementType.Jump && fits(rolled, capability.jumpMP))
    return rolled;
  if (capability.walkMP === 0) return MovementType.Stationary;
  return capability.runMP > 0 &&
    !capability.runBarred &&
    fits(MovementType.Run, capability.runMP)
    ? MovementType.Run
    : MovementType.Walk;
}

interface IMovementTypeInput {
  readonly unit: IAIUnitState;
  readonly capability: IMovementCapability;
  readonly grid: IHexGrid;
  readonly enemies: readonly IAIUnitState[];
  readonly advanced: IAITierAdvancedParameters;
  readonly resource: IAITierResourceParameters;
  readonly random: SeededRandom;
}

function rollMovementType({
  unit,
  capability,
  grid,
  enemies,
  advanced,
  resource,
  random,
}: IMovementTypeInput): MovementType {
  if (capability.walkMP === 0 && capability.jumpMP === 0) {
    return MovementType.Stationary;
  }

  if (unit.isRetreating) {
    const choice = retreatMovementType({
      walkAvailable: capability.walkMP > 0,
      runAvailable: capability.runMP > 0,
    });
    switch (choice) {
      case 'run':
        return MovementType.Run;
      case 'walk':
        return MovementType.Walk;
      case 'stationary':
      default:
        return MovementType.Stationary;
    }
  }

  const canJump =
    capability.jumpMP > 0 &&
    !unit.mpSpent &&
    !jumpPostureBlockedReason(unit, unit.hasJustStood);
  if (advanced.advancedSystems && canJump) {
    const evaluation = evaluateJump(unit, grid, capability, enemies, {
      heatDissipation: unit.heatDissipation,
      heatLookaheadTurns: resource.heatLookaheadTurns,
    });
    if (evaluation.bestJumpScore >= JUMP_TACTICS_THRESHOLD) {
      return MovementType.Jump;
    }
    const runWalkRoll = random.next();
    return runWalkRoll < 0.6 ? MovementType.Run : MovementType.Walk;
  }

  const roll = random.next();
  if (canJump && roll < 0.2) {
    return MovementType.Jump;
  }
  if (roll < 0.6) {
    return MovementType.Run;
  }
  return MovementType.Walk;
}

export function buildMoveScoreContext({
  unit,
  allUnits,
  grid,
  capability,
  lanceContext,
  advancedContext,
  advanced,
  resource,
  optionalRules,
}: {
  unit: IAIUnitState;
  allUnits?: readonly IAIUnitState[];
  grid: IHexGrid;
  capability: IMovementCapability;
  lanceContext?: IAILanceContext;
  advancedContext?: IAIAdvancedContext;
  advanced: IAITierAdvancedParameters;
  resource: IAITierResourceParameters;
  optionalRules?: readonly string[];
}): IScoreMoveContext | undefined {
  if (!allUnits || unit.isRetreating) return undefined;

  const livingEnemies = allUnits.filter(
    (u) => !u.destroyed && u.unitId !== unit.unitId,
  );

  return {
    attacker: unit,
    allUnits: livingEnemies,
    grid,
    highestThreatTarget: selectHighestThreat(unit, livingEnemies),
    capability,
    ...(lanceContext
      ? {
          lanceCentroid: lanceContext.plan.lanceCentroid,
          lancemates: lanceContext.lancemates.filter(
            (m) => m.unitId !== unit.unitId,
          ),
        }
      : {}),
    ...objectiveMoveFields(unit.unitId, lanceContext),
    ...advancedMoveFields({
      unit,
      grid,
      capability,
      livingEnemies,
      lanceContext,
      advancedContext,
      advanced,
      resource,
      optionalRules,
    }),
  };
}

function advancedMoveFields({
  unit,
  grid,
  capability,
  livingEnemies,
  lanceContext,
  advancedContext,
  advanced,
  resource,
  optionalRules,
}: {
  unit: IAIUnitState;
  grid: IHexGrid;
  capability: IMovementCapability;
  livingEnemies: readonly IAIUnitState[];
  lanceContext?: IAILanceContext;
  advancedContext?: IAIAdvancedContext;
  advanced: IAITierAdvancedParameters;
  resource: IAITierResourceParameters;
  optionalRules?: readonly string[];
}): Partial<
  Pick<
    IScoreMoveContext,
    'jumpEvaluationScore' | 'electronicWarfare' | 'vision'
  >
> {
  if (!advanced.advancedSystems) {
    return {};
  }

  const lancemates = lanceContext
    ? lanceContext.lancemates.filter((m) => m.unitId !== unit.unitId)
    : [];

  const jumpEvaluation = evaluateJump(unit, grid, capability, livingEnemies, {
    heatDissipation: unit.heatDissipation,
    heatLookaheadTurns: resource.heatLookaheadTurns,
  });

  const effectiveOptionalRules =
    optionalRules ?? advancedContext?.optionalRules;
  const vision: IVisionContext = {
    grid,
    enemies: livingEnemies,
    lancemates,
    ...(effectiveOptionalRules !== undefined
      ? { optionalRules: effectiveOptionalRules }
      : {}),
    ...(advancedContext?.occupants !== undefined
      ? { occupants: advancedContext.occupants }
      : {}),
  };

  const electronicWarfare: IElectronicWarfareContext | undefined =
    advancedContext
      ? {
          movingUnitTeamId: advancedContext.movingUnitTeamId,
          ewState: advancedContext.ewState,
          lancemates,
        }
      : undefined;

  return {
    jumpEvaluationScore: jumpEvaluation.bestJumpScore,
    vision,
    ...(electronicWarfare ? { electronicWarfare } : {}),
  };
}

function selectHighestThreat(
  attacker: IAIUnitState,
  livingEnemies: readonly IAIUnitState[],
): IAIUnitState | undefined {
  let bestScore = -Infinity;
  let best: IAIUnitState | undefined;
  for (const enemy of livingEnemies) {
    const score = scoreTarget(attacker, enemy);
    if (score > bestScore) {
      bestScore = score;
      best = enemy;
    }
  }
  return best;
}
