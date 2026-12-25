/**
 * The record of a stand-up that enters no hex: the move it counts as, its MP
 * and its heat. The computer's live battle and the simulator both use it.
 */
import {
  MovementType,
  type IMovementCapability,
  type IUnitGameState,
} from '@/types/gameplay';

import { pendingAltitudeControlMovementCost } from './altitudeControlAccounting';
import { getHeatAdjustedMovementCapability } from './calculations';
import {
  committedMovementDeclaredReserveOptions,
  type IMovementDeclaredReserveOptions,
} from './commitValidationContext';
import { pendingConversionMovementCost } from './conversionAccounting';
import { calculateMovementHeat } from './modifiers';
import { standInPlaceAfterFall } from './movingOnAfterFall';
import { resolveRuntimeMovementCapability } from './runtimeCapability';
import { getStandingCost } from './validation';

/**
 * The move and MP a stand in place is recorded as, also when it fails on the
 * way to more: MegaMek takes the type of the step that failed
 * (MovePathHandler.java:3053). `walkMP` is what the heat leaves of it.
 */
export function inPlaceStandUpPlan(
  unit: IUnitGameState,
  capability: IMovementCapability,
): {
  readonly movementType: MovementType;
  readonly standingCost: number;
  readonly walkMP: number;
} {
  const runtimeCapability =
    resolveRuntimeMovementCapability(unit, capability) ?? capability;
  const effectiveCapability =
    unit.heat > 0
      ? getHeatAdjustedMovementCapability(runtimeCapability, unit.heat)
      : runtimeCapability;
  const standingCost = getStandingCost(effectiveCapability, 'normal');
  // MegaMek 48fcb2f64 `MoveStep.java:2680-2685`: 1-MP Mek uses MOVE_RUN for
  // GET_UP; Walk-1/Run-2 paying 2 MP exceeds Walk MP and also uses Run.
  const movementType =
    effectiveCapability.runMP === 1 || effectiveCapability.walkMP < standingCost
      ? MovementType.Run
      : MovementType.Walk;
  return { movementType, standingCost, walkMP: effectiveCapability.walkMP };
}

/** The figures and flags of a stand in place's MovementDeclared. */
export interface IStandInPlaceOrder {
  readonly movementType: MovementType;
  readonly mpUsed: number;
  readonly heatGenerated: number;
  readonly options: IMovementDeclaredReserveOptions & {
    readonly standUpAttempt: true;
    readonly standUpSucceeded: boolean;
    readonly standUpMode: 'normal';
    readonly hexesMoved: 0;
  };
}

/**
 * What the MovementDeclared of a stand in place records, from the unit as it
 * lay before the roll. A first failed stand is charged walk heat whatever move
 * it counts as; a passed one, or one tried after a fall, the heat of that move.
 */
export function standInPlaceOrder(
  unit: IUnitGameState,
  capability: IMovementCapability,
  standUpSucceeded: boolean,
): IStandInPlaceOrder {
  const plan = inPlaceStandUpPlan(unit, capability);
  const { movementType, mpUsed } = standInPlaceAfterFall(unit, plan.walkMP, {
    movementType: plan.movementType,
    mpUsed: plan.standingCost,
  });
  const heatType =
    standUpSucceeded || unit.movingOnAfterFall
      ? movementType
      : MovementType.Walk;
  return {
    movementType,
    mpUsed,
    heatGenerated: calculateMovementHeat(heatType, 0, {
      movementMode: capability.movementMode,
      movementHeatProfile: capability.movementHeatProfile,
      partialWingJumpBonus: capability.partialWingJumpBonus,
    }),
    options: {
      standUpAttempt: true,
      standUpSucceeded,
      standUpMode: 'normal' as const,
      hexesMoved: 0,
      ...committedMovementDeclaredReserveOptions({
        pendingConversion: pendingConversionMovementCost(unit),
        pendingAltitudeControl: pendingAltitudeControlMovementCost(unit),
      }),
    },
  };
}
