/**
 * Distances along a ray to the artist triangles it crosses.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type { MechPartGroup } from '@/components/gameplay/tabletop/mechKitParts';

import { cross, dot } from '@/components/gameplay/miniatureHierarchy/frames';
import { sub } from '@/components/gameplay/miniatureWorkshop/sculpture/mesh';

/** Every positive distance from `from` along `dir` to a crossed triangle,
 * by Moller-Trumbore, optionally on one motion group only. The nearest
 * hit is the minimum. */
export function rayHits(
  surfaces: readonly IMiniatureSurface[],
  from: FrameVec3,
  dir: FrameVec3,
  group?: MechPartGroup,
): number[] {
  const out: number[] = [];
  for (const { group: g, positions: p, indices } of surfaces) {
    if (group !== undefined && g !== group) continue;
    for (let t = 0; t < indices.length; t += 3) {
      const at = (k: number): FrameVec3 => {
        const i = indices[t + k] * 3;
        return [p[i], p[i + 1], p[i + 2]];
      };
      const a = at(0);
      const e1 = sub(at(1), a),
        e2 = sub(at(2), a);
      const h = cross(dir, e2);
      const det = dot(e1, h);
      if (Math.abs(det) < 1e-12) continue;
      const s = sub(from, a);
      const u = dot(s, h) / det;
      if (u < 0 || u > 1) continue;
      const q = cross(s, e1);
      const v = dot(dir, q) / det;
      if (v < 0 || u + v > 1) continue;
      const d = dot(e2, q) / det;
      if (d > 0) out.push(d);
    }
  }
  return out;
}
