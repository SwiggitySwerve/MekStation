/**
 * Orders that leave a unit down. A prone or hull-down 'Mech may turn and Evade
 * in its hex without getting up, at 1 MP a hexside, up to the MP of its gait
 * (MegaMek 48fcb2f64 MoveStep.java:2428-2446, TurnStep.java:76-99). With a
 * destroyed gyro a prone 'Mech may only turn, leaving at most 1 MP used
 * (MoveStep.java:2626-2638), and a hull-down one spends no MP
 * (MoveStep.java:2638-2664).
 */
import { getHeatMovementPenalty } from '@/constants/heat';
import {
  MovementType,
  type Facing,
  type IHexCoordinate,
  type IMovementCapability,
  type IUnitGameState,
} from '@/types/gameplay';

import type {
  CommittedMovementValidationResult,
  ICommittedMovementValidationInput,
} from './commitValidation';

import { canUnitGoProne } from '../gameSessionProne';
import { isGyroDestroyedForType } from '../gyroRules';
import { hexEquals } from '../hexMath';
import { pendingAltitudeControlMovementCost } from './altitudeControlAccounting';
import { validateCommitReadiness } from './commitValidationContext';
import { pendingConversionMovementCost } from './conversionAccounting';
import { calculateGroundPathTurningMpCost } from './eventPath';
import { groundTurnRulesForUnit } from './groundTurnRules';
import { isMekStyleHullDownExitCapability } from './hullDownExit';
import { resolveMovementCapabilityWithUnitLegProfile } from './lateralShift';
import { calculateMovementHeat } from './modifiers';
import { mpSpentBeforeFall } from './movingOnAfterFall';
import { isExplicitQuadVeeVehicleMode } from './runtimeConversionMode';
import { getEnvironmentalMaxMP } from './validation';

/**
 * Whether an order that stays in the hex leaves the unit down when it is not
 * told to get up: an Evade from prone or hull down, or a turn from hull down.
 * A turn while prone is an order of its own.
 */
export function orderStaysDown(
  unit: Pick<IUnitGameState, 'prone' | 'hullDown' | 'unitType'> &
    Parameters<typeof isExplicitQuadVeeVehicleMode>[0],
  order: { readonly evades: boolean; readonly turns: boolean },
): boolean {
  const hullDown =
    unit.hullDown === true &&
    canUnitGoProne({ unitType: unit.unitType, prone: false }) &&
    !isExplicitQuadVeeVehicleMode(unit);
  return order.evades
    ? unit.prone === true || hullDown
    : order.turns && hullDown;
}

/**
 * Whether an order to end in the unit's own hex leaves it down
 * (`orderStaysDown`), so the preview and the order sent agree. Only a walk, a
 * run or an Evade does.
 */
export function ownHexOrderStaysDown(
  unit: Parameters<typeof orderStaysDown>[0] &
    Pick<IUnitGameState, 'position' | 'facing'>,
  order: {
    readonly to: IHexCoordinate;
    readonly facing: Facing;
    readonly movementType: MovementType;
  },
): boolean {
  const { movementType } = order;
  const evades = movementType === MovementType.Evade;
  return (
    (evades ||
      movementType === MovementType.Walk ||
      movementType === MovementType.Run) &&
    hexEquals(order.to, unit.position) &&
    orderStaysDown(unit, { evades, turns: order.facing !== unit.facing })
  );
}

/**
 * Why this unit may not turn `turnMp` worth of hexsides where it lies, apart
 * from the MP of its gait, or Evade there; null when it may.
 */
export function proneTurnRefusal(
  unit: Pick<
    IUnitGameState,
    | 'prone'
    | 'hullDown'
    | 'unitType'
    | 'componentDamage'
    | 'gyroType'
    | 'movingOnAfterFall'
  >,
  capability: IMovementCapability,
  optionalRules: readonly string[] | undefined,
  turnMp = 1,
  evades = false,
): string | null {
  if (!unit.prone && !unit.hullDown) {
    return 'Only a prone unit may turn while prone';
  }
  if (
    !canUnitGoProne({ unitType: unit.unitType, prone: false }) ||
    !isMekStyleHullDownExitCapability(capability)
  ) {
    return "Only a 'Mech may turn while prone";
  }
  const gyroDestroyed =
    unit.componentDamage !== undefined &&
    isGyroDestroyedForType(unit.componentDamage, unit.gyroType, {
      optionalRules,
    });
  if (!gyroDestroyed) return null;
  if (!unit.prone) {
    return turnMp > 0
      ? 'With a destroyed gyro a hull-down unit cannot turn'
      : null;
  }
  if (evades) return 'With a destroyed gyro a prone unit cannot evade';
  return turnMp > 0 && mpSpentBeforeFall(unit) + turnMp > 1
    ? 'With a destroyed gyro a prone unit turns one hexside only, before using other MP'
    : null;
}

/**
 * Validate an order to turn or Evade and stay down, and price it. The order leaves no
 * hex, so no board is read.
 */
export function validateProneTurn(
  input: Omit<ICommittedMovementValidationInput, 'grid'>,
): CommittedMovementValidationResult {
  const notReady = validateCommitReadiness(input);
  if (notReady) return notReady;
  const { unit, movementType } = input;
  const refuse = (details: string): CommittedMovementValidationResult => ({
    valid: false,
    reason: 'InvalidDestination',
    details,
  });
  const evades = movementType === MovementType.Evade;
  if (
    !evades &&
    movementType !== MovementType.Walk &&
    movementType !== MovementType.Run
  ) {
    return refuse('A prone unit turns at a walk or a run');
  }
  if (
    !hexEquals(input.to, unit.position) ||
    (input.path?.length ?? 0) > 1 ||
    input.backward ||
    input.backwardHexes?.length
  ) {
    return refuse('A unit turning while prone cannot leave its hex');
  }
  if (!evades && input.facing === unit.facing) {
    return refuse('Choose a new facing to turn while prone');
  }
  if (!input.capability) {
    return {
      valid: false,
      reason: 'NoMovementCapability',
      details: `No movement capability found for unit ${unit.id}`,
    };
  }
  const capability =
    resolveMovementCapabilityWithUnitLegProfile(unit, input.capability) ??
    input.capability;
  if (evades && capability.evadeBarred) return refuse(capability.evadeBarred);
  const turnMp = calculateGroundPathTurningMpCost({
    path: [unit.position],
    fromFacing: unit.facing,
    toFacing: input.facing,
    turnRules: groundTurnRulesForUnit(unit, capability),
  });
  const refusal = proneTurnRefusal(
    unit,
    capability,
    input.optionalRules,
    turnMp,
    evades,
  );
  if (refusal) return refuse(refusal);

  const spent =
    mpSpentBeforeFall(unit) +
    pendingConversionMovementCost(unit).mpCost +
    pendingAltitudeControlMovementCost(unit).mpCost;
  const allowed = getEnvironmentalMaxMP(
    capability,
    movementType,
    getHeatMovementPenalty(unit.heat),
    input.environmentalConditions,
  );
  const mpCost = spent + turnMp;
  if (mpCost > allowed) {
    return {
      valid: false,
      reason: 'InsufficientMP',
      details: `Turning takes ${turnMp} MP, but only ${Math.max(0, allowed - spent)} MP is left`,
      mpCost,
    };
  }
  return {
    valid: true,
    mpCost,
    heatGenerated: calculateMovementHeat(movementType, 0, {
      movementMode: capability.movementMode,
      movementHeatProfile: capability.movementHeatProfile,
      partialWingJumpBonus: capability.partialWingJumpBonus,
    }),
    path: [unit.position],
  };
}
