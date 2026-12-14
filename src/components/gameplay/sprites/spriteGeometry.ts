/**
 * Shared sprite geometry for the mech token layers.
 *
 * Silhouettes and the armor pip ring both author their geometry in the
 * 200-unit sprite viewBox, centred on the sprite. This module owns the single
 * factor that maps those viewBox units to token-local map units, so the two
 * layers cannot drift apart.
 *
 * @spec openspec/specs/unit-sprite-system/spec.md
 *        §Sprite Scaling
 *        §Armor Pip Damage Overlay
 */

import { HEX_HEIGHT, MECH_SPRITE_DIAMETER } from '@/constants/hexMap';
import { SPRITE_VIEWBOX_SIZE } from '@/utils/sprites/spriteCatalog';

/**
 * Token-local map units per sprite-viewBox unit. The full viewBox width maps
 * to the rendered sprite diameter (80% of the hex diameter at zoom 1.0).
 */
export const MECH_SPRITE_VIEWBOX_SCALE =
  MECH_SPRITE_DIAMETER / SPRITE_VIEWBOX_SIZE;

/**
 * The unit's own flat-top hex, measured in sprite-viewBox units: the distance
 * from the hex centre to each of its six edges (the inradius, half the hex
 * height). Overlays drawn in viewBox units stay inside the hex by keeping
 * their painted extent within this distance of the centre along every edge
 * normal.
 */
export const MECH_HEX_INRADIUS_IN_VIEWBOX =
  HEX_HEIGHT / 2 / MECH_SPRITE_VIEWBOX_SCALE;
