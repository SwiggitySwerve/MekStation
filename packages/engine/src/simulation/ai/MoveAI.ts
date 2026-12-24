import type {
  IHexGrid,
  IMovementCapability,
  IUnitPosition,
  MovementType,
} from '@/types/gameplay';
import type { IMovementCostContext } from '@/utils/gameplay/movement';

import { itemAt } from '@/utils/indexed';

import type { SeededRandom } from '../core/SeededRandom';
import type { IAIUnitState, IBotBehavior, IMove } from './types';

import {
  enrichScoreContext,
  enumerateMovementCandidateDestinations,
  getValidMoveCandidates,
  type IAIMoveTurnOptions,
} from './MoveAI.movement';
import {
  FACING_VECTORS,
  distanceToEdge,
  edgeVector,
  endingFacingTowardEdge,
  inferMapRadiusFromMoves,
  selectRetreatMove,
} from './MoveAI.retreat';
import {
  scoreDestination,
  scoreFacing,
  type IScoreMoveContext,
} from './MoveAI.scoring';

export type { IAIMoveTurnOptions } from './MoveAI.movement';
export { scoreMove } from './MoveAI.scoring';
export type { IScoreMoveContext } from './MoveAI.scoring';

export class MoveAI {
  constructor(private readonly behavior: IBotBehavior) {}

  getValidMoves(
    grid: IHexGrid,
    position: IUnitPosition,
    movementType: MovementType,
    capability: IMovementCapability,
    movementContext?: IMovementCostContext,
    turnOptions?: IAIMoveTurnOptions,
    currentHeat?: number,
  ): readonly IMove[] {
    return getValidMoveCandidates(
      grid,
      position,
      movementType,
      capability,
      movementContext,
      turnOptions,
      currentHeat,
    );
  }

  selectMove(
    moves: readonly IMove[],
    random: SeededRandom,
    unit?: IAIUnitState,
    ctx?: IScoreMoveContext,
  ): IMove | null {
    if (moves.length === 0) {
      return null;
    }

    if (unit?.isRetreating && unit.retreatTargetEdge) {
      return selectRetreatMove(moves, random, {
        ...unit,
        retreatTargetEdge: unit.retreatTargetEdge,
      });
    }

    if (ctx) {
      const scoringCtx = enrichScoreContext(this.behavior, ctx, moves);
      // The six facings of a hex follow each other, and only the facing part
      // of their score differs.
      let previous: IMove | undefined;
      let destinationScore = 0;

      let bestScore = -Infinity;
      let bestMoves: IMove[] = [];
      for (const move of moves) {
        if (
          move.destination !== previous?.destination ||
          move.movementType !== previous.movementType
        ) {
          destinationScore = scoreDestination(move, scoringCtx);
          previous = move;
        }
        const score = destinationScore + scoreFacing(move, scoringCtx);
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

    const index = random.nextInt(moves.length);
    return itemAt(moves, index);
  }
}

export const __testing__ = {
  FACING_VECTORS,
  distanceToEdge,
  edgeVector,
  endingFacingTowardEdge,
  enumerateMovementCandidateDestinations,
  inferMapRadiusFromMoves,
};
