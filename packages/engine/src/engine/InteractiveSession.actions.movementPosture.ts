import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { IMovementInvalidPayload } from '@/types/gameplay/GameSessionMovementEvents';

import { getHeatMovementPenalty } from '@/constants/heat';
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
import {
  getHullDownEntryCost,
  getMaxMP,
  hullDownSupportDestroyedReason,
  isMekStyleHullDownExitCapability,
} from '@/utils/gameplay/movement';

export function hullDownEntryInvalidDetails(input: {
  readonly unit: IGameSession['currentState']['units'][string];
  readonly movementCapability?: IMovementCapability;
  /** The unit goes somewhere or turns before it goes hull down. */
  readonly movesFirst: boolean;
  readonly movementType: MovementType;
  readonly optionalRules?: readonly string[];
}): string | null {
  const evades = input.movementType === MovementType.Evade;
  if (
    !input.movesFirst &&
    input.movementType !== MovementType.Walk &&
    !evades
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

  const hullDownEntryCost = getHullDownEntryCost(
    input.unit,
    input.movementCapability,
  );
  const heatPenalty = getHeatMovementPenalty(input.unit.heat);
  // An evading unit is running, so it has its running MP.
  const allowedMP = getMaxMP(
    input.movementCapability,
    evades ? MovementType.Evade : MovementType.Walk,
    heatPenalty,
  );
  if (allowedMP < hullDownEntryCost) {
    return heatPenalty > 0
      ? `Needs ${hullDownEntryCost} MP to enter hull-down after heat penalty`
      : `Needs ${hullDownEntryCost} MP to enter hull-down`;
  }

  return null;
}

export function hullDownGoProneInvalidDetails(input: {
  readonly unit: IGameSession['currentState']['units'][string];
  readonly movementCapability?: IMovementCapability;
  readonly movementType: MovementType;
  /** The unit turns where it lies before it is prone. */
  readonly turns: boolean;
}): string | null {
  const { movementType } = input;
  if (
    input.turns
      ? movementType === MovementType.Stationary ||
        movementType === MovementType.Jump
      : movementType !== MovementType.Stationary &&
        movementType !== MovementType.Evade
  ) {
    return input.turns
      ? 'Turning before going prone takes a walk, a run or Evade'
      : 'Go Prone from hull-down is a stationary posture action';
  }
  if (input.unit.prone === true) {
    return 'Unit is already prone';
  }
  if (input.unit.hullDown !== true) {
    return 'Unit must be hull-down before going prone';
  }
  if (
    !input.movementCapability ||
    !isMekStyleHullDownExitCapability(input.movementCapability)
  ) {
    return 'Hull-down go-prone is only available for Mek-style movement';
  }
  return null;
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
