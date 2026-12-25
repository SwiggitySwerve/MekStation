/**
 * Unit facing rotation and names.
 */

import { HEX6_LABELS } from '@/lib/battle-session/facingRules';
import { Facing } from '@/types/gameplay';

// =============================================================================
// Facing Operations
// =============================================================================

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

// =============================================================================
// Facing Names
// =============================================================================

/**
 * Get facing name for display.
 */
export function getFacingName(facing: Facing): string {
  const names: Record<Facing, string> = {
    [Facing.North]: 'North',
    [Facing.Northeast]: 'Northeast',
    [Facing.Southeast]: 'Southeast',
    [Facing.South]: 'South',
    [Facing.Southwest]: 'Southwest',
    [Facing.Northwest]: 'Northwest',
  };
  return names[facing];
}

/**
 * Get facing abbreviation for compact display.
 */
export function getFacingAbbreviation(facing: Facing): string {
  return HEX6_LABELS[facing];
}
