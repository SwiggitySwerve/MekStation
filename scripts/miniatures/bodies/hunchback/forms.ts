import {
  cross,
  dot,
  sub,
  unit,
  type Mesh,
  type Point2,
  type Vec3,
} from '../mesh';
import { alongLine, type IPlating } from '../plates';
import { loft, plates, type Level } from '../sculpt';
import { centre, cutRect, extrude, facePart, type Side } from '../shapes';
import { loft as sweep, place } from '../solids';

/** Beveled shell through stacked cut-corner rectangles. */
export const shell = (levels: readonly Level[], options: IPlating = {}): Mesh =>
  plates(loft(levels), { bevel: 0.36, ...options });

/** [y, x0, x1, z0, z1, corner] sections along the front axis. */
export const tunnel = (levels: readonly Level[]): Vec3[] =>
  levels.flatMap(([y, x0, x1, z0, z1, c = 1]) =>
    cutRect(x0, x1, z0, z1, Math.min(c, (x1 - x0) / 2.5, (z1 - z0) / 2.5)).map(
      ([x, z]): Vec3 => [x, y, z],
    ),
  );

/** A cut-corner outline around the origin. */
export const octagon = (w: number, h: number, c: number): Point2[] =>
  cutRect(-w / 2, w / 2, -h / 2, h / 2, c);

/** A convex outline with every edge moved inward by `by`. */
export function shrink(outline: readonly Point2[], by: number): Point2[] {
  const [cx, cz] = centre(outline);
  const lines = outline.map((p, i) => {
    const q = outline[(i + 1) % outline.length];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    let n: Point2 = [(q[1] - p[1]) / l, (p[0] - q[0]) / l];
    if (n[0] * (cx - p[0]) + n[1] * (cz - p[1]) > 0) n = [-n[0], -n[1]];
    return { n, d: n[0] * p[0] + n[1] * p[1] - by };
  });
  return lines.map((b, i) => {
    const a = lines[(i + lines.length - 1) % lines.length];
    const k = a.n[0] * b.n[1] - a.n[1] * b.n[0];
    return [
      (a.d * b.n[1] - a.n[1] * b.d) / k,
      (a.n[0] * b.d - a.d * b.n[0]) / k,
    ];
  });
}

/** One unbroken frame along an outline that faces +Y, from y0 to y1. */
export function rim(
  outline: readonly Point2[],
  width: number,
  y0: number,
  y1: number,
  b = 0.22,
): Mesh {
  const rings = [0, 0, b, width - b, width, width].map((d) =>
    shrink(outline, d),
  );
  const heights = [y0, y1 - b, y1, y1, y1 - b, y0];
  return sweep(
    outline.map((_, i) =>
      rings.map((ring, j): Vec3 => [ring[i][0], heights[j], ring[i][1]]),
    ),
    true,
  );
}

/** Raised panel with cut corners, facing `dir`. */
export const panel = (
  at: Vec3,
  dir: Vec3,
  [w, h]: Point2,
  t: number,
  c = 0.8,
  up?: Vec3,
): Mesh => facePart(at, dir, extrude(octagon(w, h, c), -0.8, t, 0.22), up);

/** A flat facet through its corners, its outline drawn facing +Y. */
export function facet(
  corners: readonly Vec3[],
  outside: Vec3,
): { outline: Point2[]; set: (mesh: Mesh) => Mesh } {
  const mean = (k: 0 | 1 | 2): number =>
    corners.reduce((sum, p) => sum + p[k], 0) / corners.length;
  const at: Vec3 = [mean(0), mean(1), mean(2)];
  let n = unit(cross(sub(corners[1], corners[0]), sub(corners[2], corners[0])));
  if (dot(n, outside) < 0) n = [-n[0], -n[1], -n[2]];
  const top = unit(sub([0, 0, 1], [n[0] * n[2], n[1] * n[2], n[2] * n[2]]));
  const right = cross(n, top);
  return {
    outline: corners.map((p) => [dot(sub(p, at), right), dot(sub(p, at), top)]),
    set: (mesh) => facePart(at, n, mesh),
  };
}

/** Places a part made along +Z with local +X outboard on both sides. */
export function limb(
  from: Vec3,
  to: Vec3,
  s: Side,
  front: Vec3 = [0, 1, 0],
): (mesh: Mesh) => Mesh {
  const set = alongLine(from, to, front);
  const [a, b] = set([
    [
      [1, 0, 0],
      [0, 0, 0],
      [0, 0, 1],
    ],
  ])[0];
  const out = Math.sign((a[0] - b[0]) * s) || 1;
  return (mesh) => set(place(mesh, { scale: [out, 1, 1] }));
}

/** Rounded horseshoe outline: z, half width, heel and toe. */
export function sole(
  levels: readonly [number, number, number, number][],
): Vec3[] {
  return levels.flatMap(([z, w, y0, y1]) =>
    Array.from({ length: 16 }, (_, i): Vec3 => {
      const a = ((i + 0.5) * Math.PI) / 8;
      const bow = (v: number): number => Math.sign(v) * Math.abs(v) ** 0.62;
      return [
        w * bow(Math.cos(a)),
        (y0 + y1) / 2 + ((y1 - y0) / 2) * bow(Math.sin(a)),
        z,
      ];
    }),
  );
}
