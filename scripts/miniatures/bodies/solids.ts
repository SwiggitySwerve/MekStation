/**
 * Authored solids (all closed shells) and their placement.
 *
 * hull() is three's ConvexHull. The other hull in the repository, convexHull
 * in tabletop/proneRest.ts, snaps its points to a grid for resting poses, so
 * it would move body vertices.
 */
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { ConvexHull } from 'three/examples/jsm/math/ConvexHull.js';

import { check } from './measure';
import {
  flip,
  mapVertices,
  type Mesh,
  type Point2,
  type Triangle,
  type Vec3,
} from './mesh';

export interface IPlacement {
  readonly at?: Vec3;
  /** Degrees. Turns about Z first, then Y, then X (three's XYZ order). */
  readonly rot?: Vec3;
  readonly scale?: number | Vec3;
}

/** Scale, then rotate, then move. A mirroring scale keeps faces outward. */
export function place(
  mesh: Mesh,
  { at = [0, 0, 0], rot = [0, 0, 0], scale = 1 }: IPlacement = {},
): Mesh {
  const s: Vec3 = typeof scale === 'number' ? [scale, scale, scale] : scale;
  const [rx, ry, rz] = rot.map((d) => (d * Math.PI) / 180);
  const matrix = new Matrix4().compose(
    new Vector3(...at),
    new Quaternion().setFromEuler(new Euler(rx, ry, rz)),
    new Vector3(...s),
  );
  const moved = mapVertices(mesh, (p) =>
    new Vector3(...p).applyMatrix4(matrix).toArray(),
  );
  return s[0] * s[1] * s[2] < 0 ? flip(moved) : moved;
}

/** The mesh with its faces outward, whichever way they were wound. */
export const outward = (mesh: Mesh): Mesh =>
  check(mesh).volume < 0 ? flip(mesh) : mesh;

/** Closed solid through loops with the same number of corners. The end loops
 * are fanned shut and must be convex; `round` joins the last to the first
 * instead. */
export function loft(loops: readonly Vec3[][], round = false): Mesh {
  const out: Mesh = [];
  const n = loops[0].length;
  loops.forEach((a, i) => {
    if (i + 1 === loops.length && !round) return;
    const b = loops[(i + 1) % loops.length];
    for (let k = 0; k < n; k++) {
      const j = (k + 1) % n;
      out.push([a[k], a[j], b[j]], [a[k], b[j], b[k]]);
    }
  });
  if (!round) {
    const first = loops[0];
    const last = loops[loops.length - 1];
    for (let k = 1; k + 1 < n; k++)
      out.push(
        [first[0], first[k + 1], first[k]],
        [last[0], last[k], last[k + 1]],
      );
  }
  return outward(out);
}

/** Convex hull of a point cloud. */
export function hull(points: readonly Vec3[]): Mesh {
  const convex = new ConvexHull().setFromPoints(
    points.map((p) => new Vector3(...p)),
  );
  const out: Mesh = [];
  for (const face of convex.faces) {
    const ring: Vec3[] = [];
    let edge = face.edge;
    do {
      ring.push(edge.head().point.toArray());
      edge = edge.next;
    } while (edge !== face.edge);
    for (let i = 1; i + 1 < ring.length; i++)
      out.push([ring[0], ring[i], ring[i + 1]]);
  }
  return out;
}

/** Chamfered armour block centred on the origin, optionally tapered toward
 * its top or front face. */
export function block(
  w: number,
  d: number,
  h: number,
  chamfer = 0.6,
  { top = 1, front = 1 }: { top?: number; front?: number } = {},
): Mesh {
  if (!(w > 0 && d > 0 && h > 0))
    throw Error(`block: size ${w} x ${d} x ${h} must be positive`);
  const points: Vec3[] = [];
  const c = Math.min(chamfer, w / 2.2, d / 2.2, h / 2.2);
  for (const x of [-1, 1])
    for (const y of [-1, 1])
      for (const z of [-1, 1]) {
        const k = (z > 0 ? top : 1) * (y > 0 ? front : 1);
        const X = (x * w * k) / 2;
        const Y = (y * d * (z > 0 ? top : 1)) / 2;
        const Z = (z * h * (y > 0 ? front : 1)) / 2;
        points.push(
          [X - x * c, Y - y * c, Z],
          [X - x * c, Y, Z - z * c],
          [X, Y - y * c, Z - z * c],
        );
      }
  return hull(points);
}

/** Surface of revolution along +Y from [radius, y] pairs. The profile must
 * start and end on the axis, or return to its first pair, to be closed. */
export function lathe(profile: readonly Point2[], segs = 20): Mesh {
  const out: Mesh = [];
  const at = (r: number, y: number, i: number): Vec3 => {
    const a = ((i % segs) / segs) * 2 * Math.PI;
    return [r * Math.cos(a), y, r * Math.sin(a)];
  };
  for (let j = 0; j + 1 < profile.length; j++)
    for (let i = 0; i < segs; i++) {
      const [r0, y0] = profile[j];
      const [r1, y1] = profile[j + 1];
      const a = at(r0, y0, i);
      const b = at(r0, y0, i + 1);
      const c = at(r1, y1, i);
      const d = at(r1, y1, i + 1);
      if (r0 > 0) out.push([a, c, b] as Triangle);
      if (r1 > 0) out.push([b, c, d] as Triangle);
    }
  return outward(out);
}

/** Joint drum along +Y with a chamfered rim and recessed hub. */
export function drum(r: number, len: number, segs = 24): Mesh {
  return lathe(
    [
      [0, 0],
      [r * 0.9, 0],
      [r, len * 0.12],
      [r, len * 0.88],
      [r * 0.9, len],
      [r * 0.62, len],
      [r * 0.56, len * 0.82],
      [r * 0.3, len * 0.82],
      [r * 0.26, len * 0.95],
      [0, len * 0.95],
    ],
    segs,
  );
}

/** Louvre bank facing +Y: n slats in a w by h opening. */
export function louvres(w: number, h: number, n: number, depth = 0.7): Mesh {
  return Array.from({ length: n }, (_, i) =>
    place(block(w, depth * 1.6, (h / n) * 0.62, 0.14), {
      at: [0, 0, h * ((i + 0.5) / n - 0.5)],
      rot: [-24, 0, 0],
    }),
  ).flat();
}
