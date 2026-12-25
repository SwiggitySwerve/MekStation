/**
 * Turning while prone. A prone 'Mech may turn in its hex without getting up,
 * at 1 MP a hexside, up to the MP of its gait (MegaMek 48fcb2f64
 * MoveStep.java:2428-2446, TurnStep.java:76-99). With a destroyed gyro the turn
 * must leave at most 1 MP used (MoveStep.java:2626-2638).
 */
import { getHeatMovementPenalty } from '@/constants/heat';
import {
  MovementType,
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
import { getEnvironmentalMaxMP } from './validation';

/**
 * Why this unit may not turn `turnMp` worth of hexsides while prone, apart from
 * the MP of its gait; null when it may.
 */
export function proneTurnRefusal(
  unit: Pick<
    IUnitGameState,
    'prone' | 'unitType' | 'componentDamage' | 'gyroType' | 'movingOnAfterFall'
  >,
  capability: IMovementCapability,
  optionalRules: readonly string[] | undefined,
  turnMp = 1,
): string | null {
  if (!unit.prone) return 'Only a prone unit may turn while prone';
  if (
    !canUnitGoProne({ unitType: unit.unitType, prone: false }) ||
    !isMekStyleHullDownExitCapability(capability)
  ) {
    return "Only a 'Mech may turn while prone";
  }
  return unit.componentDamage &&
    isGyroDestroyedForType(unit.componentDamage, unit.gyroType, {
      optionalRules,
    }) &&
    mpSpentBeforeFall(unit) + turnMp > 1
    ? 'With a destroyed gyro a prone unit turns one hexside only, before using other MP'
    : null;
}

/**
 * Validate an order to turn and stay prone, and price it. The order leaves no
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
  if (movementType !== MovementType.Walk && movementType !== MovementType.Run) {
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
  if (input.facing === unit.facing) {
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
