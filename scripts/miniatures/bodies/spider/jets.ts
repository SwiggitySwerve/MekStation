import {
  type AddPart,
  type Mesh,
  type Vec3,
  add,
  mapVertices,
  mul,
} from '../mesh';
import { facePart, type Side } from '../shapes';
import { lathe, loft, place } from '../solids';

// World-space outlet centres and exhaust directions, after the torso leans.
// The higher bells sit farther aft to keep exhaust clear of the next row.
const banks = [
  // Keep the upper bells under the lowered arches and clear of the middle row.
  { level: 'top', x: 4.38, y: -12.3, z: 84.4, down: 38, out: 2, scale: 0.79 },
  {
    level: 'middle',
    x: 9.2,
    y: -10.4,
    z: 76.5,
    down: 38,
    out: 18,
    scale: 1.02,
  },
  { level: 'lower', x: 5.1, y: -9.2, z: 67.5, down: 40, out: 5, scale: 0.92 },
  // The last pair steps forward, under the cups of the row above.
  { level: 'waist', x: 6.2, y: -6.5, z: 60.2, down: 42, out: 10, scale: 0.77 },
];
const LENGTH = 7.2;
function jetAxis(down: number, out: number, s: Side): Vec3 {
  const d = (down * Math.PI) / 180,
    a = (out * Math.PI) / 180;
  return [
    s * Math.sin(a) * Math.cos(d),
    -Math.cos(a) * Math.cos(d),
    -Math.sin(d),
  ];
}

/** A smooth bell whose lip is shaped into six broad petals. */
const petalled = (profile: [number, number][]): Mesh =>
  mapVertices(lathe(profile, 48), ([x, y, z]) => {
    const valley = Math.sin(3 * Math.atan2(z, x)) ** 2;
    const lip = Math.min(1, Math.max(0, (y - 5.9) / 0.9));
    const r = 1 - 0.1 * lip * valley;
    return [x * r, y - 0.25 * lip * valley, z * r];
  });

/** One bend of a band: its inner line, its thickness and its reach along Y. */
export type Bend = readonly [
  x: number,
  z: number,
  thick: number,
  y0: number,
  y1: number,
];

/** A chamfered band bent through the XZ plane. It thickens to the right of
 * its line and may taper or shift along Y from bend to bend. */
export function band(bends: readonly Bend[], chamfer: number): Mesh {
  const along = bends.slice(1).map(([x, z], i) => {
    const d = [x - bends[i][0], z - bends[i][1]],
      l = Math.hypot(d[0], d[1]);
    return [d[0] / l, d[1] / l];
  });
  return loft(
    bends.map(([x, z, thick, y0, y1], i) => {
      const a = along[Math.max(0, i - 1)],
        b = along[Math.min(along.length - 1, i)];
      const k = thick / (1 + a[0] * b[0] + a[1] * b[1]);
      const n = [(a[1] + b[1]) * k, -(a[0] + b[0]) * k];
      const at = (t: number, y: number): Vec3 => [
        x + n[0] * t,
        y,
        z + n[1] * t,
      ];
      const c = Math.min(chamfer, thick * 0.3),
        u = c / thick;
      return [
        at(u, y0),
        at(1 - u, y0),
        at(1, y0 + c),
        at(1, y1 - c),
        at(1 - u, y1),
        at(u, y1),
        at(0, y1 - c),
        at(0, y0 + c),
      ];
    }),
  );
}

/** A slim cup around the underside of a bell, from its inboard side to its
 * outboard side, where it runs up and forward along the bell. */
const cup = (s: Side): Mesh =>
  band(
    Array.from({ length: 9 }, (_, i): Bend => {
      const t = i / 8,
        turn = ((-122 + 127 * t) * Math.PI) / 180;
      const thick = 0.6 + 0.95 * Math.sin(Math.PI * (t * 0.8 + 0.1));
      const back = 3.6 * Math.max(0, t - 0.5);
      // Local +X points to the unit's left on both sides.
      return [
        -s * 3.7 * Math.cos(turn),
        3.7 * Math.sin(turn),
        thick,
        4.2 - back,
        8.2 - back,
      ];
    }).sort((p, q) => p[0] - q[0]),
    0.3,
  );

export function jets(part: AddPart, s: Side): void {
  const side = s > 0 ? 'rt-' : 'lt-';
  for (const { level, x, y, z, down, out, scale } of banks) {
    const axis = jetAxis(down, out, s);
    const root = add([x * s, y, z], mul(axis, -LENGTH * scale));
    const seat = (mesh: Mesh) => facePart(root, axis, place(mesh, { scale }));
    const name = side + 'frame-jet-' + level;
    // The waist nozzles hang lowest and need a longer neck to reach the pack.
    const neck = level === 'waist' ? 2.6 : 0.6;
    part(
      name,
      seat(
        petalled([
          [0, -neck],
          [2.4, -neck],
          [2.6, 0],
          [3.5, 1.2],
          [4.05, 2.4],
          [4.22, 3.7],
          [4.15, 5.1],
          [4.3, 5.9],
          [4.3, LENGTH],
          [3.15, LENGTH],
          [2.95, 6.6],
          [2.7, 4.6],
          [0, 4.6],
        ]),
      ),
    );
    part(
      name + '-glass-throat',
      seat(
        petalled([
          [0, 4.4],
          [2.8, 4.4],
          [2.98, 5.95],
          [2.78, 6.05],
          [2.2, 5],
          [0, 5],
        ]),
      ),
    );
    if (level === 'lower')
      part(side + 'exhaust-cradle', facePart(root, axis, cup(s)));
  }
}
