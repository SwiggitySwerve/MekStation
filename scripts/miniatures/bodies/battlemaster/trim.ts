/** Raised rims, panels and facet frames shared by the BattleMaster's parts. */
import {
  add,
  cross,
  dot,
  mul,
  sub,
  unit,
  type AddPart,
  type Mesh,
  type Point2,
  type Vec3,
} from '../mesh';
import { bevelled, planesOf } from '../plates';
import { cutRect, facePart, mirrorX } from '../shapes';
import { loft } from '../solids';

/** The point at (x, z) of the plane through a, b and c: keeps a facet with
 * four corners flat. */
export const flat = (a: Vec3, b: Vec3, c: Vec3, x: number, z: number): Vec3 => {
  const n = cross(sub(b, a), sub(c, a));
  return [x, a[1] - (n[0] * (x - a[0]) + n[2] * (z - a[2])) / n[1], z];
};

/** A face through three corners: its outward direction, and the point `along`
 * the edge from a to b and `off` from that edge toward c, in body units. `up`
 * lies in the face and points back at the edge. */
export function facet(
  a: Vec3,
  b: Vec3,
  c: Vec3,
): { n: Vec3; up: Vec3; on: (along: number, off: number) => Vec3 } {
  const u = unit(sub(b, a));
  const raw = unit(cross(u, sub(c, a)));
  // Every facet used here looks forward.
  const n = raw[1] < 0 ? mul(raw, -1) : raw;
  const side = cross(u, n);
  const up = dot(side, sub(c, a)) > 0 ? mul(side, -1) : side;
  return {
    n,
    up,
    on: (along, off) => add(a, add(mul(u, along), mul(up, -off))),
  };
}

const prism = (outline: readonly Point2[], y0: number, y1: number): Vec3[] =>
  outline.flatMap(([x, z]): Vec3[] => [
    [x, y0, z],
    [x, y1, z],
  ]);

/** A convex outline moved inward by `by`, corner for corner. */
function shrink(outline: readonly Point2[], by: number): Point2[] {
  const n = outline.length;
  const area = outline.reduce((sum, [x, z], i) => {
    const [u, v] = outline[(i + 1) % n];
    return sum + x * v - u * z;
  }, 0);
  const k = by * Math.sign(area);
  // Each side as [a, b, c] with a x + b z = c, already moved.
  const sides = outline.map(([x, z], i) => {
    const [u, v] = outline[(i + 1) % n];
    const l = Math.hypot(u - x, v - z);
    const [a, b] = [(z - v) / l, (u - x) / l];
    return [a, b, a * x + b * z + k] as const;
  });
  return sides.map(([c, d, q], i) => {
    const [a, b, p] = sides[(i + n - 1) % n];
    const w = a * d - b * c;
    return [(p * d - b * q) / w, (a * q - p * c) / w];
  });
}

/** A raised border around a sunken field, one closed ring. The outline faces
 * +Y; both rims of the border are bevelled. */
export function rim(
  outline: readonly Point2[],
  y0: number,
  y1: number,
  width: number,
  bevel = Math.min(0.16, width * 0.3),
): Mesh {
  const ring = (by: number, y: number): Vec3[] =>
    shrink(outline, by).map(([x, z]) => [x, y, z]);
  return loft(
    [
      ring(0, y0),
      ring(0, y1 - bevel),
      ring(bevel, y1),
      ring(width - bevel, y1),
      ring(width, y1 - bevel),
      ring(width, y0),
    ],
    true,
  );
}

/** A flat plate of any convex outline, facing +Y. */
export const plate = (
  outline: readonly Point2[],
  y0: number,
  y1: number,
  bevel = 0.2,
): Mesh => bevelled(planesOf(prism(outline, y0, y1)), bevel);

/** Rectangle with cut corners about its own middle. */
export const oct = (w: number, h: number, c: number): Point2[] =>
  cutRect(-w / 2, w / 2, -h / 2, h / 2, c);

/** A border lying on a face: where, which way it looks, outline, thickness. */
export const framed = (
  p: Vec3,
  dir: Vec3,
  outline: readonly Point2[],
  { t = 0.4, width = 0.5, up }: { t?: number; width?: number; up?: Vec3 } = {},
): Mesh => facePart(p, dir, rim(outline, -0.6, t, width), up);

/** A plate lying on a face. */
export const panel = (
  p: Vec3,
  dir: Vec3,
  outline: readonly Point2[],
  { t = 0.35, up }: { t?: number; up?: Vec3 } = {},
): Mesh => facePart(p, dir, plate(outline, -0.6, t), up);

/** Adds a right-side mesh to `right` and its mirror image to `left`. */
export const both =
  (part: AddPart, right: string, left: string): AddPart =>
  (name, mesh) => {
    part(right + name, mesh);
    part(left + name, mirrorX(mesh));
  };
