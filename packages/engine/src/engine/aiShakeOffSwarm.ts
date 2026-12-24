/**
 * The computer's order for a swarmed vehicle: shake the squad off, on its
 * chosen drive when that fits in cruise MP, else where it stands.
 */

import type { IMovementEvent } from '@/simulation/ai/AIPlayerEvents';
import type { IGameSession, IHexCoordinate } from '@/types/gameplay';
import type { DiceRoller } from '@/utils/gameplay/diceTypes';

import { type Facing, LockState, MovementType } from '@/types/gameplay';
import {
  shakeOffSwarmBlockedReason,
  shakeOffSwarmMoveBlockedReason,
} from '@/utils/gameplay/battlearmor/swarmShakeOff';
import { lockMovement } from '@/utils/gameplay/gameSession';

import {
  declaredAIMovementPath,
  planAuthoritativeAIMovement,
  type IAIMovementTurn,
} from './aiMovementPlanning';
import { applyInteractiveSessionMovement } from './InteractiveSession.actions.movement';

export interface IAIShakeOffOrder {
  readonly to: IHexCoordinate;
  readonly facing: Facing;
  readonly path?: readonly IHexCoordinate[];
}

/**
 * The move that carries the order, declared at flank speed; null when the
 * unit cannot give it. `moveEvent` is the move the computer would make.
 */
export function chooseAIShakeOffOrder(
  turn: IAIMovementTurn,
  moveEvent: IMovementEvent | null,
): IAIShakeOffOrder | null {
  const { unit, capability } = turn;
  if (shakeOffSwarmBlockedReason(unit, capability) !== null) return null;
  const inPlace = { to: unit.position, facing: unit.facing };
  if (!moveEvent || moveEvent.payload.backward) return inPlace;
  const validation = planAuthoritativeAIMovement({ ...turn, moveEvent });
  return validation.valid &&
    shakeOffSwarmMoveBlockedReason(
      unit,
      capability,
      MovementType.Run,
      validation.mpCost,
    ) === null
    ? {
        to: moveEvent.payload.to,
        facing: moveEvent.payload.facing as Facing,
        path: declaredAIMovementPath({ ...turn, moveEvent }, validation),
      }
    : inPlace;
}

/** Declare the computer's shake-off as a player's order is declared. */
export function executeAIShakeOff(
  turn: IAIMovementTurn,
  { to, facing, path }: IAIShakeOffOrder,
  diceRoller: DiceRoller | undefined,
): IGameSession {
  const { session, grid, unitId, capability, movementByUnit } = turn;
  const moved = applyInteractiveSessionMovement({
    session,
    grid,
    // The map holds MP before the battle's damage, which the order applies.
    movementByUnit: movementByUnit?.has(unitId)
      ? movementByUnit
      : new Map(movementByUnit).set(unitId, capability),
    unitId,
    to,
    facing,
    movementType: MovementType.Run,
    path,
    shakeOffSwarm: true,
    diceRoller,
  });
  // A refused order still ends the computer's move; a fall may not.
  const after = moved.currentState.units[unitId];
  return after?.lockState === LockState.Locked || after?.movingOnAfterFall
    ? moved
    : lockMovement(moved, unitId);
}
