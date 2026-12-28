import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { IMovementInvalidPayload } from '@/types/gameplay/GameSessionMovementEvents';
import type { CommittedMovementValidationResult } from '@/utils/gameplay/movement/commitValidation';

import {
  type IEnvironmentalConditions,
  type IUnitGameState,
} from '@/types/gameplay';
import {
  type Facing,
  MovementType,
  type IHexCoordinate,
  type IMovementCapability,
} from '@/types/gameplay/HexGridInterfaces';
import { DEFAULT_COMPONENT_DAMAGE } from '@/utils/gameplay/componentDamage';
import { createMovementInvalidEvent } from '@/utils/gameplay/gameEvents';
import { appendEvent } from '@/utils/gameplay/gameSession';
import { isGyroDestroyedForType } from '@/utils/gameplay/gyroRules';
import { hexEquals } from '@/utils/gameplay/hexMath';
import {
  hullDownSupportDestroyedReason,
  isMekStyleHullDownExitCapability,
} from '@/utils/gameplay/movement';
import { inPlacePostureGait } from '@/utils/gameplay/movement/postureMove';

export function hullDownEntryInvalidDetails(input: {
  readonly unit: IGameSession['currentState']['units'][string];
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

export function appendInteractiveMovementInvalid(input: {
  readonly session: IGameSession;
  readonly unitId: string;
  readonly from: IHexCoordinate;
  readonly to: IHexCoordinate;
  readonly facing: Facing;
  readonly movementType: MovementType;
  readonly reason: IMovementInvalidPayload['reason'];
  readonly details?: string;
  readonly mpCost?: number;
  readonly heatGenerated?: number;
}): IGameSession {
  return appendEvent(
    input.session,
    createMovementInvalidEvent({
      gameId: input.session.id,
      sequence: input.session.events.length,
      turn: input.session.currentState.turn,
      unitId: input.unitId,
      from: input.from,
      to: input.to,
      facing: input.facing,
      movementType: input.movementType,
      reason: input.reason,
      details: input.details,
      mpCost: input.mpCost,
      heatGenerated: input.heatGenerated,
    }),
  );
}
