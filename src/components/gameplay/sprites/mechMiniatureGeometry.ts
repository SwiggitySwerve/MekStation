/**
 * Mech miniature geometry — original, hand-authored top-down armour plates
 * for the tactical-map pieces, assembled back-most first.
 *
 * Every left-side plate is mirrored to the right so silhouettes stay
 * symmetric except where a profile deliberately breaks it (striding legs, a
 * single shoulder launcher).
 *
 * @spec openspec/specs/unit-sprite-system/spec.md
 *        §Homemade Silhouette Sprite Catalog
 */

import type { IMiniPart } from './mechMiniatureParts';

import {
  accentStripe,
  dorsalCannon,
  head,
  lamWings,
  launchers,
  pauldrons,
} from './mechMiniatureBipedArmor';
import {
  BIPED_SPECS,
  arms,
  rearPack,
  stridingLegs,
  torso,
} from './mechMiniatureBipedBody';
import { MiniatureProfile } from './mechMiniatureProfiles';
import { quadParts, striderParts } from './mechMiniatureWalkers';

export type { IMiniFacet, IMiniPart, Pt } from './mechMiniatureParts';
export { MiniTone } from './mechMiniatureParts';

// =============================================================================
// Public assembly
// =============================================================================

export interface IMiniatureGeometryInput {
  readonly profile: MiniatureProfile;
  readonly archetype: 'humanoid' | 'quad' | 'lam';
}

/** Ordered plates, back-most first, for one miniature. */
export function buildMiniatureParts(
  input: IMiniatureGeometryInput,
): IMiniPart[] {
  if (input.archetype === 'quad') return quadParts();
  if (input.profile === MiniatureProfile.Strider) return striderParts();
  const spec = BIPED_SPECS[input.profile];
  return [
    ...stridingLegs(spec),
    ...(input.archetype === 'lam' ? lamWings(spec) : []),
    ...rearPack(spec),
    ...arms(spec),
    torso(spec),
    accentStripe(spec),
    ...dorsalCannon(spec),
    ...launchers(spec),
    ...pauldrons(spec),
    ...head(spec),
  ];
}
