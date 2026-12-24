import { mapVertices, type AddPart, type Mesh, type Vec3 } from '../mesh';
import { loft, plates, tile, vent, type Level } from '../sculpt';
import { facePart } from '../shapes';
import { lathe } from '../solids';

type Cuts = NonNullable<Parameters<typeof plates>[1]>['cuts'];

/** Crisp plates with thin seams along the planes of `cuts`. */
export const armour = (
  points: readonly Vec3[],
  cuts: Cuts = [],
  bevel = 0.32,
): Mesh =>
  plates(points, { bevel, gap: 0.36, depth: 0.55, coreBevel: 0, cuts });

export const shell = (levels: Level[], cuts: Cuts = [], bevel = 0.32): Mesh =>
  armour(loft(levels), cuts, bevel);

// Shift the upper body's weight toward the forward foot and lower the left shoulder.
const lean = (-4 * Math.PI) / 180;
const roll = (-3.5 * Math.PI) / 180;
export function poised([x, y, z]: Vec3): Vec3 {
  const h = z - 63;
  const u = x * Math.cos(roll) + h * Math.sin(roll);
  const v = h * Math.cos(roll) - x * Math.sin(roll);
  return [
    u,
    y * Math.cos(lean) - v * Math.sin(lean),
    63 + v * Math.cos(lean) + y * Math.sin(lean),
  ];
}
export const tilt = (m: Mesh): Mesh => mapVertices(m, poised);

// Sections across the forearm or chest in the XZ plane, from back to front.
type Section = [
  y: number,
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  cut: number,
];
export const facing = (
  sections: Section[],
  cuts: Cuts = [],
  bevel = 0.32,
): Mesh =>
  armour(
    loft(sections).map(([x, z, y]): Vec3 => [x, y, z]),
    cuts,
    bevel,
  );

/** An armoured pivot cap with a sunken face and one slot across it. */
export function hub(
  part: AddPart,
  name: string,
  at: Vec3,
  dir: Vec3,
  r: number,
  up?: Vec3,
): void {
  const put = (tag: string, m: Mesh): void =>
    part(tag, facePart(at, dir, m, up));
  put(
    name,
    lathe(
      [
        [0, -0.65],
        [r, -0.65],
        [r, 0.55],
        [r * 0.9, 1],
        [r * 0.68, 1],
        [r * 0.6, 0.3],
        [0, 0.3],
      ],
      18,
    ),
  );
  put(
    'frame-' + name + '-slot',
    tile([0, 0.3, 0], [0, 1, 0], r * 0.95, r * 0.2, 0.3, 0.1),
  );
}

/** A round lamp or bolt socket: a rim around a sunken dark lens. */
export function socket(
  part: AddPart,
  name: string,
  at: Vec3,
  dir: Vec3,
  r: number,
): void {
  part(
    name,
    facePart(
      at,
      dir,
      lathe(
        [
          [r * 0.66, -0.4],
          [r, -0.4],
          [r, 0.18],
          [r * 0.9, 0.34],
          [r * 0.72, 0.34],
          [r * 0.66, 0.2],
          [r * 0.66, -0.4],
        ],
        12,
      ),
    ),
  );
  part(
    'frame-' + name + '-well',
    facePart(
      at,
      dir,
      lathe(
        [
          [0, -0.5],
          [r * 0.74, -0.5],
          [r * 0.74, 0.08],
          [0, 0.08],
        ],
        12,
      ),
    ),
  );
}

/** A framed opening: dark bed, thin rim, a plain door and a slatted half. */
export function grille(
  part: AddPart,
  name: string,
  at: Vec3,
  dir: Vec3,
  [w, h]: readonly [number, number],
  {
    slats = 4,
    share = 0.45,
    up,
  }: { slats?: number; share?: number; up?: Vec3 } = {},
): void {
  const put = (tag: string, m: Mesh): void =>
    part(tag, facePart(at, dir, m, up));
  put('frame-' + name + '-bed', tile([0, 0, 0], [0, 1, 0], w, h, 0.12, 0.05));
  const bar = (x: number, z: number, a: number, b: number): Mesh =>
    tile([x, 0, z], [0, 1, 0], a, b, 0.5, 0.14);
  const t = 0.5;
  put(name + '-rim', [
    ...bar(0, h / 2, w + t, t),
    ...bar(0, -h / 2, w + t, t),
    ...bar(w / 2, 0, t, h - t - 0.02),
    ...bar(-w / 2, 0, t, h - t - 0.02),
  ]);
  const inner = w - t;
  const sw = inner * share;
  put(
    name + '-slats',
    vent([-inner / 2 + sw / 2, -0.12, 0], [0, 1, 0], sw - 0.25, h - t, slats),
  );
  if (share < 0.95)
    put(
      name + '-door',
      tile(
        [inner / 2 - (inner - sw) / 2, 0, 0],
        [0, 1, 0],
        inner - sw - 0.5,
        h - t - 0.45,
        0.32,
        0.14,
      ),
    );
}
