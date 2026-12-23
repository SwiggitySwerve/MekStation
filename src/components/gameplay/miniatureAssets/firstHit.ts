/**
 * The distance along a ray to the nearest of a set of triangles. The model
 * builders and tests call this. No app file imports it.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Vector3 } from 'three';

export type Face = readonly [Vector3, Vector3, Vector3];

export function firstHit(ray: Ray, faces: readonly Face[]): number {
  const hit = new Vector3();
  let best = Infinity;
  for (const face of faces)
    if (ray.intersectTriangle(...face, false, hit))
      best = Math.min(best, ray.origin.distanceTo(hit));
  return best;
}
