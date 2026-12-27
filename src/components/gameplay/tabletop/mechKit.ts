/**
 * Tabletop mech parts: the part types and uniform scaling. Pure data: no
 * projection, palette or React.
 *
 * Model space: x to the model's right, y forward along its heading, z up,
 * in map world units (hex radius 40). Feet rest on z = 0 at the origin.
 */

import type { IMechPart, Vec3 } from './mechKitParts';

export {
  MechPartGroup,
  MechPartMaterial,
  type IMechModelInput,
  type IMechPart,
  type Vec3,
} from './mechKitParts';

/**
 * Uniform scale about the model origin, the centre of the base on the
 * ground. Tilts are angles and stay unchanged. Extra fields such as mounts
 * and the upper/lower group are carried over untouched.
 */
export function scaleMechParts<T extends IMechPart>(
  parts: readonly T[],
  s: number,
): T[] {
  return parts.map((p) => ({
    ...p,
    center: [p.center[0] * s, p.center[1] * s, p.center[2] * s] as Vec3,
    size: [p.size[0] * s, p.size[1] * s, p.size[2] * s] as Vec3,
    bevel: p.bevel * s,
  }));
}
