import type { IBudgetProjectionContext } from '@/lib/battle-session/planning/movementIntent';
import type { IGroundTurnRules } from '@/utils/gameplay/movement/groundTurnRules';

import {
  draftsPosture,
  turnsWhileProne,
} from '@/lib/battle-session/planning/movementIntent.composition';
import {
  MovementType,
  type IEnvironmentalConditions,
  type IHexCoordinate,
  type ILocomotionLeg,
  type IMovementCapability,
  type IMovementIntentState,
  type IMovementRangeHex,
  type IUnitGameState,
} from '@/types/gameplay';
import {
  movementCostContextForCapability,
  type IMovementCostContext,
} from '@/utils/gameplay/movement/calculations';
import { pilotMovementFacts } from '@/utils/gameplay/movement/costContext';
import {
  calculateGroundPathTurningMpCost,
  facingForPathEnd,
} from '@/utils/gameplay/movement/eventPath';
import {
  lateralShiftUnitContextForUnit,
  resolveMovementCapabilityWithUnitLegProfile,
  resolveSingleForwardLateralShiftSurcharge,
} from '@/utils/gameplay/movement/lateralShift';
import { mpSpentBeforeFall } from '@/utils/gameplay/movement/movingOnAfterFall';
import { moverBeforeProne } from '@/utils/gameplay/movement/postureMove';
import {
  hasPendingStandaloneStandUp,
  resolveStandingPostureAccounting,
} from '@/utils/gameplay/movement/standaloneStandUp';

/**
 * True when the composed intent explicitly includes a standing posture action
 * (`STAND_UP` or `CAREFUL_STAND`) prior to locomotion (MegaMek `48fcb2f64`
 * `GetUpStep.java:63`, `CarefulStandStep.java:67`).
 */
export function hasStandUpPostureBeforeLocomotion(
  intent: IMovementIntentState,
): boolean {
  for (const item of intent.items) {
    if (item.kind === 'locomotion') return false;
    if (item.action === 'STAND_UP' || item.action === 'CAREFUL_STAND') {
      return true;
    }
  }
  return false;
}

/**
 * Standing-up or Mek-style hull-down exit MP required by the unit's current
 * posture under a ground movement mode, delegated to the shared movement
 * owners (`getStandingCost`, `getHullDownExitCost`).
 */
function unitStandingMpCostForMode(
  unit: IUnitGameState,
  capability: IMovementCapability | null,
  mode: MovementType,
  hasJustStood = false,
): number {
  if (
    !capability ||
    mode === MovementType.Jump ||
    mode === MovementType.Stationary
  ) {
    return 0;
  }
  return resolveStandingPostureAccounting({
    unit,
    capability,
    movementType: mode,
    hasJustStood,
  }).standingCost;
}

/**
 * MP the draft does not list: what the unit spent before a fall it moves on
 * from, and standing-up MP not yet represented by an explicit stand-up posture item in
 * the composed ledger. No standing MP once `STAND_UP` / `CAREFUL_STAND` is already
 * in the ledger so remaining-MP calculations never double-count standing up.
 */
export function implicitStandingMpCostForIntent(
  intent: IMovementIntentState,
  unit: IUnitGameState,
  capability: IMovementCapability | null,
  mode: MovementType,
  hasJustStood = false,
): number {
  const spent = mpSpentBeforeFall(unit);
  if (turnsWhileProne(intent) || hasStandUpPostureBeforeLocomotion(intent)) {
    return spent;
  }
  return (
    spent +
    unitStandingMpCostForMode(
      moverBeforeProne(unit, draftsPosture(intent, 'GO_PRONE')),
      capability,
      mode,
      hasJustStood,
    )
  );
}

/**
 * Whether a ground movement intent starts in the post-stand-up free-turn state
 * (`hasJustStood`, MegaMek `48fcb2f64` `GetUpStep.java:63`,
 * `CarefulStandStep.java:67`, `TurnStep.java:78`, cleared on entering the
 * first hex per `MoveStep.java:575`).
 */
export function intentStartsAfterStanding(
  intent: IMovementIntentState,
  unit: IUnitGameState,
  capability: IMovementCapability | null,
  mode: MovementType,
  hasJustStood = false,
): boolean {
  if (
    mode === MovementType.Jump ||
    mode === MovementType.Stationary ||
    // A unit that stays prone pays for its turn.
    turnsWhileProne(intent)
  ) {
    return false;
  }
  return (
    hasStandUpPostureBeforeLocomotion(intent) ||
    unitStandingMpCostForMode(
      moverBeforeProne(unit, draftsPosture(intent, 'GO_PRONE')),
      capability,
      mode,
      hasJustStood,
    ) > 0
  );
}

/**
 * Reconcile top-level movement-intent inputs with `budgetContext` and live
 * `session` so budget selection, envelope derivation, and leg routing all read
 * the exact same `unit`, `environmentalConditions`, and authoritative
 * `hasJustStood` status (live `session` always overrides stale boolean flags).
 */
export function resolveIntentBudgetInputs(params: {
  readonly unit: IUnitGameState;
  readonly budgetContext: IBudgetProjectionContext;
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly hasJustStood?: boolean;
}): {
  readonly budgetContext: IBudgetProjectionContext;
  readonly environmentalConditions: IEnvironmentalConditions | undefined;
  readonly hasJustStood: boolean;
} {
  const unitId = params.budgetContext.unitId ?? params.unit.id;
  const session = params.budgetContext.session;
  const environmentalConditions =
    params.environmentalConditions ??
    params.budgetContext.environmentalConditions ??
    session?.config.environmentalConditions;
  const hasJustStood =
    session && unitId
      ? hasPendingStandaloneStandUp(session, unitId)
      : (params.hasJustStood ?? params.budgetContext.hasJustStood) === true;

  return {
    budgetContext: {
      ...params.budgetContext,
      unit: params.budgetContext.unit ?? params.unit,
      unitId,
      environmentalConditions,
      hasJustStood,
    },
    environmentalConditions,
    hasJustStood,
  };
}

/**
 * Reach cost to compare against remaining ledger MP without double-counting
 * a stand-up / hull-down exit / prior standalone stand-up cost already
 * accounted for in `budget.ledgerMp`.
 */
export function envelopeRangeCostAgainstRemaining(
  rangeHex: IMovementRangeHex,
  standUpAlreadyInLedger: boolean,
  retainedStandingCost = 0,
): number {
  const duplicateStandUpCost = standUpAlreadyInLedger
    ? (rangeHex.standUpCost ??
      rangeHex.hullDownExitCost ??
      retainedStandingCost)
    : retainedStandingCost;
  return Math.max(0, rangeHex.mpCost - duplicateStandUpCost);
}

export function resolveIntentCapability(
  unit: IUnitGameState,
  capability: IMovementCapability | null,
): IMovementCapability | null {
  if (!capability) return null;
  return (
    resolveMovementCapabilityWithUnitLegProfile(unit, capability) ?? capability
  );
}

export function buildIntentMovementContext(
  mode: MovementType,
  unit: IUnitGameState,
  capability: IMovementCapability | null,
  options: {
    readonly environmentalConditions?: IEnvironmentalConditions;
    readonly optionalRules?: readonly string[];
  } = {},
): IMovementCostContext {
  const lateralShiftUnit = lateralShiftUnitContextForUnit(
    unit,
    capability ?? undefined,
  );
  if (!capability) {
    return {
      declaredMovementType: mode,
      ...(options.environmentalConditions !== undefined
        ? { environmentalConditions: options.environmentalConditions }
        : {}),
      ...(options.optionalRules !== undefined
        ? { optionalRules: options.optionalRules }
        : {}),
      ...pilotMovementFacts(unit),
      ...(lateralShiftUnit !== undefined ? { lateralShiftUnit } : {}),
    };
  }
  return movementCostContextForCapability(mode, capability, {
    environmentalConditions: options.environmentalConditions,
    optionalRules: options.optionalRules,
    ...pilotMovementFacts(unit),
    lateralShiftUnit,
  });
}

export function singleStepLateralTurningPricing(params: {
  readonly legs: readonly ILocomotionLeg[];
  readonly path: readonly IHexCoordinate[];
  readonly unit: IUnitGameState;
  readonly capability: IMovementCapability | null;
  readonly mode: MovementType;
  readonly startsAfterStanding: boolean;
  readonly turnRules: IGroundTurnRules;
  readonly movementContext: IMovementCostContext;
}): {
  readonly alreadyChargedTurning: number;
  readonly forfeitedDiscountOnNextLeg: number;
} {
  const {
    legs,
    path,
    unit,
    capability,
    mode,
    startsAfterStanding,
    turnRules,
    movementContext,
  } = params;
  const normalEndTurning = calculateGroundPathTurningMpCost({
    path,
    fromFacing: unit.facing,
    toFacing: facingForPathEnd(path, unit.facing),
    startsAfterStanding,
    turnRules,
  });
  const [onlyLeg, secondLeg] = legs;
  const [from, to, third] = path;
  if (
    onlyLeg &&
    !secondLeg &&
    from &&
    to &&
    !third &&
    onlyLeg.to.facingChange === 0 &&
    mode !== MovementType.Jump &&
    mode !== MovementType.Stationary
  ) {
    const lateralSurcharge = resolveSingleForwardLateralShiftSurcharge({
      from,
      to,
      fromFacing: unit.facing,
      toFacing: unit.facing,
      movementType: mode,
      path,
      movementCapability: capability ?? undefined,
      turnRules,
      startsAfterStanding,
      movementContext,
    });
    if (lateralSurcharge !== null && lateralSurcharge < normalEndTurning) {
      return {
        alreadyChargedTurning: lateralSurcharge,
        forfeitedDiscountOnNextLeg: normalEndTurning - lateralSurcharge,
      };
    }
  }
  return {
    alreadyChargedTurning: normalEndTurning,
    forfeitedDiscountOnNextLeg: 0,
  };
}
