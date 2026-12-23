/**
 * Whether a point lies inside a print. The casting is many shells which
 * overlap, so one ray counts how many it leaves and enters on each side. The
 * gallery's own check asks only that a gun meets the body somewhere; this
 * asks that the whole rear end is held.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Vector3 } from 'three';

import type { meshTree } from '../mounts/checks';

type Tree = ReturnType<typeof meshTree>;

export interface ILineHit {
  /** Along the ray from its origin. */
  readonly distance: number;
  /** True where the ray leaves a shell. */
  readonly exit: boolean;
}

/** Every triangle which the ray passes, in no order. */
export function lineHits(tree: Tree, ray: Ray): ILineHit[] {
  const hits: ILineHit[] = [];
  const hit = new Vector3(),
    ab = new Vector3(),
    ac = new Vector3();
  const visit = (node: Tree): void => {
    if (!ray.intersectsBox(node.box)) return;
    const { items } = node;
    if (items) {
      for (const { pts } of items) {
        const [a, b, c] = pts;
        if (ray.intersectTriangle(a, b, c, false, hit) === null) continue;
        ab.subVectors(b, a).cross(ac.subVectors(c, a));
        hits.push({
          distance: hit.distanceTo(ray.origin),
          exit: ab.dot(ray.direction) > 0,
        });
      }
      return;
    }
    visit(node.l!);
    visit(node.r!);
  };
  visit(tree);
  return hits;
}

/** Smallest gap which counts, in body units. */
const GAP = 0.05;
const BACK = 400;

/** True when the point is inside the body, or within a hair of its skin. */
export function isBuried(tree: Tree, point: Vector3, along: Vector3): boolean {
  const start = point.clone().addScaledVector(along, -BACK);
  const hits = lineHits(tree, new Ray(start, along.clone()))
    .map((h) => ({ ...h, distance: h.distance - BACK }))
    .sort((a, b) => a.distance - b.distance)
    // Two triangles which share an edge report the same crossing.
    .filter(
      (h, i, all) =>
        !i ||
        h.distance - all[i - 1].distance > 1e-5 ||
        h.exit !== all[i - 1].exit,
    );
  let ahead = 0,
    behind = 0;
  for (const { distance, exit } of hits) {
    if (Math.abs(distance) <= GAP) return true;
    if (distance > 0) ahead += exit ? 1 : -1;
    else behind += exit ? -1 : 1;
  }
  return ahead > 0 && behind > 0;
}
