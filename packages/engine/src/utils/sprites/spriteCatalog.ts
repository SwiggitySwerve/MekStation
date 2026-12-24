/**
 * Sprite catalog: the viewBox and anchor of a 'Mech sprite, its catalog key,
 * and the small archetype glyphs shown at low zoom. `MechSprite` draws the
 * full figure with `MechMiniature`.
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
// Catalog key and low-zoom glyphs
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

/**
 * Tiny archetype glyph shown at low zoom. Three small SVG primitives,
 * each 24×24 with the side color applied via `currentColor`.
 *
 * @why Below zoom 0.6 the full silhouette is illegible — the glyph keeps
 *      archetype recognisable without stroke-width hacks.
 */
export const ARCHETYPE_GLYPHS: Readonly<Record<ChassisArchetype, string>> = {
  humanoid:
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><polygon points="12,3 21,21 3,21" fill="currentColor" stroke="black" stroke-width="1" /></svg>',
  quad: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" fill="currentColor" stroke="black" stroke-width="1" /></svg>',
  lam: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><polygon points="12,2 22,12 12,22 2,12" fill="currentColor" stroke="black" stroke-width="1" /></svg>',
};
