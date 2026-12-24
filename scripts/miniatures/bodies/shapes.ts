/**
 * Armour and hardware shapes in body coordinates, for any modelled body.
 */
import {
  add,
  cross,
  dot,
  lerp,
  mapVertices,
  mul,
  sub,
  unit,
  type AddPart,
  type Mesh,
  type Point2,
  type Vec3,
} from './mesh';
import { block, drum, hull, lathe, louvres, place } from './solids';

/** A side of the body: 1 is the unit's right, -1 its left. */
export type Side = 1 | -1;

/** [z, x0, x1, y0, y1] */
export type SlabLevel = [number, number, number, number, number];

/** Chamfered tapered prism from p0 to p1; s = [width across X, depth] at each
 * end. A beam that runs mostly along X (more than 0.9 of its direction, about
 * 26 degrees) takes its width across Y instead, its depth staying near Z. */
export function beam(
  p0: Vec3,
  p1: Vec3,
  s0: Point2,
  s1: Point2 = s0,
  c = 0.8,
): Mesh {
  const len = Math.hypot(...sub(p1, p0));
  if (!(len > 0)) throw Error(`beam: no length at ${p0.join(', ')}`);
  const a = unit(sub(p1, p0));
  // The width follows X, or Y for a beam that runs mostly along X.
  const axis: Vec3 = Math.abs(a[0]) > 0.9 ? [0, 1, 0] : [1, 0, 0];
  const u = unit(sub(axis, mul(a, dot(axis, a))));
  const v = cross(a, u);
  const points: Vec3[] = [];
  const ring = (t: number, [w, d]: Point2, end: number): void => {
    const o = lerp(p0, p1, t);
    // A thin rod keeps some width at its ends.
    const inset = Math.min(end, w * 0.3, d * 0.3);
    const hw = w / 2 - inset;
    const hd = d / 2 - inset;
    const k = Math.min(c, hw * 0.7, hd * 0.7);
    for (const x of [-1, 1])
      for (const y of [-1, 1])
        for (const [i, j] of [
          [hw - k, hd],
          [hw, hd - k],
        ])
          points.push(add(o, add(mul(u, x * i), mul(v, y * j))));
  };
  const e = Math.min(0.45, len / 4) / len;
  ring(0, s0, 0.35);
  ring(e, s0, 0);
  ring(1 - e, s1, 0);
  ring(1, s1, 0.35);
  return hull(points);
}

/** The outline of a rectangle with its corners cut off by c, walked once
 * around from the first corner. */
export const cutRect = (
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  c: number,
): Point2[] => [
  [x0 + c, y0],
  [x1 - c, y0],
  [x1, y0 + c],
  [x1, y1 - c],
  [x1 - c, y1],
  [x0 + c, y1],
  [x0, y1 - c],
  [x0, y0 + c],
];

/** slab() takes its corners in this order: the hull's triangles follow it, and
 * with them the bytes of every body built from slabs. */
const SLAB_ORDER = [0, 7, 5, 6, 1, 2, 4, 3];

/** Hull of horizontal chamfered rectangles. */
export function slab(levels: readonly SlabLevel[], c = 0.9): Mesh {
  const points: Vec3[] = [];
  for (const [z, x0, x1, y0, y1] of levels) {
    if (!(x1 > x0 && y1 > y0))
      throw Error(`slab: spans ${x0}..${x1}, ${y0}..${y1} must increase`);
    const k = Math.min(c, (x1 - x0) / 3, (y1 - y0) / 3);
    const ring = cutRect(x0, x1, y0, y1, k);
    for (const i of SLAB_ORDER) points.push([...ring[i], z]);
  }
  return hull(points);
}

export function box(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
  c = 0.6,
): Mesh {
  return place(block(x1 - x0, y1 - y0, z1 - z0, c), {
    at: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
  });
}

/** Name endings of a part's right and left copy. */
const SIDE_TAGS = ['-right', '-left'] as const;

/** Run once for the right side and once for the left, with the name suffix. */
export function eachSide(build: (s: Side, tag: string) => void): void {
  build(1, SIDE_TAGS[0]);
  build(-1, SIDE_TAGS[1]);
}

export const mirrorX = (mesh: Mesh): Mesh => place(mesh, { scale: [-1, 1, 1] });

/** Adds a part made for the right side on both sides. */
export const pairs =
  (
    part: AddPart,
    [right, left]: readonly [string, string] = SIDE_TAGS,
  ): AddPart =>
  (name, mesh) => {
    part(name + right, mesh);
    part(name + left, mirrorX(mesh));
  };

/** An x span given for the right side, mirrored for the left. */
export const sx = (s: Side, a: number, b: number): Point2 =>
  s > 0 ? [a, b] : [-b, -a];
/** A right-side point, mirrored for the left. */
export const mx =
  (s: Side) =>
  (p: Vec3): Vec3 => [p[0] * s, p[1], p[2]];
/** Hull of right-side points, mirrored for the left. */
export const side = (s: Side, points: readonly Vec3[]): Mesh =>
  hull(points.map(mx(s)));

/** The mean of an outline's corners. */
export const centre = (outline: readonly Point2[]): Point2 => [
  outline.reduce((n, p) => n + p[0], 0) / outline.length,
  outline.reduce((n, p) => n + p[1], 0) / outline.length,
];

/** Hull of a front-view outline [[x, z], ...] extruded from y0 to y1, its
 * front face pulled in by `taper`, over the same depth or the whole of a
 * thinner plate. Convex outline only: a notch is filled in.
 * prism() in ./concave takes a concave one. */
export function extrude(
  outline: readonly Point2[],
  y0: number,
  y1: number,
  taper = 0.6,
): Mesh {
  if (!(y1 > y0)) throw Error(`extrude: span ${y0}..${y1} must increase`);
  const [cx, cz] = centre(outline);
  const pull = ([x, z]: Point2): Point2 => {
    const d = Math.hypot(x - cx, z - cz) || 1;
    return [x - ((x - cx) / d) * taper, z - ((z - cz) / d) * taper];
  };
  return hull([
    ...outline.map(([x, z]): Vec3 => [x, y0, z]),
    ...outline.map(([x, z]): Vec3 => [x, Math.max(y0, y1 - taper), z]),
    ...outline.map(pull).map(([x, z]): Vec3 => [x, y1, z]),
  ]);
}

/** Turn a mesh about the vertical axis through (cx, cy). Positive degrees
 * swing the front toward +X. */
export function yaw(mesh: Mesh, cx: number, cy: number, deg: number): Mesh {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return mapVertices(mesh, ([x, y, z]) => [
    cx + (x - cx) * c + (y - cy) * s,
    cy - (x - cx) * s + (y - cy) * c,
    z,
  ]);
}

/** Joint drum along X, its hub facing outward (toward +X when s is 1). */
export function xdrum(
  c: Vec3,
  r: number,
  len: number,
  s: Side = 1,
  segs = 16,
): Mesh {
  return place(drum(r, len, segs), {
    at: [c[0] - (s * len) / 2, c[1], c[2]],
    rot: [0, 0, -90 * s],
  });
}

/** Joint drum standing on Z, centred on c. */
export function zdrum(c: Vec3, r: number, len: number, segs = 8): Mesh {
  return place(drum(r, len, segs), {
    at: [c[0], c[1], c[2] - len / 2],
    rot: [90, 0, 0],
  });
}

/** Surface of revolution about Z from [radius, dz] pairs. */
export function turned(c: Vec3, profile: readonly Point2[], segs = 8): Mesh {
  return place(lathe(profile, segs), { at: c, rot: [90, 0, 0] });
}

export function ball(c: Vec3, r: number, segs = 12): Mesh {
  return turned(
    c,
    [
      [0, -r],
      [r * 0.55, -r * 0.84],
      [r * 0.88, -r * 0.48],
      [r, 0],
      [r * 0.88, r * 0.48],
      [r * 0.55, r * 0.84],
      [0, r],
    ],
    segs,
  );
}

/** Raised socket collar on a front face at y, eight-sided by default for the
 * board mesh. ri must differ from any sleeve that crosses it, and the wall
 * must be wide enough for the bevels on both sides of the rim. */
export function collar(
  x: number,
  y: number,
  z: number,
  ro: number,
  ri: number,
  t = 1.2,
  segs = 8,
): Mesh {
  if (!(ri > 0 && ro - ri > 0.7))
    throw Error(`collar: radii ${ri} and ${ro} leave no wall`);
  return place(
    lathe(
      [
        [ri, -0.4],
        [ro, -0.4],
        [ro, t - 0.45],
        [ro - 0.45, t],
        [ri + 0.25, t],
        [ri, t - 0.25],
        [ri, -0.4],
      ],
      segs,
    ),
    { at: [x, y, z] },
  );
}

/** Turned gun along +Y from y. */
export function gun(
  x: number,
  y: number,
  z: number,
  profile: readonly Point2[],
): Mesh {
  return place(lathe(profile, 20), { at: [x, y, z] });
}

/** Put a part made facing +Y, its top toward +Z, onto a point so that it faces
 * along `direction`. Its top leans toward `up`: +Z, or +Y for a part that
 * faces nearly straight up or down. An `up` within about 3 degrees of the
 * direction names no side to lean to, so it gives way to that default. */
export function facePart(
  at: Vec3,
  direction: Vec3,
  mesh: Mesh,
  up?: Vec3,
): Mesh {
  const front = unit(direction);
  const hint: Vec3 =
    up && Math.hypot(...cross(unit(up), front)) > 0.05
      ? up
      : Math.abs(front[2]) > 0.9
        ? [0, 1, 0]
        : [0, 0, 1];
  const top = unit(sub(hint, mul(front, dot(hint, front))));
  const right = cross(front, top);
  return mapVertices(mesh, ([x, y, z]) =>
    add(at, add(mul(right, x), add(mul(front, y), mul(top, z)))),
  );
}

/** Chamfered annulus along +Y from y 0 to h. */
export const ring = (
  inner: number,
  outer: number,
  h: number,
  c: number,
  segs: number,
): Mesh =>
  lathe(
    [
      [inner, 0],
      [outer, 0],
      [outer, h - c],
      [outer - c, h],
      [inner + c, h],
      [inner, h - c],
      [inner, 0],
    ],
    segs,
  );

/** Gun barrel along +Y from y 0: sleeve, collar, tapered tube, muzzle ring and
 * a real bore. */
export const barrel = (
  r: number,
  len: number,
  sleeve: number,
  bore: number,
  segs: number,
): Mesh =>
  lathe(
    [
      [0, 0],
      [r * sleeve, 0],
      [r * sleeve, len * 0.26],
      [r * sleeve * 0.9, len * 0.3],
      [r * 1.05, len * 0.31],
      [r * 0.92, len * 0.84],
      [r * 1.18, len * 0.85],
      [r * 1.18, len * 0.985],
      [r * 1.05, len],
      [r * bore, len],
      [r * bore, len * 0.86],
      [0, len * 0.86],
    ],
    segs,
  );

/** Louvres centred on `at`, facing forward or back. */
export function vents(
  at: Vec3,
  w: number,
  h: number,
  n: number,
  back = false,
): Mesh {
  return place(louvres(w, h, n, 0.7), { at, rot: [0, 0, back ? 180 : 0] });
}

/** Four bars around an opening on a front face; y0 is the buried depth and y1
 * the face of the bars. */
export function frame(
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  y0: number,
  y1: number,
  w = 0.9,
): Mesh[] {
  return [
    box(x0, x1, y0, y1, z1 - w, z1, 0.3),
    box(x0, x1, y0, y1, z0, z0 + w, 0.3),
    box(x0, x0 + w, y0, y1, z0 + 0.3, z1 - 0.3, 0.3),
    box(x1 - w, x1, y0, y1, z0 + 0.3, z1 - 0.3, 0.3),
  ];
}
