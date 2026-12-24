/**
 * Armour plates: a convex solid cut by planes into separate plates, each with
 * bevelled edges, over a smaller core that shows as the seam between them.
 */
import {
  add,
  cross,
  dot,
  mapVertices,
  mul,
  sub,
  unit,
  type Mesh,
  type Vec3,
} from './mesh';
import { hull } from './solids';

/** The points p with n . p <= d. */
export interface IPlane {
  readonly n: Vec3;
  readonly d: number;
}

const JOIN = 1e-4;

/** A plane through a point, its normal pointing out of the solid. */
export const planeAt = (at: Vec3, normal: Vec3): IPlane => {
  const n = unit(normal);
  return { n, d: dot(n, at) };
};

/** Distinct vertices at the tolerance used to join clipped edges. */
const far = (a: Vec3, b: Vec3): boolean => Math.hypot(...sub(a, b)) > JOIN;

/** Corners of each face of the solid the planes enclose. */
function faces(planes: readonly IPlane[]): Vec3[][] {
  return planes.map(({ n, d }, i) => {
    const u = unit(cross(n, Math.abs(n[2]) < 0.8 ? [0, 0, 1] : [1, 0, 0]));
    const v = cross(n, u);
    let ring: Vec3[] = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([a, b]) => add(mul(n, d), add(mul(u, a * 1000), mul(v, b * 1000))));
    planes.forEach((cut, j) => {
      if (i === j) return;
      const next: Vec3[] = [];
      ring.forEach((p, k) => {
        const q = ring[(k + 1) % ring.length];
        const a = dot(cut.n, p) - cut.d;
        const b = dot(cut.n, q) - cut.d;
        if (a <= 1e-7) next.push(p);
        if (a <= 1e-7 !== b <= 1e-7)
          next.push(add(p, mul(sub(q, p), a / (a - b))));
      });
      ring = next;
    });
    return ring.filter((p, k) => far(p, ring[(k + 1) % ring.length]));
  });
}

/** The outer planes of the hull of some points. */
export function planesOf(points: readonly Vec3[]): IPlane[] {
  const out: IPlane[] = [];
  for (const [a, b, c] of hull(points)) {
    const normal = cross(sub(b, a), sub(c, a));
    if (Math.hypot(...normal) < 1e-9) continue;
    const p = planeAt(a, normal);
    if (!out.some((q) => dot(p.n, q.n) > 0.99999 && Math.abs(p.d - q.d) < 1e-3))
      out.push(p);
  }
  return out;
}

/** The planes moved into the solid by `by`. */
export const inset = (planes: readonly IPlane[], by: number): IPlane[] =>
  planes.map(({ n, d }) => ({ n, d: d - by }));

/** The solid with every edge sharper than about 20 degrees bevelled, the
 * bevel `width` wide. Nothing when the planes enclose no solid. */
export function bevelled(planes: readonly IPlane[], width: number): Mesh {
  const rings = faces(planes);
  const used = planes.map((_, i) => rings[i].length > 2);
  const extra: IPlane[] = [];
  for (let i = 0; i < planes.length; i++)
    for (let j = i + 1; j < planes.length; j++) {
      if (!used[i] || !used[j]) continue;
      const turn = dot(planes[i].n, planes[j].n);
      if (turn > 0.94 || turn < -0.98) continue;
      const shared = rings[i].filter((p) => rings[j].some((q) => !far(p, q)));
      if (shared.length < 2) continue;
      const n = unit(add(planes[i].n, planes[j].n));
      // The cut face is `width` wide, whatever the angle between the two.
      const half = Math.sqrt((1 - turn) / 2);
      const cosHalf = Math.sqrt((1 + turn) / 2);
      extra.push({
        n,
        d: dot(n, shared[0]) - (width / 2) * (half / Math.max(cosHalf, 0.2)),
      });
    }
  const corners: Vec3[] = [];
  for (const p of faces([...planes, ...extra]).flat())
    if (!corners.some((q) => !far(p, q))) corners.push(p);
  return corners.length < 4 ? [] : hull(corners);
}

/** Plane cuts and bevel dimensions in local body units. */
export interface IPlating {
  /** Trim the whole hull before cutting seams. */
  readonly keep?: readonly IPlane[];
  readonly coreBevel?: number;
  /** Seams: each plane splits every plate it crosses. */
  readonly cuts?: readonly IPlane[];
  /** Width of a seam. */
  readonly gap?: number;
  /** Depth of a seam, down to the core. */
  readonly depth?: number;
  readonly bevel?: number;
}

/** Separate plates over a core, from the hull of the points. */
export function plated(
  points: readonly Vec3[],
  {
    cuts = [],
    keep = [],
    gap = 0.45,
    depth = 0.7,
    bevel = 0.5,
    coreBevel = bevel / 2,
  }: IPlating = {},
): Mesh {
  const whole = [...planesOf(points), ...keep];
  let cells = [whole];
  for (const { n, d } of cuts)
    cells = cells.flatMap((cell) => [
      [...cell, { n, d: d - gap / 2 }],
      [...cell, { n: mul(n, -1), d: -d - gap / 2 }],
    ]);
  const plates = cells.flatMap((cell) => bevelled(cell, bevel));
  return cuts.length
    ? [...bevelled(inset(whole, depth), coreBevel), ...plates]
    : plates;
}

/** Moves a part made along +Z, facing +Y, onto the line from a to b. */
export function alongLine(
  a: Vec3,
  b: Vec3,
  front: Vec3 = [0, 1, 0],
): (mesh: Mesh) => Mesh {
  const z = unit(sub(b, a));
  const y = unit(sub(front, mul(z, dot(front, z))));
  const x = cross(y, z);
  return (mesh) =>
    mapVertices(mesh, (p) =>
      add(a, add(mul(x, p[0]), add(mul(y, p[1]), mul(z, p[2])))),
    );
}
