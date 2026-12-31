/**
 * Whether the computer leaves alone those who leave it alone: a unit of its own
 * that withdraws neither shoots nor strikes, unless it was attacked on its way
 * or has no way to its edge (MegaMek 48fcb2f64, Princess.java:1842-1862 for the
 * weapons, :3209-3228 for the physical attack).
 */
import type {
  IAttackDeclaredPayload,
  IGameEvent,
  IGameState,
  IHexGrid,
  IMovementCapability,
  IRetreatTriggeredPayload,
  IUnitGameState,
} from '@/types/gameplay';

import { GameEventType, GamePhase, MovementType } from '@/types/gameplay';
import { sizeOfGrid } from '@/utils/gameplay/boardShape';
import { keyToCoord } from '@/utils/gameplay/hexMath';
import { hasReachedEdge } from '@/utils/gameplay/mapEdge';
import { movementCostContextForCapability } from '@/utils/gameplay/movement/costContext';
import { movementModeForPath } from '@/utils/gameplay/movement/mode';
import {
  createPathSearchSpace,
  floodSearchSpace,
} from '@/utils/gameplay/movement/pathfinding';

/** The first turn the unit begins on its way out, or undefined if it stays. */
export function leavesFromTurn(
  events: readonly IGameEvent[],
  unitId: string,
): number | undefined {
  const order = events.find(
    ({ payload, type }) =>
      (type === GameEventType.RetreatTriggered ||
        type === GameEventType.WithdrawalDeclared) &&
      (payload as IRetreatTriggeredPayload).unitId === unitId,
  );
  // One ordered as it moves was crippled before the turn began.
  return order && order.turn + (order.phase === GamePhase.Movement ? 0 : 1);
}

/**
 * Whether the unit was attacked in an earlier turn that it began on its way
 * out. From the end of that turn it fights back for the rest of the battle, and
 * a miss counts too (Princess.java:4160-4190, WeaponHandler.java:2018).
 */
function wasAttackedOnTheWay(
  events: readonly IGameEvent[],
  unitId: string,
  now: number,
): boolean {
  const from = leavesFromTurn(events, unitId);
  if (from === undefined) return false;
  return events.some(
    ({ payload, turn, type }) =>
      turn >= from &&
      turn < now &&
      (type === GameEventType.AttackDeclared ||
        type === GameEventType.PhysicalAttackDeclared) &&
      (payload as IAttackDeclaredPayload).targetId === unitId,
  );
}

/** Whether ground the unit can cross joins its hex to its edge. */
function hasWayOut(
  { position, retreatTargetEdge }: IUnitGameState,
  grid: IHexGrid,
  capability: IMovementCapability | undefined,
): boolean {
  if (!retreatTargetEdge || capability?.jumpMP) return true;
  const size = sizeOfGrid(grid);
  if (hasReachedEdge(position, retreatTargetEdge, size)) return true;
  const open = floodSearchSpace(
    createPathSearchSpace(
      grid,
      position,
      movementModeForPath(MovementType.Walk, capability),
      capability
        ? movementCostContextForCapability(MovementType.Walk, capability)
        : {},
    ),
    Infinity,
  );
  return [...open.keys()].some((key) =>
    hasReachedEdge(keyToCoord(key), retreatTargetEdge, size),
  );
}

export interface IHoldFireBattle {
  readonly events: readonly IGameEvent[];
  readonly currentState: IGameState;
  /** The board without the units on it. */
  readonly grid?: IHexGrid;
  readonly movementByUnit?: ReadonlyMap<string, IMovementCapability>;
}

export function holdsFireToLeave(
  { currentState, events, grid, movementByUnit }: IHoldFireBattle,
  unitId: string,
): boolean {
  const unit = currentState.units[unitId];
  if (!unit || !(unit.isRetreating || unit.isWithdrawing)) return false;
  return (
    !wasAttackedOnTheWay(events, unitId, currentState.turn) &&
    (!grid || hasWayOut(unit, grid, movementByUnit?.get(unitId)))
  );
}
