/**
 * Hex geometry and movement limits shared by the independent movement oracles.
 * Like them, it imports no production pathfinding, pricing, turn or mode
 * functions.
 */

import type {
  Facing,
  IHexCoordinate,
  IMovementCapability,
} from '@/types/gameplay';

import { AXIAL_DIRECTION_DELTAS, MovementType } from '@/types/gameplay';

export function coordKey(coord: IHexCoordinate): string {
  return `${coord.q},${coord.r}`;
}

export function axialDistance(a: IHexCoordinate, b: IHexCoordinate): number {
  const dq = Math.abs(a.q - b.q);
  const dr = Math.abs(a.r - b.r);
  const ds = Math.abs(a.q + a.r - b.q - b.r);
  return Math.max(dq, dr, ds);
}

export function facingDeltaCost(from: Facing, to: Facing): number {
  const diff = Math.abs(from - to);
  return Math.min(diff, 6 - diff);
}

export function directionBetween(
  from: IHexCoordinate,
  to: IHexCoordinate,
): Facing {
  const dq = to.q - from.q;
  const dr = to.r - from.r;
  for (let i = 0; i < AXIAL_DIRECTION_DELTAS.length; i++) {
    const delta = AXIAL_DIRECTION_DELTAS[i];
    if (delta.q === dq && delta.r === dr) {
      return i as Facing;
    }
  }
  throw new Error(
    `Non-adjacent step (${from.q},${from.r}) -> (${to.q},${to.r})`,
  );
}

export function maxMpForMode(
  capability: IMovementCapability,
  movementType: MovementType,
): number {
  switch (movementType) {
    case MovementType.Stationary:
      return 0;
    case MovementType.Walk:
      return capability.walkMP;
    case MovementType.Run:
    case MovementType.Evade:
      return capability.runMP;
    case MovementType.Sprint:
      return capability.sprintMP ?? capability.walkMP * 2;
    case MovementType.Jump:
      return capability.jumpMP;
  }
}
