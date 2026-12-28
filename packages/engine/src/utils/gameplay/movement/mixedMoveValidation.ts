/**
 * The commit check for a move that goes forwards and backwards. The player's
 * battle and the hosted server reach it through `validateCommittedMovement`.
 * Only a walk, or a run with Power Reverse, may hold a backward step (MegaMek
 * 48fcb2f64 BackwardStep.java:65, MoveStep.java:777), and only the backward
 * steps are held to one level (MoveStep.java:4050-4062).
 */
import { MovementType } from '@/types/gameplay';

import type {
  CommittedMovementValidationResult,
  ICommittedMovementValidationInput,
} from './commitValidation';

import { hexDistance, hexEquals } from '../hexMath';
import { canWalkBackwards, mayMoveBackward } from './backwardMove';
import {
  buildCommittedMovementContext,
  validateCommitReadiness,
} from './commitValidationContext';
import { validateSuppliedMovementPath } from './commitValidationPath';
import { pilotMovementFacts } from './costContext';
import { groundTurnRulesForUnit } from './groundTurnRules';
import { lateralShiftUnitContextForUnit } from './lateralShift';
import { calculateMovementHeat } from './modifiers';
import { canEndMovementAt, canLeaveMovementHex } from './movementAccess';
import { postureMoveRefusal } from './postureMove';
import { resolveRuntimeMovementCapability } from './runtimeCapability';

/** `input.path` must be given; `backwardHexes` are the mixed move's. */
export function validateMixedMovement(
  input: ICommittedMovementValidationInput,
  backwardHexes: readonly number[],
): CommittedMovementValidationResult {
  const readinessFailure = validateCommitReadiness(input);
  if (readinessFailure) return readinessFailure;
  const context = buildCommittedMovementContext(input);
  const path = input.path;
  if (!context || !path) {
    return {
      valid: false,
      reason: 'NoMovementCapability',
      details: `No movement capability found for unit ${input.unit.id}`,
    };
  }
  const refused = (
    reason: 'InvalidDestination' | 'DestinationOccupied',
    details: string,
  ): CommittedMovementValidationResult => ({ valid: false, reason, details });

  const runtime =
    resolveRuntimeMovementCapability(input.unit, context.movementCapability) ??
    context.movementCapability;
  if (
    !mayMoveBackward(runtime, input.movementType) ||
    !canWalkBackwards(runtime) ||
    (input.movementType === MovementType.Run && runtime.runBarred)
  ) {
    return refused(
      'InvalidDestination',
      'A unit moves backwards at walking speed only',
    );
  }
  const postureRefusal = postureMoveRefusal({
    standUpMode: input.unit.prone ? context.standUpMode : undefined,
    goProneAttempt: input.goProneAttempt,
    hullDownEntryAttempt: input.hullDownEntryAttempt,
    leavesHex: true,
  });
  if (postureRefusal) return refused('InvalidDestination', postureRefusal);
  const from = input.unit.position;
  if (path.some((hex) => !input.grid.hexes.has(`${hex.q},${hex.r}`))) {
    return refused('InvalidDestination', 'Destination is outside map bounds');
  }
  if (
    !canLeaveMovementHex(input.grid, from, input.movementType, input.unit.id) ||
    (!hexEquals(from, input.to) &&
      !canEndMovementAt(
        input.grid,
        input.to,
        input.movementType,
        input.unit.id,
      ))
  ) {
    return refused('DestinationOccupied', 'Destination hex is occupied');
  }

  const heatGenerated = calculateMovementHeat(
    input.movementType,
    hexDistance(from, input.to),
    {
      movementMode: context.movementCapability.movementMode,
      movementHeatProfile: context.movementCapability.movementHeatProfile,
      atmosphere: input.environmentalConditions?.atmosphere,
    },
  );
  const priced = validateSuppliedMovementPath({
    grid: input.grid,
    from,
    to: input.to,
    path,
    backwardHexes,
    fromFacing: input.unit.facing,
    toFacing: input.facing,
    startsAfterStanding: context.startsAfterStanding,
    turnRules: groundTurnRulesForUnit(input.unit, context.movementCapability),
    movementType: input.movementType,
    capability: context.movementCapability,
    maxCost: context.maxCost,
    standingCost: context.reservedCost,
    reservedCostLabel: context.reservedCostLabel,
    environmentalConditions: input.environmentalConditions,
    optionalRules: input.optionalRules,
    ...pilotMovementFacts(input.unit),
    lateralShiftUnit: lateralShiftUnitContextForUnit(
      input.unit,
      context.movementCapability,
    ),
  });
  if (!priced.valid || priced.mpCost === undefined) {
    return {
      valid: false,
      reason: priced.reason,
      details: priced.details,
      mpCost: priced.mpCost,
      heatGenerated,
    };
  }
  return {
    valid: true,
    mpCost: priced.mpCost,
    heatGenerated,
    path,
    backwardHexes,
  };
}
