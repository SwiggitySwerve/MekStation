/**
 * Flat faces and slopes of the artist's shells, found again at every build, so that no
 * place on them is written down here.
 */
import { areaVector, bounds, shells, weldCorners } from '../measure';
import { dot, lerp, mul, sub, unit, type Mesh, type Vec3 } from '../mesh';
import { type Cut } from '../printCut';

export interface IRoundFace {
  readonly at: Vec3;
  readonly normal: Vec3;
  readonly r: number;
  readonly mesh: Mesh;
}

/** The flat round faces that look within 20 degrees of `toward`, rings as well
 * as discs, from top to bottom. */
export function roundFaces(mesh: Mesh, toward: Vec3): IRoundFace[] {
  let left = mesh
    .map((t) => {
      const n = areaVector(t);
      const area = Math.hypot(...n);
      return { t, area, n: mul(n, 1 / area) };
    })
    .filter(({ n }) => dot(n, unit(toward)) > 0.94)
    .sort((a, b) => b.area - a.area);
  const found: IRoundFace[] = [];
  while (left.length) {
    // The largest triangle has the truest normal.
    const normal = left[0].n;
    const level = left.filter(({ n }) => dot(n, normal) > 0.9999);
    left = left.filter(({ n }) => !(dot(n, normal) > 0.9999));
    for (const face of shells(level.map(({ t }) => t))) {
      const at = lerp(face.lo, face.hi, 0.5);
      const reach = weldCorners(face.mesh).points.map((p) =>
        Math.hypot(...sub(p, at)),
      );
      const r = Math.max(...reach);
      // A ring has half of its corners on its inner edge.
      const rim = reach.filter((d) => d > 0.99 * r).length;
      if (rim > 7 && rim >= reach.length / 2)
        found.push({ at, normal, r, mesh: face.mesh });
    }
  }
  return found.sort((a, b) => b.at[2] - a.at[2]);
}

/** How far forward a shell's surface lies wherever the line along Y through a
 * place of our own meets it. */
function depthsAt(mesh: Mesh, x: number, z: number): number[] {
  const found: number[] = [];
  for (const [a, b, c] of mesh) {
    const [u, v] = [sub(b, a), sub(c, a)];
    const area = u[0] * v[2] - u[2] * v[0];
    if (Math.abs(area) < 1e-9) continue;
    const [dx, dz] = [x - a[0], z - a[2]];
    const s = (dx * v[2] - dz * v[0]) / area;
    const t = (u[0] * dz - u[2] * dx) / area;
    // A place on an edge belongs to both of its triangles.
    if (Math.min(s, t, 1 - s - t) > -1e-6)
      found.push(a[1] + s * u[1] + t * v[1]);
  }
  if (!found.length) throw Error(`no surface at x ${x}, z ${z}`);
  return found;
}

/** The foremost point of a shell at a place, as seen from the front. */
export const onFront = (mesh: Mesh, x: number, z: number): Vec3 => [
  x,
  Math.max(...depthsAt(mesh, x, z)),
  z,
];

/** The plane that lies on the back of a shell at two heights, facing out. */
export function backSlope(
  mesh: Mesh,
  x: number,
  [low, high]: readonly [number, number],
): Cut {
  const [from, to] = [low, high].map((z) => Math.min(...depthsAt(mesh, x, z)));
  return [[x, from, low], unit([0, low - high, to - from])];
}

/** The middle of a shell's box. */
export const middleOf = (mesh: Mesh): Vec3 => {
  const { lo, hi } = bounds(mesh);
  return lerp(lo, hi, 0.5);
};
