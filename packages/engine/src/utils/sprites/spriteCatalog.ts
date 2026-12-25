/**
 * Sprite catalog: the viewBox and anchor of a 'Mech sprite and its catalog
 * key. `MechSprite` draws the figure with `MechMiniature`.
 */

import type { ChassisArchetype, SpriteWeightBucket } from '@/types/gameplay';

// =============================================================================
// Shared constants
// =============================================================================

/** Standard viewBox for every sprite. Anchor is center (100,100). */
export const SPRITE_VIEWBOX = '0 0 200 200';
export const SPRITE_VIEWBOX_SIZE = 200;
export const SPRITE_ANCHOR_X = 100;
export const SPRITE_ANCHOR_Y = 100;

// =============================================================================
// Catalog key
// =============================================================================

/**
 * Compose the catalog key for a given archetype × weight combination.
 *
 * @why Having a single function for this guarantees the selector and the
 *      renderer agree on key formatting.
 */
export function spriteId(
  archetype: ChassisArchetype,
  weight: SpriteWeightBucket,
): string {
  return `${archetype}-${weight}`;
}
