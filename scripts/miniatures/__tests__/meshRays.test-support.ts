/**
 * What a ray meets in a mesh tree.
 * @spec docs/miniature-weapon-mounts.md
 */
import { Ray, Triangle, Vector3 } from 'three';

import type { meshTree } from '../mounts/checks';

export type Tree = ReturnType<typeof meshTree>;

/** How far a ray travels to the nearest face, or Infinity. */
export function depth(tree: Tree, ray: Ray, hit: Vector3): number {
  if (!ray.intersectsBox(tree.box)) return Infinity;
  if (tree.items)
    return Math.min(
      Infinity,
      ...tree.items.map(({ pts }) =>
        ray.intersectTriangle(...pts, false, hit)
          ? hit.distanceTo(ray.origin)
          : Infinity,
      ),
    );
  return Math.min(depth(tree.l!, ray, hit), depth(tree.r!, ray, hit));
}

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
