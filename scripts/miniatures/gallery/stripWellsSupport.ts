/**
 * Confirm each replacement patch is clear and the mounting point lands on
 * the actual visible plate, including a sloped or coarsened board surface.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Ray, Vector3 } from 'three';

import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import type { IWell, IWellGraph, IWellPlane } from './stripWellsPatch';

interface ITriangle {
  readonly points: Vector3[];
  readonly bounds: Box3;
  readonly face?: number;
}

function triangle(points: Vector3[], face?: number): ITriangle {
  return { points, bounds: new Box3().setFromPoints(points), face };
}

/** Separating axes for two triangles. In-plane edge normals cover
 * coplanar overlaps that a ray/triangle crossing alone would miss. */
function overlaps(a: ITriangle, b: ITriangle) {
  if (!a.bounds.intersectsBox(b.bounds)) return false;
  const edges = (t: ITriangle) =>
    t.points.map((v, i) => v.clone().sub(t.points[(i + 1) % 3]));
  const x = edges(a),
    y = edges(b);
  const u = x[0].clone().cross(x[1]),
    v = y[0].clone().cross(y[1]);
  const axes = [
    u,
    v,
    ...x.flatMap((p) => y.map((q) => p.clone().cross(q))),
    ...x.map((p) => p.clone().cross(u)),
    ...y.map((p) => p.clone().cross(v)),
  ];
  return axes.every((axis) => {
    if (axis.lengthSq() < 1e-24) return true;
    axis.normalize();
    const left = a.points.map((p) => axis.dot(p)),
      right = b.points.map((p) => axis.dot(p));
    return (
      Math.max(...left) >= Math.min(...right) - 1e-9 &&
      Math.max(...right) >= Math.min(...left) - 1e-9
    );
  });
}

export function supportingPoint(
  data: IWellGraph,
  plane: IWellPlane,
  wells: readonly Pick<IWell, 'mouth' | 'depth'>[],
  bounds: Box3,
  sign: number,
  drops: ReadonlySet<number>,
  caps: readonly (readonly number[])[],
  support: Set<number>,
): FrameVec3 | undefined {
  const { mesh, points } = data;
  const patches = caps.map((t) => triangle(t.map((v) => points[v])));
  const local = [...patches];
  const { indices: idx } = mesh;
  // Cull the rest of the model once, keeping possible occluders in front.
  for (let i = 0; i < idx.length; i += 3) {
    if (drops.has(i / 3)) continue;
    const a = points[idx[i]],
      b = points[idx[i + 1]],
      c = points[idx[i + 2]];
    if (
      Math.max(a.x, b.x, c.x) < bounds.min.x ||
      Math.min(a.x, b.x, c.x) > bounds.max.x ||
      Math.max(a.z, b.z, c.z) < bounds.min.z ||
      Math.min(a.z, b.z, c.z) > bounds.max.z
    )
      continue;
    local.push(triangle([a, b, c], i / 3));
  }
  for (const patch of patches) {
    // Shared perimeter edges are intentional. Test the open interior.
    const center = patch.points
      .reduce((s, p) => s.add(p), new Vector3())
      .multiplyScalar(1 / 3);
    const interior = triangle(
      patch.points.map((p) => p.clone().lerp(center, 0.0001)),
    );
    if (local.some((other) => other !== patch && overlaps(interior, other)))
      return;
  }
  const front =
    mesh.shells.reduce(
      (d, s) => Math.max(d, sign > 0 ? s.hi[1] : -s.lo[1]),
      0,
    ) + 1;
  const ray = new Ray(new Vector3(), new Vector3(0, -sign, 0)),
    hit = new Vector3();
  const center = bounds.getCenter(new Vector3());
  for (const sample of [center, ...wells.map((w) => w.mouth)]) {
    ray.origin.set(sample.x, sign * front, sample.z);
    let best = -Infinity,
      visible: ITriangle | undefined;
    for (const t of local) {
      const [a, b, c] = t.points;
      if (ray.intersectTriangle(a, b, c, false, hit) && sign * hit.y > best) {
        best = sign * hit.y;
        visible = t;
      }
    }
    if (!visible) return;
    if (visible.face !== undefined) {
      if (
        mesh.protectedFaces.has(visible.face) ||
        mesh.shellByTriangle[visible.face] !== plane.shell
      )
        return;
      support.add(visible.face);
    }
    const p = hit.set(sample.x, sign * best, sample.z);
    if (Math.abs(plane.normal.dot(p) - plane.d) > wells[0].depth * 0.2) return;
    if (sample === center) center.copy(p);
  }
  return center.toArray();
}
