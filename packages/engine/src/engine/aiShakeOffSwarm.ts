/**
 * The computer's order for a swarmed vehicle. MegaMek's bot (Princess) has no
 * rule for shaking infantry off, so this is our own judgment: try while the
 * riders can still hurt the vehicle and the roll can succeed. A failed roll
 * costs nothing, so the only risk is the drive's: it carries the order when it
 * fits in cruise MP and owes no skid or sideslip roll, else the vehicle stays
 * where it is.
 */

import type { IMovementEvent } from '@/simulation/ai/AIPlayerEvents';
import type {
  ICombatLog,
  IGameSession,
  IHexCoordinate,
} from '@/types/gameplay';
import type { DiceRoller } from '@/utils/gameplay/diceTypes';

import { type Facing, LockState, MovementType } from '@/types/gameplay';
import {
  shakeOffSwarmBlockedReason,
  shakeOffSwarmMoveBlockedReason,
  worthShakingOff,
} from '@/utils/gameplay/battlearmor/swarmShakeOff';
import { lockMovement } from '@/utils/gameplay/gameSession';
import { planInteractiveMovement } from '@/utils/gameplay/movement/interactiveMovementCheckPlan';

import {
  declaredAIMovementPath,
  planAuthoritativeAIMovement,
  type IAIMovementTurn,
} from './aiMovementPlanning';
import { applyInteractiveSessionMovement } from './InteractiveSession.actions.movement';

/** The part of a computer's turn the choice reads; the simulator has no more. */
type IShakeOffTurn = Pick<
  IAIMovementTurn,
  'capability' | 'grid' | 'unit' | 'unitId'
> & { readonly session: ICombatLog };

export interface IAIShakeOffOrder {
  readonly to: IHexCoordinate;
  readonly facing: Facing;
  readonly path?: readonly IHexCoordinate[];
}

/** Whether the drive would owe the driver a skid or sideslip roll. */
function risksControl(
  { session, grid, unit, unitId, capability }: IShakeOffTurn,
  { to, facing, path }: IAIShakeOffOrder,
  mpUsed: number,
): boolean {
  return planInteractiveMovement(
    session,
    {
      grid,
      capability,
      mover: unit,
      fromFacing: unit.facing,
      declared: {
        unitId,
        from: unit.position,
        to,
        facing,
        movementType: MovementType.Run,
        path,
        mpUsed,
        heatGenerated: 0,
      },
    },
    session.events.length,
  ).terrainChecks.some(({ control }) => control !== undefined);
}

/**
 * The move that carries the order, declared at flank speed; null when the
 * unit cannot give it or has no reason to. `moveEvent` is the move the
 * computer would make.
 */
export function chooseAIShakeOffOrder(
  turn: IShakeOffTurn,
  moveEvent: IMovementEvent | null,
): IAIShakeOffOrder | null {
  const { unit, capability } = turn;
  if (shakeOffSwarmBlockedReason(unit, capability) !== null) return null;
  if (!worthShakingOff(turn.session, turn)) return null;
  const inPlace = { to: unit.position, facing: unit.facing };
  if (!moveEvent || moveEvent.payload.backward) return inPlace;
  const validation = planAuthoritativeAIMovement({ ...turn, moveEvent });
  if (
    !validation.valid ||
    shakeOffSwarmMoveBlockedReason(
      unit,
      capability,
      MovementType.Run,
      validation.mpCost,
    ) !== null
  ) {
    return inPlace;
  }
  const drive = {
    to: moveEvent.payload.to,
    facing: moveEvent.payload.facing as Facing,
    path: declaredAIMovementPath({ ...turn, moveEvent }, validation),
  };
  return risksControl(turn, drive, validation.mpCost) ? inPlace : drive;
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
  // A refused order, or a sideslip that leaves MP, still ends the computer's
  // move.
  return moved.currentState.units[unitId]?.lockState === LockState.Locked
    ? moved
    : lockMovement(moved, unitId);
}
