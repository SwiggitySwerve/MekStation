import type { IHexCoordinate } from '@/types/gameplay';
import type { IBoardSize } from '@/utils/gameplay/boardShape';

import {
  AXIAL_DIRECTION_DELTAS,
  type Facing,
  MovementType,
} from '@/types/gameplay';
import { itemAt } from '@/utils/indexed';

import type { SeededRandom } from '../core/SeededRandom';
import type { IAIUnitState, IMove } from './types';

import {
  distanceToEdge,
  type LockedRetreatEdge,
  scoreRetreatMove,
} from './RetreatAI';

export function edgeVector(edge: LockedRetreatEdge): IHexCoordinate {
  switch (edge) {
    case 'north':
      return { q: 0, r: -1 };
    case 'south':
      return { q: 0, r: 1 };
    case 'east':
      return { q: 1, r: 0 };
    case 'west':
      return { q: -1, r: 0 };
  }
}

export function endingFacingTowardEdge(
  endingFacing: Facing,
  edge: LockedRetreatEdge,
): boolean {
  const facingVec = AXIAL_DIRECTION_DELTAS[endingFacing];
  const edgeVec = edgeVector(edge);
  return facingVec.q * edgeVec.q + facingVec.r * edgeVec.r >= 1;
}

export function selectRetreatMove(
  moves: readonly IMove[],
  random: SeededRandom,
  size: IBoardSize,
  unit: IAIUnitState & { readonly retreatTargetEdge: LockedRetreatEdge },
): IMove {
  const edge = unit.retreatTargetEdge;
  const previousDistance = distanceToEdge(unit.position, edge, size);

  let bestScore = -Infinity;
  let bestMoves: IMove[] = [];
  for (const move of moves) {
    const newDistance = distanceToEdge(move.destination, edge, size);
    const progress = scoreRetreatMove({
      previousDistanceToEdge: previousDistance,
      newDistanceToEdge: newDistance,
      endingFacingTowardEdge: endingFacingTowardEdge(move.facing, edge),
      isJumpMove: move.movementType === MovementType.Jump,
    });
    const score = progress - (move.wayCost ?? 0);
    if (score > bestScore) {
      bestScore = score;
      bestMoves = [move];
    } else if (score === bestScore) {
      bestMoves.push(move);
    }
  }

  const idx = random.nextInt(bestMoves.length);
  return itemAt(bestMoves, idx);
}
