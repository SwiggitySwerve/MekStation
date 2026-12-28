import { Facing } from '@/types/gameplay';

import { oppositeFacing } from '../movement/backwardMove';
import { shortestRotation } from '../movement/groundTurnPricing';
import {
  rotateFacingClockwise,
  rotateFacingCounterClockwise,
} from '../unitPosition';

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
});

describe('shortestRotation()', () => {
  // Signed steps; a three-step tie turns clockwise.
  it.each([
    [Facing.North, Facing.North, 0],
    [Facing.South, Facing.South, 0],
    [Facing.North, Facing.Northeast, 1],
    [Facing.North, Facing.Northwest, -1],
    [Facing.North, Facing.Southeast, 2],
    [Facing.North, Facing.Southwest, -2],
    [Facing.North, Facing.South, 3],
    [Facing.Northeast, Facing.Southwest, 3],
  ])('should turn from %s to %s by %i', (from, to, steps) => {
    expect(shortestRotation(from, to)).toBe(steps);
  });

  it('should be symmetric in size', () => {
    for (let f1 = 0; f1 < 6; f1++) {
      for (let f2 = 0; f2 < 6; f2++) {
        expect(Math.abs(shortestRotation(f1 as Facing, f2 as Facing))).toBe(
          Math.abs(shortestRotation(f2 as Facing, f1 as Facing)),
        );
      }
    }
  });
});
