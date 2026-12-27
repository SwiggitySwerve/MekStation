/**
 * Single closed shells that a convex hull cannot make: a launcher face with
 * real tubes, and a concave extrusion.
 */
import { ShapeUtils, Vector2 } from 'three';

import {
  add,
  cross,
  dot,
  lerp,
  sub,
  type Mesh,
  type Point2,
  type Vec3,
} from './mesh';

/** The four corners of an x-z rectangle in the plane at y. */
export const yRect = (
  xa: number,
  xb: number,
  za: number,
  zb: number,
  y: number,
): Vec3[] => [
  [xa, y, za],
  [xb, y, za],
  [xb, y, zb],
  [xa, y, zb],
];

/** Add a triangle wound so its normal agrees with `want`. */
export function facing(out: Mesh, a: Vec3, b: Vec3, c: Vec3, want: Vec3): void {
  const n = cross(sub(b, a), sub(c, a));
  out.push(dot(n, want) >= 0 ? [a, b, c] : [a, c, b]);
}

/** Faces at height y over a front-view outline and its holes, facing +Y. */
export function cover(
  out: Mesh,
  outer: readonly Point2[],
  holes: readonly (readonly Point2[])[],
  y: number,
): void {
  const flat = (p: Point2): Vector2 => new Vector2(...p);
  const points = [outer, ...holes].flat();
  for (const face of ShapeUtils.triangulateShape(
    outer.map(flat),
    holes.map((h) => h.map(flat)),
  )) {
    const [a, b, c] = face.map((i): Vec3 => [points[i][0], y, points[i][1]]);
    facing(out, a, b, c, [0, 1, 0]);
  }
}

/** A missile box with blind tubes in its front (+Y) face.
 * wells: [[x, z, radius], ...] in body coordinates. */
export function rack(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  wells: ReadonlyArray<readonly [number, number, number]>,
  depth = 1.8,
  c = 0.45,
  segs = 14,
): Mesh {
  if (!(x1 > x0 && y1 > y0 && z1 > z0))
    throw Error(
      `rack: spans ${x0}..${x1}, ${y0}..${y1}, ${z0}..${z1} must increase`,
    );
  if (wells.length && !(depth > 0 && depth < y1 - y0))
    throw Error(
      `rack: tube depth ${depth} must be more than 0 and less than the box depth ${y1 - y0}`,
    );
  const out: Mesh = [];
  const quad = (a: Vec3, b: Vec3, d: Vec3, e: Vec3, want: Vec3): void => {
    facing(out, a, b, d, want);
    facing(out, a, d, e, want);
  };
  const front = yRect(x0 + c, x1 - c, z0 + c, z1 - c, y1);
  const lip = yRect(x0, x1, z0, z1, y1 - c);
  const back = yRect(x0, x1, z0, z1, y0);
  const mid: Vec3 = [(x0 + x1) / 2, 0, (z0 + z1) / 2];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const centre = lerp(lip[i], lip[j], 0.5);
    const want: Vec3 = [centre[0] - mid[0], 0, centre[2] - mid[2]];
    quad(front[i], front[j], lip[j], lip[i], add(want, [0, 0.5, 0]));
    quad(lip[i], lip[j], back[j], back[i], want);
  }
  quad(back[0], back[1], back[2], back[3], [0, -1, 0]);
  const holes = wells.map(([x, z, r]) =>
    Array.from({ length: segs }, (_, i): Vec3 => {
      const a = (i / segs) * 2 * Math.PI;
      return [x + r * Math.cos(a), y1, z + r * Math.sin(a)];
    }),
  );
  const flat = (p: Vec3): Point2 => [p[0], p[2]];
  cover(
    out,
    front.map(flat),
    holes.map((h) => h.map(flat)),
    y1,
  );
  wells.forEach(([x, z], w) => {
    const ring = holes[w];
    const floor = ring.map((p): Vec3 => [p[0], y1 - depth, p[2]]);
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs;
      const m = lerp(ring[i], ring[j], 0.5);
      quad(ring[i], ring[j], floor[j], floor[i], [x - m[0], 0, z - m[2]]);
      facing(out, [x, y1 - depth, z], floor[i], floor[j], [0, 1, 0]);
    }
  });
  return out;
}

/** A front-view outline [[x, z], ...], which may be concave, extruded straight
 * from y0 to y1. */
export function prism(
  outline: readonly Point2[],
  y0: number,
  y1: number,
): Mesh {
  if (!(y1 > y0)) throw Error(`prism: span ${y0}..${y1} must increase`);
  const out: Mesh = [];
  const n = outline.length;
  const area = outline.reduce(
    (sum, [x, z], i) =>
      sum + x * outline[(i + 1) % n][1] - outline[(i + 1) % n][0] * z,
    0,
  );
  const at = ([x, z]: Point2, y: number): Vec3 => [x, y, z];
  for (const [i, j, k] of ShapeUtils.triangulateShape(
    outline.map(([x, z]) => new Vector2(x, z)),
    [],
  )) {
    const [a, b, c] = [outline[i], outline[j], outline[k]];
    facing(out, at(a, y1), at(b, y1), at(c, y1), [0, 1, 0]);
    facing(out, at(a, y0), at(b, y0), at(c, y0), [0, -1, 0]);
  }
  outline.forEach((p, i) => {
    const q = outline[(i + 1) % n];
    const s = Math.sign(area);
    const want: Vec3 = [s * (q[1] - p[1]), 0, -s * (q[0] - p[0])];
    facing(out, at(p, y0), at(q, y0), at(q, y1), want);
    facing(out, at(p, y0), at(q, y1), at(p, y1), want);
  });
  return out;
}
