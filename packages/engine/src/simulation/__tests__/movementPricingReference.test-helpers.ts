import type {
  Facing,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  IUnitPosition,
} from '@/types/gameplay';

import { getHeatMovementPenalty } from '@/constants/heat';
import { MovementType } from '@/types/gameplay';
import { isInBounds, isOccupied } from '@/utils/gameplay/hexGrid';
import { coordToKey, hexDistance, hexNeighbor } from '@/utils/gameplay/hexMath';
import {
  calculateMovementHeat,
  findPath,
  getHexMovementCost,
  getMaxMP,
  movementModeForPath,
  type IMovementCostContext,
} from '@/utils/gameplay/movement';
import { referenceGroundPathMpCost } from '@/utils/gameplay/movement/__tests__/groundPathPricingReference.test-helpers';
import { calculateGroundPathTurningMpCost } from '@/utils/gameplay/movement/eventPath';

import type { IAIMoveTurnOptions } from '../ai/MoveAI';
import type { IMove } from '../ai/types';

/**
 * Cheapest price of every hex and facing for a unit that has just stood up:
 * it turns freely before its first hex (GetUpStep.java:63, MoveStep.java:575).
 * A plain search over hex and facing, sharing only the hex prices.
 */
function pricesAfterStanding(
  grid: IHexGrid,
  start: IHexCoordinate,
  limit: number,
  mode: 'run' | 'walk',
  context: IMovementCostContext | undefined,
): ReadonlyMap<string, number> {
  const best = new Map<string, number>();
  let open = [0, 1, 2, 3, 4, 5].map((facing) => ({ at: start, facing, mp: 0 }));
  while (open.length > 0) {
    const next: typeof open = [];
    for (const { at, facing, mp } of open) {
      const key = `${coordToKey(at)}:${facing}`;
      if (mp > limit || mp >= (best.get(key) ?? Infinity)) continue;
      best.set(key, mp);
      for (const turn of [1, 5]) {
        next.push({ at, facing: (facing + turn) % 6, mp: mp + 1 });
      }
      const ahead = hexNeighbor(at, facing as Facing);
      if (!isInBounds(grid, ahead) || isOccupied(grid, ahead)) continue;
      const step = getHexMovementCost(grid, ahead, mode, at, context);
      next.push({ at: ahead, facing, mp: mp + step });
    }
    open = next;
  }
  return best;
}

/**
 * Frozen MoveAI candidate loop at 28625ed54, kept only as an equivalence
 * oracle, plus what a unit pays to stand up and what heat takes from its
 * movement, which that loop left out.
 */
export function referenceMoveCandidates(
  grid: IHexGrid,
  position: IUnitPosition,
  movementType: MovementType,
  capability: IMovementCapability,
  movementContext?: IMovementCostContext,
  { standingCost = 0, startsAfterStanding = false }: IAIMoveTurnOptions = {},
  currentHeat = 0,
): readonly IMove[] {
  const maxMP = getMaxMP(
    capability,
    movementType,
    getHeatMovementPenalty(currentHeat),
  );
  const moves: IMove[] = [];
  const groundMode =
    movementModeForPath(movementType) === 'run' ? 'run' : 'walk';

  const stood =
    startsAfterStanding && movementType !== MovementType.Jump
      ? pricesAfterStanding(
          grid,
          position.coord,
          maxMP - standingCost,
          groundMode,
          movementContext,
        )
      : undefined;

  for (let dq = -maxMP; dq <= maxMP; dq++) {
    for (let dr = -maxMP; dr <= maxMP; dr++) {
      const destination = {
        q: position.coord.q + dq,
        r: position.coord.r + dr,
      };
      if (!isInBounds(grid, destination)) continue;
      const distance = hexDistance(position.coord, destination);
      if (distance > 0 && isOccupied(grid, destination)) continue;
      const path =
        movementType !== MovementType.Jump && distance > 0
          ? findPath({
              grid,
              start: position.coord,
              end: destination,
              maxCost: Infinity,
              movementType: groundMode,
              context: movementContext,
            })
          : null;
      if (movementType !== MovementType.Jump && distance > 0 && !path) continue;

      for (let facing = 0; facing < 6; facing++) {
        const typedFacing = facing as Facing;
        const mpCost = stood
          ? standingCost +
            (stood.get(`${coordToKey(destination)}:${facing}`) ?? Infinity)
          : distance === 0
            ? calculateGroundPathTurningMpCost({
                path: [position.coord],
                fromFacing: position.facing,
                toFacing: typedFacing,
              })
            : movementType === MovementType.Jump
              ? distance
              : path
                ? referenceGroundPathMpCost(
                    grid,
                    path,
                    groundMode,
                    position.facing,
                    typedFacing,
                    movementContext,
                  )
                : Infinity;
        if (mpCost > maxMP) continue;
        moves.push({
          destination,
          facing: typedFacing,
          movementType,
          mpCost,
          heatGenerated: calculateMovementHeat(movementType, distance, {
            movementMode: capability.movementMode,
            movementHeatProfile: capability.movementHeatProfile,
            partialWingJumpBonus: capability.partialWingJumpBonus,
          }),
        });
      }
    }
  }
  return moves;
}
