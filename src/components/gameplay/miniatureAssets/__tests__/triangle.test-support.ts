import type { IMiniatureSurface } from '../format';

import { MechPartGroup, MechPartMaterial } from '../../tabletop/mechKitParts';

/** One flat triangle starting at x = offset. Every call makes fresh arrays. */
export function tri(
  group: MechPartGroup,
  material: MechPartMaterial,
  offset: number,
): IMiniatureSurface {
  return {
    group,
    material,
    positions: new Float32Array([offset, 0, 0, offset + 1, 0, 0, offset, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: new Uint32Array([0, 1, 2]),
  };
}
