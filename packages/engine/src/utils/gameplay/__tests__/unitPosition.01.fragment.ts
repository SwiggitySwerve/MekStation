/**
 * Unit Position Tests
 *
 * Tests for unit position management utilities.
 */

import { Facing } from '@/types/gameplay';

import { oppositeFacing } from '../movement/backwardMove';
import { shortestRotation } from '../movement/groundTurnPricing';
import {
  rotateFacingClockwise,
  rotateFacingCounterClockwise,
} from '../unitPosition';

// =============================================================================
// Facing Operations Tests
// =============================================================================

describe('rotateFacingClockwise', () => {
  it('should rotate one step clockwise by default', () => {
    expect(rotateFacingClockwise(Facing.North)).toBe(Facing.Northeast);
    expect(rotateFacingClockwise(Facing.Northeast)).toBe(Facing.Southeast);
    expect(rotateFacingClockwise(Facing.Southeast)).toBe(Facing.South);
    expect(rotateFacingClockwise(Facing.South)).toBe(Facing.Southwest);
    expect(rotateFacingClockwise(Facing.Southwest)).toBe(Facing.Northwest);
    expect(rotateFacingClockwise(Facing.Northwest)).toBe(Facing.North);
  });

  it('should rotate multiple steps clockwise', () => {
    expect(rotateFacingClockwise(Facing.North, 2)).toBe(Facing.Southeast);
    expect(rotateFacingClockwise(Facing.North, 3)).toBe(Facing.South);
    expect(rotateFacingClockwise(Facing.North, 6)).toBe(Facing.North);
  });

  it('should handle zero steps', () => {
    expect(rotateFacingClockwise(Facing.Northeast, 0)).toBe(Facing.Northeast);
  });

  it('should handle more than 6 steps', () => {
    expect(rotateFacingClockwise(Facing.North, 7)).toBe(Facing.Northeast);
    expect(rotateFacingClockwise(Facing.North, 12)).toBe(Facing.North);
  });
});

describe('rotateFacingCounterClockwise', () => {
  it('should rotate one step counter-clockwise by default', () => {
    expect(rotateFacingCounterClockwise(Facing.North)).toBe(Facing.Northwest);
    expect(rotateFacingCounterClockwise(Facing.Northeast)).toBe(Facing.North);
    expect(rotateFacingCounterClockwise(Facing.Southeast)).toBe(
      Facing.Northeast,
    );
    expect(rotateFacingCounterClockwise(Facing.South)).toBe(Facing.Southeast);
    expect(rotateFacingCounterClockwise(Facing.Southwest)).toBe(Facing.South);
    expect(rotateFacingCounterClockwise(Facing.Northwest)).toBe(
      Facing.Southwest,
    );
  });

  it('should rotate multiple steps counter-clockwise', () => {
    expect(rotateFacingCounterClockwise(Facing.North, 2)).toBe(
      Facing.Southwest,
    );
    expect(rotateFacingCounterClockwise(Facing.North, 3)).toBe(Facing.South);
  });

  it('should handle zero steps', () => {
    expect(rotateFacingCounterClockwise(Facing.South, 0)).toBe(Facing.South);
  });

  it('should handle more than 6 steps', () => {
    expect(rotateFacingCounterClockwise(Facing.North, 7)).toBe(
      Facing.Northwest,
    );
  });
});

describe('oppositeFacing', () => {
  it('should return opposite facing', () => {
    expect(oppositeFacing(Facing.North)).toBe(Facing.South);
    expect(oppositeFacing(Facing.South)).toBe(Facing.North);
    expect(oppositeFacing(Facing.Northeast)).toBe(Facing.Southwest);
    expect(oppositeFacing(Facing.Southwest)).toBe(Facing.Northeast);
    expect(oppositeFacing(Facing.Southeast)).toBe(Facing.Northwest);
    expect(oppositeFacing(Facing.Northwest)).toBe(Facing.Southeast);
  });

  it('should be symmetric', () => {
    for (let f = 0; f < 6; f++) {
      const facing = f as Facing;
      expect(oppositeFacing(oppositeFacing(facing))).toBe(facing);
    }
  });
});

describe('shortestRotation() size', () => {
  it('should return 0 for same facing', () => {
    expect(Math.abs(shortestRotation(Facing.North, Facing.North))).toBe(0);
    expect(Math.abs(shortestRotation(Facing.South, Facing.South))).toBe(0);
  });

  it('should return 1 for adjacent facings', () => {
    expect(Math.abs(shortestRotation(Facing.North, Facing.Northeast))).toBe(1);
    expect(Math.abs(shortestRotation(Facing.North, Facing.Northwest))).toBe(1);
  });

  it('should return 2 for two steps apart', () => {
    expect(Math.abs(shortestRotation(Facing.North, Facing.Southeast))).toBe(2);
    expect(Math.abs(shortestRotation(Facing.North, Facing.Southwest))).toBe(2);
  });

  it('should return 3 for opposite facings', () => {
    expect(Math.abs(shortestRotation(Facing.North, Facing.South))).toBe(3);
    expect(Math.abs(shortestRotation(Facing.Northeast, Facing.Southwest))).toBe(
      3,
    );
  });

  it('should be symmetric', () => {
    for (let f1 = 0; f1 < 6; f1++) {
      for (let f2 = 0; f2 < 6; f2++) {
        expect(Math.abs(shortestRotation(f1 as Facing, f2 as Facing))).toBe(
          Math.abs(shortestRotation(f2 as Facing, f1 as Facing)),
        );
      }
    }
  });
});

describe('shortestRotation() direction', () => {
  it('should return 0 for same facing', () => {
    expect(Math.sign(shortestRotation(Facing.North, Facing.North))).toBe(0);
  });

  it('should return 1 for clockwise rotation', () => {
    expect(Math.sign(shortestRotation(Facing.North, Facing.Northeast))).toBe(1);
    expect(Math.sign(shortestRotation(Facing.North, Facing.Southeast))).toBe(1);
  });

  it('should return -1 for counter-clockwise rotation', () => {
    expect(Math.sign(shortestRotation(Facing.North, Facing.Northwest))).toBe(
      -1,
    );
    expect(Math.sign(shortestRotation(Facing.North, Facing.Southwest))).toBe(
      -1,
    );
  });

  it('should prefer clockwise for opposite facing', () => {
    // When equal, clockwise should be preferred (returns 1)
    expect(Math.sign(shortestRotation(Facing.North, Facing.South))).toBe(1);
  });
});
