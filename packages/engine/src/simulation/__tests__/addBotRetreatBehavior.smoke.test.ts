/**
 * Per-change smoke test for add-bot-retreat-behavior.
 *
 * Asserts:
 * - resolveEdge returns the explicit edge for explicit configs
 * - resolveEdge('nearest') picks the closest edge by axial distance
 * - scoreRetreatMove rewards progress toward edge + facing alignment
 * - heatBudgetBeforeSinks drops by 2 when retreating
 * - retreatMovementType prefers Run, falls back to Walk, never Jump
 */

import { describe, it, expect } from '@jest/globals';

import type { IAIUnitState, IBotBehavior } from '@/simulation/ai/types';

import {
  heatBudgetBeforeSinks,
  resolveEdge,
  retreatMovementType,
  scoreRetreatMove,
} from '@/simulation/ai/RetreatAI';
import { Facing, MovementType } from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';

const baseBehavior: IBotBehavior = {
  retreatEdge: 'nearest',
  safeHeatThreshold: 13,
};

const stationaryUnit: IAIUnitState = {
  unitId: 'u1',
  position: { q: 0, r: 0 },
  facing: Facing.North,
  heat: 0,
  weapons: [],
  ammo: {},
  destroyed: false,
  gunnery: 4,
  movementType: MovementType.Stationary,
  hexesMoved: 0,
};

describe('add-bot-retreat-behavior — smoke test', () => {
  describe('resolveEdge (task 3)', () => {
    it('returns the explicit edge for explicit configs', () => {
      expect(
        resolveEdge(
          { ...baseBehavior, retreatEdge: 'north' },
          { q: 0, r: 0 },
          hexagonOf(5),
        ),
      ).toBe('north');
      expect(
        resolveEdge(
          { ...baseBehavior, retreatEdge: 'south' },
          { q: 0, r: 0 },
          hexagonOf(5),
        ),
      ).toBe('south');
    });

    it('returns null when retreatEdge is none', () => {
      expect(
        resolveEdge(
          { ...baseBehavior, retreatEdge: 'none' },
          { q: 0, r: 0 },
          hexagonOf(5),
        ),
      ).toBeNull();
    });

    it("'nearest' picks the closest edge by axial distance", () => {
      // Unit close to the south edge (positive r, the bottom of the board):
      // r=4, mapRadius=5 → dNorth=1, dSouth=9, dEast=5, dWest=5 → south
      // (Unit far from north).
      const result = resolveEdge(baseBehavior, { q: 0, r: 4 }, hexagonOf(5));
      expect(result).toBe('south');
    });

    it('breaks ties in canonical order (south → east → north → west)', () => {
      // Center of map: equidistant from all 4 edges → south wins
      const result = resolveEdge(baseBehavior, { q: 0, r: 0 }, hexagonOf(5));
      expect(result).toBe('south');
    });
  });

  describe('scoreRetreatMove (task 4)', () => {
    it('rewards progress toward the edge by 1000 per hex closer', () => {
      const score = scoreRetreatMove({
        previousDistanceToEdge: 5,
        newDistanceToEdge: 3,
        endingFacingTowardEdge: false,
        isJumpMove: false,
      });
      expect(score).toBe(2000);
    });

    it('adds +200 for facing the retreat edge after the move', () => {
      const score = scoreRetreatMove({
        previousDistanceToEdge: 5,
        newDistanceToEdge: 4,
        endingFacingTowardEdge: true,
        isJumpMove: false,
      });
      expect(score).toBe(1200);
    });

    it('penalizes jump moves by 50', () => {
      const jump = scoreRetreatMove({
        previousDistanceToEdge: 5,
        newDistanceToEdge: 4,
        endingFacingTowardEdge: false,
        isJumpMove: true,
      });
      const run = scoreRetreatMove({
        previousDistanceToEdge: 5,
        newDistanceToEdge: 4,
        endingFacingTowardEdge: false,
        isJumpMove: false,
      });
      expect(jump).toBe(950);
      expect(run).toBe(1000);
    });

    it('returns negative score when move is AWAY from the edge', () => {
      const score = scoreRetreatMove({
        previousDistanceToEdge: 3,
        newDistanceToEdge: 5,
        endingFacingTowardEdge: false,
        isJumpMove: false,
      });
      expect(score).toBe(-2000);
    });
  });

  describe('heatBudgetBeforeSinks (task 6.1)', () => {
    it('adds what the ten default sinks remove', () => {
      expect(heatBudgetBeforeSinks(stationaryUnit, baseBehavior)).toBe(23);
    });

    it('drops the threshold by 2 when retreating', () => {
      const retreating: IAIUnitState = {
        ...stationaryUnit,
        isRetreating: true,
      };
      expect(heatBudgetBeforeSinks(retreating, baseBehavior)).toBe(21);
    });

    it('floors at 0', () => {
      const lowThreshold: IBotBehavior = {
        ...baseBehavior,
        safeHeatThreshold: 1,
      };
      const retreating: IAIUnitState = {
        ...stationaryUnit,
        heatDissipation: -5,
        isRetreating: true,
      };
      expect(heatBudgetBeforeSinks(retreating, lowThreshold)).toBe(0);
    });
  });

  describe('retreatMovementType (task 5)', () => {
    it('returns Run when both Walk and Run are available', () => {
      expect(
        retreatMovementType({ walkAvailable: true, runAvailable: true }),
      ).toBe('run');
    });

    it('falls back to Walk when Run is disabled', () => {
      expect(
        retreatMovementType({ walkAvailable: true, runAvailable: false }),
      ).toBe('walk');
    });

    it('returns stationary when neither Walk nor Run is available', () => {
      expect(
        retreatMovementType({ walkAvailable: false, runAvailable: false }),
      ).toBe('stationary');
    });
  });
});
