import {
  mul,
  unit,
  type AddPart,
  type Mesh,
  type Point2,
  type Vec3,
} from '../mesh';
import {
  alongLine,
  bevelled,
  inset,
  planesOf,
  type IPlane,
  type IPlating,
} from '../plates';
import { at, loft, neg, plates, vent, X, Y, Z, type Level } from '../sculpt';
import { box, cutRect, facePart, type Side } from '../shapes';
import { lathe, place } from '../solids';

/** Beveled shell through stacked cut-corner rectangles. */
export const shell = (levels: readonly Level[], options: IPlating = {}): Mesh =>
  plates(loft(levels), { bevel: 0.4, ...options });

/** Beveled shell through [y, x0, x1, z0, z1, corner] sections along +Y. */
export const tunnel = (
  levels: readonly Level[],
  options: IPlating = {},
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
    { bevel: 0.4, ...options },
  );

/** Beveled plate with a side-view outline [[y, z], ...] from x0 to x1. */
export const profile = (
  x0: number,
  x1: number,
  outline: readonly Point2[],
  options: IPlating = {},
): Mesh =>
  plates(
    outline.flatMap(([y, z]): Vec3[] => [
      [x0, y, z],
      [x1, y, z],
    ]),
    { bevel: 0.4, ...options },
  );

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

/** One armour plate of a strap: a side-view line of outer edges bent around
 * `c`. Its long edges fall away by `crown`, so the strap is round across. */
export function band(
  x0: number,
  x1: number,
  outer: readonly Point2[],
  c: Point2,
  { thick = 4, crown = 1.3, edge = 2 } = {},
): Mesh {
  const toward = ([y, z]: Point2, by: number): Point2 => {
    const l = Math.hypot(c[0] - y, c[1] - z);
    const k = Math.min(by / l, 0.9);
    return [y + (c[0] - y) * k, z + (c[1] - z) * k];
  };
  const put = (x: number, [y, z]: Point2): Vec3 => [x, y, z];
  return plates(
    outer.flatMap((p) => [
      put(x0 + edge, p),
      put(x1 - edge, p),
      put(x0, toward(p, crown)),
      put(x1, toward(p, crown)),
      put(x0, toward(p, thick)),
      put(x1, toward(p, thick)),
    ]),
    { bevel: 0.35 },
  );
}

/** Plate on the side of a leg or arm: a side-view outline at x0, drawn in by
 * `taper` toward its middle at x1, so that every face stays flat. */
export function slab(
  x0: number,
  x1: number,
  outline: readonly Point2[],
  taper = 0.86,
  bevel = 0.4,
): Mesh {
  const n = outline.length;
  const my = outline.reduce((sum, [y]) => sum + y / n, 0);
  const mz = outline.reduce((sum, [, z]) => sum + z / n, 0);
  return plates(
    outline.flatMap(([y, z]): Vec3[] => [
      [x0, y, z],
      [x1, my + (y - my) * taper, mz + (z - mz) * taper],
    ]),
    { bevel },
  );
}

type Bounds = readonly [number, number, number, number, number, number];

/** The box [x0, x1, y0, y1, z0, z1] trimmed by planes: only clean flat faces. */
export const solid = (
  [x0, x1, y0, y1, z0, z1]: Bounds,
  keep: readonly IPlane[],
  options: IPlating = {},
): Mesh =>
  plates(
    [x0, x1].flatMap((x) =>
      [y0, y1].flatMap((y): Vec3[] => [
        [x, y, z0],
        [x, y, z1],
      ]),
    ),
    { bevel: 0.4, gap: 0.3, keep, ...options },
  );

/** The two planes of a mirrored pair: `n` leans to +X and to -X. */
export const pair = (p: Vec3, n: Vec3): IPlane[] => [
  at(p, n),
  at([-p[0], p[1], p[2]], [-n[0], n[1], n[2]]),
];

interface ISlot {
  readonly x: Point2;
  readonly z: Point2;
  /** Only what lies in front of this depth is cut. */
  readonly from: number;
}

/** A solid with a rectangular cut-out in its front and no seam around it.
 * `bed` is the dark floor of the cut-out; `cuts` still part the armour. */
export function slotted(
  points: readonly Vec3[],
  { x, z, from }: ISlot,
  { cuts = [], gap = 0.3, depth = 0.8, bevel = 0.35 }: IPlating = {},
): { armor: Mesh; bed: Mesh } {
  const whole = planesOf(points);
  const form = planesOf(bevelled(whole, bevel).flat());
  const front = [...form, neg(Y(from))];
  const middle = [...front, neg(Z(z[0])), Z(z[1])];
  let cells = [
    [...form, Y(from)],
    [...front, Z(z[0])],
    [...front, neg(Z(z[1]))],
    [...middle, X(x[0])],
    [...middle, neg(X(x[1]))],
  ];
  for (const { n, d } of cuts)
    cells = cells.flatMap((cell) => [
      [...cell, { n, d: d - gap / 2 }],
      [...cell, { n: mul(n, -1), d: -d - gap / 2 }],
    ]);
  return {
    armor: [
      ...bevelled(inset(whole, depth), 0.2),
      ...cells.flatMap((cell) => bevelled(cell, 0)),
    ],
    bed: bevelled(
      [
        ...inset(whole, depth - 0.15),
        neg(Y(from + 0.1)),
        X(x[1] - 0.03),
        neg(X(x[0] + 0.03)),
        Z(z[1] - 0.03),
        neg(Z(z[0] + 0.03)),
      ],
      0,
    ),
  };
}

/** An opening on a face: a thin raised plate with a dark bed and n slats, or
 * no slats for a small window. */
export function grille(
  part: AddPart,
  name: string,
  p: Vec3,
  dir: Vec3,
  [w, h]: Point2,
  n = 0,
  up?: Vec3,
): void {
  const plate = (a: number, b: number, back: number, t: number, c: number) =>
    facePart(p, dir, box(-a / 2, a / 2, back, t, -b / 2, b / 2, c), up);
  part(name + '-rim', plate(w, h, -0.7, 0.35, 0.15));
  part(`frame-${name}-bed`, plate(w - 0.9, h - 0.9, -1.3, 0.42, 0.05));
  if (n)
    part(
      name + '-slats',
      place(vent(p, dir, w - 0.5, h - 1, n, up), { at: mul(unit(dir), 0.2) }),
    );
}

/** Round boss facing +Y: a rim around a flat cap. */
export const boss = (r: number, t: number, segs = 20): Mesh =>
  lathe(
    [
      [0, -1],
      [r, -1],
      [r, t - 0.3],
      [r - 0.3, t],
      [r * 0.72, t],
      [r * 0.66, t - 0.3],
      [0, t - 0.3],
    ],
    segs,
  );
