/**
 * Armour plates: a convex solid cut by planes into separate plates, each with
 * bevelled edges, over a smaller core that shows as the seam between them.
 */
import { bounds } from './measure';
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
import { facePart } from './shapes';
import { hull } from './solids';

/** The points p with n . p <= d. */
export interface IPlane {
  readonly n: Vec3;
  readonly d: number;
}

const JOIN = 1e-4;
/** Half the side of the square a face is cut from. */
const REACH = 1000;

/** A plane through a point, its normal pointing out of the solid. */
export const planeAt = (at: Vec3, normal: Vec3): IPlane => {
  const n = unit(normal);
  return { n, d: dot(n, at) };
};

/** Distinct vertices at the tolerance used to join clipped edges. */
const far = (a: Vec3, b: Vec3): boolean => Math.hypot(...sub(a, b)) > JOIN;

/** Corners of each face of the solid the planes enclose. A face that keeps a
 * corner on the rim of its square is one no other plane ends. */
function faces(planes: readonly IPlane[]): Vec3[][] {
  return planes.map(({ n, d }, i) => {
    const u = unit(cross(n, Math.abs(n[2]) < 0.8 ? [0, 0, 1] : [1, 0, 0]));
    const v = cross(n, u);
    let ring: Vec3[] = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([a, b]) =>
      add(mul(n, d), add(mul(u, a * REACH), mul(v, b * REACH))),
    );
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
    if (
      ring.some((p) =>
        [u, v].some((side) => Math.abs(dot(side, p)) > REACH - JOIN),
      )
    )
      throw Error(
        `bevelled: no plane ends the face at ${d.toFixed(2)} along ${n
          .map((c) => c.toFixed(2))
          .join(', ')}, so the solid is open`,
      );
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

/** Faces enough to enclose a solid. */
const encloses = (rings: readonly Vec3[][]): boolean =>
  rings.filter((ring) => ring.length > 2).length > 3;

/** The solid with every edge sharper than about 20 degrees bevelled. The bevel
 * is `width` wide, narrower on a blade: an edge whose two faces turn more than
 * about 157 degrees from one another. One of nearly 180 degrees gets none.
 * Nothing when the planes enclose no solid; an error when they leave it open,
 * or when the bevels leave nothing of it. */
export function bevelled(planes: readonly IPlane[], width: number): Mesh {
  const rings = faces(planes);
  if (!encloses(rings)) return [];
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
  const cut = faces([...planes, ...extra]);
  if (!encloses(cut)) {
    const { lo, hi } = bounds([rings.flat()]);
    const span = lo.map((v, i) => `${v.toFixed(2)}..${hi[i].toFixed(2)}`);
    throw Error(
      `bevelled: a bevel ${width} wide leaves nothing of the plate at ${span.join(', ')}`,
    );
  }
  const corners: Vec3[] = [];
  for (const p of cut.flat())
    if (!corners.some((q) => !far(p, q))) corners.push(p);
  return hull(corners);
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

/** Moves a part made along +Z, facing +Y, onto the line from a to b. Its face
 * leans toward `front`, or where facePart leans a top when the line runs along
 * `front`. */
export function alongLine(
  a: Vec3,
  b: Vec3,
  front: Vec3 = [0, 1, 0],
): (mesh: Mesh) => Mesh {
  return (mesh) =>
    facePart(
      a,
      sub(b, a),
      // facePart runs +Y along the line and leans +Z toward the front.
      mapVertices(mesh, ([x, y, z]) => [-x, z, y]),
      front,
    );
}
