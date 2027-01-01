import { Facing, MovementType } from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';

import { MoveAI } from '../ai/MoveAI';
import { DEFAULT_BEHAVIOR, type IMove } from '../ai/types';
import { SeededRandom } from '../core/SeededRandom';

describe('MoveAI', () => {
  describe('selectMove', () => {
    it('should return null when no moves available', () => {
      const moveAI = new MoveAI(DEFAULT_BEHAVIOR);
      const random = new SeededRandom(12345);

      const selected = moveAI.selectMove([], random, hexagonOf(8));

      expect(selected).toBeNull();
    });

    it('should be deterministic with same seed', () => {
      const moveAI = new MoveAI(DEFAULT_BEHAVIOR);

      const moves: IMove[] = [
        {
          destination: { q: 1, r: 0 },
          facing: Facing.North,
          movementType: MovementType.Walk,
          mpCost: 1,
          heatGenerated: 1,
        },
        {
          destination: { q: 0, r: 1 },
          facing: Facing.South,
          movementType: MovementType.Walk,
          mpCost: 1,
          heatGenerated: 1,
        },
        {
          destination: { q: -1, r: 0 },
          facing: Facing.Southeast,
          movementType: MovementType.Walk,
          mpCost: 1,
          heatGenerated: 1,
        },
        {
          destination: { q: 0, r: -1 },
          facing: Facing.Southwest,
          movementType: MovementType.Walk,
          mpCost: 1,
          heatGenerated: 1,
        },
        {
          destination: { q: 1, r: -1 },
          facing: Facing.Northeast,
          movementType: MovementType.Walk,
          mpCost: 1,
          heatGenerated: 1,
        },
      ];

      const random1 = new SeededRandom(54321);
      const random2 = new SeededRandom(54321);

      const selected1 = moveAI.selectMove(moves, random1, hexagonOf(8));
      const selected2 = moveAI.selectMove(moves, random2, hexagonOf(8));

      expect(selected1).toEqual(selected2);
    });

    it('should produce different results with different seeds', () => {
      const moveAI = new MoveAI(DEFAULT_BEHAVIOR);

      const moves: IMove[] = Array.from({ length: 20 }, (_, i) => ({
        destination: { q: i, r: 0 },
        facing: Facing.North,
        movementType: MovementType.Walk,
        mpCost: 1,
        heatGenerated: 1,
      }));

      const results = new Set<number>();
      for (let seed = 0; seed < 100; seed++) {
        const random = new SeededRandom(seed);
        const selected = moveAI.selectMove(moves, random, hexagonOf(8));
        if (selected) {
          results.add(selected.destination.q);
        }
      }

      expect(results.size).toBeGreaterThan(5);
    });

    it('should return single move when only one option', () => {
      const moveAI = new MoveAI(DEFAULT_BEHAVIOR);
      const random = new SeededRandom(12345);

      const moves: IMove[] = [
        {
          destination: { q: 1, r: 0 },
          facing: Facing.North,
          movementType: MovementType.Walk,
          mpCost: 1,
          heatGenerated: 1,
        },
      ];

      const selected = moveAI.selectMove(moves, random, hexagonOf(8));

      expect(selected).toEqual(moves[0]);
    });
  });
});
