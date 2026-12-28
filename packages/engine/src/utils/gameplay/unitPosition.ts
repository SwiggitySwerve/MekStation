/**
 * Unit facing rotation and names.
 */

import { Facing } from '@/types/gameplay';

/**
 * Rotate facing clockwise by N steps (60 degrees each).
 */
export function rotateFacingClockwise(
  facing: Facing,
  steps: number = 1,
): Facing {
  return ((facing + steps) % 6) as Facing;
}

/**
 * Rotate facing counter-clockwise by N steps (60 degrees each).
 */
export function rotateFacingCounterClockwise(
  facing: Facing,
  steps: number = 1,
): Facing {
  return ((((facing - steps) % 6) + 6) % 6) as Facing;
}

const FACING_NAMES: Record<Facing, string> = {
  [Facing.North]: 'North',
  [Facing.Northeast]: 'Northeast',
  [Facing.Southeast]: 'Southeast',
  [Facing.South]: 'South',
  [Facing.Southwest]: 'Southwest',
  [Facing.Northwest]: 'Northwest',
};

/**
 * Get facing name for display.
 */
export function getFacingName(facing: Facing): string {
  return FACING_NAMES[facing];
}
