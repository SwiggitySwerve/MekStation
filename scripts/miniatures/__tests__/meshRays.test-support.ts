/**
 * What a mesh holds, and how many of its shells a point is in.
 * @spec docs/miniature-weapon-mounts.md
 */
import { Ray, Triangle, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import type { meshTree } from '../mounts/checks';

export type Tree = ReturnType<typeof meshTree>;

/** Whether there is anything to look at. A list of surfaces without a single
 * triangle would pass every check. */
export const hasFaces = (surfaces: readonly IMiniatureSurface[]): boolean =>
  surfaces.some(({ indices }) => indices.length >= 3);

/** How many shells the start of a ray is in. The faces ahead of it which look
 * away close a shell around it, the others open one farther on. */
export function shellsAround(tree: Tree, ray: Ray, hit: Vector3): number {
  if (!ray.intersectsBox(tree.box)) return 0;
  if (!tree.items)
    return shellsAround(tree.l!, ray, hit) + shellsAround(tree.r!, ray, hit);
  let shells = 0;
  for (const { pts } of tree.items) {
    if (!ray.intersectTriangle(...pts, false, hit)) continue;
    const normal = new Triangle(...pts).getNormal(hit);
    shells += Math.sign(normal.dot(ray.direction));
  }
  return shells;
}

/** Whether the ray hits a face of any surface, from either side. */
export function hitsSurfaces(
  surfaces: readonly IMiniatureSurface[],
  ray: Ray,
): boolean {
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    hit = new Vector3();
  for (const { positions, indices } of surfaces)
    for (let i = 0; i < indices.length; i += 3) {
      a.fromArray(positions, 3 * indices[i]);
      b.fromArray(positions, 3 * indices[i + 1]);
      c.fromArray(positions, 3 * indices[i + 2]);
      if (ray.intersectTriangle(a, b, c, false, hit)) return true;
    }
  return false;
}
