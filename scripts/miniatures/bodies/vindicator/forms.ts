import type { Mesh, Point2, Vec3 } from '../mesh';

import { add, cross, dot, mul, sub, unit } from '../mesh';
import { alongLine, type IPlating } from '../plates';
import { loft, plates, type Level } from '../sculpt';
import {
  centre,
  cutRect,
  extrude,
  facePart,
  mirrorX,
  type Side,
} from '../shapes';
import { drum, loft as sweep, place } from '../solids';

/** Crisp shell through stacked cut-corner rectangles. */
export const shell = (levels: readonly Level[], options: IPlating = {}): Mesh =>
  plates(loft(levels), { bevel: 0.4, ...options });

/** [y, x0, x1, z0, z1, corner] sections along the front axis. */
export const tunnel = (
  levels: readonly Level[],
  bevel = 0.4,
  cuts: IPlating['cuts'] = [],
): Mesh =>
  plates(
    levels.flatMap(([y, x0, x1, z0, z1, c = 1]) =>
      cutRect(
        x0,
        x1,
        z0,
        z1,
        Math.min(c, (x1 - x0) / 2.5, (z1 - z0) / 2.5),
      ).map(([x, z]): Vec3 => [x, y, z]),
    ),
    { bevel, cuts, gap: 0.34 },
  );

/** Hull of right-side points, mirrored for the left side. */
export const wing = (
  s: Side,
  points: readonly Vec3[],
  bevel = 0.34,
  cuts: IPlating['cuts'] = [],
): Mesh => {
  // Cut on the right side, then mirror: seams are given for the right.
  const made = plates(points, { bevel, cuts, gap: 0.32, depth: 0.5 });
  return s > 0 ? made : mirrorX(made);
};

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

/** Turns about the X axis through [y, z]; positive degrees lean the top back. */
export const pitch = (mesh: Mesh, y: number, z: number, deg: number): Mesh =>
  place(place(mesh, { at: [0, -y, -z] }), { at: [0, y, z], rot: [deg, 0, 0] });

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

/** The largest flat face of a mesh that looks toward `want`: its middle, size
 * and a placer for details made facing +Y, moved right and up on the face. */
export function on(
  mesh: Mesh,
  want: Vec3,
  up: Vec3 = [0, 0, 1],
): { w: number; h: number; put: (m: Mesh, x?: number, z?: number) => Mesh } {
  const aim = unit(want);
  const found = new Map<string, { n: Vec3; area: number; points: Vec3[] }>();
  for (const t of mesh) {
    const c = cross(sub(t[1], t[0]), sub(t[2], t[0]));
    const size = Math.hypot(...c);
    if (size < 1e-6 || dot(c, aim) < size * 0.5) continue;
    const n = mul(c, 1 / size);
    const key = [...n, dot(n, t[0])].map((v) => v.toFixed(2)).join();
    const face = found.get(key) ?? { n, area: 0, points: [] };
    face.area += (size / 2) * dot(n, aim) ** 4;
    face.points.push(...t);
    found.set(key, face);
  }
  // Seam walls lie inside the hull, so only planes with nothing beyond count.
  const best = [...found.values()]
    .filter(({ n, points }) => {
      const d = dot(n, points[0]) + 0.02;
      return mesh.every((t) => t.every((v) => dot(n, v) <= d));
    })
    .sort((a, b) => b.area - a.area)[0];
  if (!best) throw Error(`on: no face looks toward ${want.join(', ')}`);
  const top = unit(sub(up, mul(best.n, dot(up, best.n))));
  const right = cross(best.n, top);
  const span = (axis: Vec3): Point2 => {
    const at = best.points.map((p) => dot(p, axis));
    return [Math.min(...at), Math.max(...at)];
  };
  const [x0, x1] = span(right);
  const [z0, z1] = span(top);
  const middle = add(
    mul(best.n, dot(best.n, best.points[0])),
    add(mul(right, (x0 + x1) / 2), mul(top, (z0 + z1) / 2)),
  );
  return {
    w: x1 - x0,
    h: z1 - z0,
    put: (m, x = 0, z = 0) =>
      facePart(add(middle, add(mul(right, x), mul(top, z))), best.n, m, up),
  };
}

/** Flat plate with cut corners, facing +Y, its foot sunk in the armour. */
export const panel = (w: number, h: number, t = 0.4, c = 0.8): Mesh =>
  extrude(octagon(w, h, c), -0.6, t, Math.min(0.2, t / 2));

/** Bolt head facing +Y. */
export const bolt = (r = 0.45, t = 0.35): Mesh =>
  place(drum(r, t + 0.5, 8), { at: [0, -0.5, 0] });
