/**
 * The battle's rules for a hull down, and for a drop or hull down ordered where
 * a 'Mech stands. The battle, the command buttons and the movement composer all
 * ask them.
 */
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';

import {
  type IEnvironmentalConditions,
  type IUnitGameState,
} from '@/types/gameplay';
import {
  type Facing,
  MovementType,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
} from '@/types/gameplay/HexGridInterfaces';

import { DEFAULT_COMPONENT_DAMAGE } from '../componentDamage';
import { canUnitGoProne } from '../gameSessionProne';
import { isGyroDestroyedForType } from '../gyroRules';
import { hexEquals } from '../hexMath';
import {
  type CommittedMovementValidationResult,
  validateCommittedMovement,
} from './commitValidation';
import {
  getGoProneMpCost,
  hullDownSupportDestroyedReason,
  isMekStyleHullDownExitCapability,
} from './hullDownExit';
import { inPlacePostureGait } from './postureMove';
import { hasPendingStandaloneStandUp } from './standaloneStandUp';

export function hullDownEntryInvalidDetails(input: {
  readonly unit: IUnitGameState;
  readonly movementCapability?: IMovementCapability;
  /** The unit goes somewhere or turns before it goes hull down. */
  readonly movesFirst: boolean;
  readonly movementType: MovementType;
  /** The walk or run the MP of the turn makes of a hull down in place. */
  readonly gait?: MovementType;
  readonly optionalRules?: readonly string[];
}): string | null {
  if (
    !input.movesFirst &&
    input.movementType !== MovementType.Evade &&
    input.movementType !== input.gait
  ) {
    return 'Enter hull-down is a same-hex walk posture action';
  }
  if (input.unit.hullDown === true) {
    return 'Unit is already hull-down';
  }
  if (
    !input.movementCapability ||
    !isMekStyleHullDownExitCapability(input.movementCapability)
  ) {
    return 'Hull-down entry is only available for Mek-style movement';
  }
  if (
    isGyroDestroyedForType(
      input.unit.componentDamage ?? DEFAULT_COMPONENT_DAMAGE,
      input.unit.gyroType,
      { optionalRules: input.optionalRules },
    )
  ) {
    return 'Cannot enter hull-down with a destroyed gyro';
  }

  const destroyedSupportReason = hullDownSupportDestroyedReason(
    input.unit,
    input.movementCapability,
  );
  if (destroyedSupportReason) {
    return destroyedSupportReason;
  }

  return null;
}

/**
 * The gait to record for a drop or hull down ordered where a 'Mech stands. A
 * walk order stands for either: it is priced with the run MP, and the MP of the
 * whole turn says which it was (MoveStep.java:2460-2540).
 */
export function orderedPostureGait(
  input: {
    readonly movementType: MovementType;
    readonly to: IHexCoordinate;
    readonly facing: Facing;
    readonly hullDownEntryAttempt?: boolean;
    readonly goProneAttempt?: boolean;
  },
  unit: IUnitGameState,
  capability: IMovementCapability | undefined,
  price: (movementType: MovementType) => CommittedMovementValidationResult,
  conditions?: IEnvironmentalConditions,
): MovementType {
  if (
    !capability ||
    !(input.hullDownEntryAttempt || input.goProneAttempt) ||
    input.movementType !== MovementType.Walk ||
    unit.hullDown ||
    input.facing !== unit.facing ||
    !hexEquals(unit.position, input.to)
  ) {
    return input.movementType;
  }
  const asRun = price(MovementType.Run);
  if (asRun.valid) {
    return inPlacePostureGait(unit, capability, asRun.mpCost, conditions);
  }
  // Refused either way, the order gives the run's reason.
  return price(MovementType.Walk).valid ? MovementType.Walk : MovementType.Run;
}

/**
 * The move a button gives for the order: a walk, which stands for the gait the
 * MP of the turn makes it, or none for the free drop out of hull down.
 */
export function inPlaceOrderType(
  unit: Pick<IUnitGameState, 'hullDown'>,
  order: 'hullDown' | 'goProne',
): MovementType {
  return order === 'goProne' && getGoProneMpCost(unit) === 0
    ? MovementType.Stationary
    : MovementType.Walk;
}

/** The move the battle would record for the order, or why it refuses it. */
export type PostureInPlaceAnswer =
  | { readonly movementType: MovementType; readonly refusal?: never }
  | { readonly refusal: string; readonly movementType?: never };

/**
 * What the battle answers a drop or hull down ordered where the unit is, as
 * `applyInteractiveSessionMovement` decides it, without making the move.
 */
export function postureInPlaceAnswer({
  session,
  grid,
  unitId,
  capability,
  order,
  movementType,
}: {
  readonly session: IGameSession;
  readonly grid: IHexGrid;
  readonly unitId: string;
  /** The unit's capability now, after damage. */
  readonly capability: IMovementCapability;
  readonly order: 'hullDown' | 'goProne';
  /** Defaults to what the button gives. */
  readonly movementType?: MovementType;
}): PostureInPlaceAnswer {
  const unit = session.currentState.units[unitId];
  if (!unit) return { refusal: 'No unit' };
  if (order === 'goProne' && !unit.prone && !canUnitGoProne(unit)) {
    return { refusal: "Only a 'Mech that is free to move may go prone" };
  }
  const { environmentalConditions, optionalRules } = session.config;
  const ordered = {
    movementType: movementType ?? inPlaceOrderType(unit, order),
    to: unit.position,
    facing: unit.facing,
    hullDownEntryAttempt: order === 'hullDown',
    goProneAttempt: order === 'goProne',
  };
  const hasJustStood = hasPendingStandaloneStandUp(session, unitId);
  const price = (priced: MovementType) =>
    validateCommittedMovement({
      ...ordered,
      grid,
      unit,
      movementType: priced,
      capability,
      hasJustStood,
      environmentalConditions,
      optionalRules,
    });
  const gait = orderedPostureGait(
    ordered,
    unit,
    capability,
    price,
    environmentalConditions,
  );
  const validation = price(gait);
  if (!validation.valid) return { refusal: validation.details };
  if (order === 'hullDown') {
    const refusal = hullDownEntryInvalidDetails({
      unit,
      movementCapability: capability,
      movesFirst: false,
      movementType: gait,
      gait: inPlacePostureGait(
        unit,
        capability,
        validation.mpCost,
        environmentalConditions,
      ),
      optionalRules,
    });
    if (refusal) return { refusal };
  }
  return { movementType: gait };
}

/** Why the battle refuses each order where the unit is; unset when it takes it. */
export function postureRefusalsInPlace(
  input: Omit<
    Parameters<typeof postureInPlaceAnswer>[0],
    'order' | 'movementType'
  >,
): { readonly hullDown?: string; readonly goProne?: string } {
  return {
    hullDown: postureInPlaceAnswer({ ...input, order: 'hullDown' }).refusal,
    goProne: postureInPlaceAnswer({ ...input, order: 'goProne' }).refusal,
  };
}
