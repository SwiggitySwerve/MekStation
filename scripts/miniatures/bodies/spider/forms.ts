import type { Mesh, Vec3 } from '../mesh';

import { plates, loft, type Level, round } from '../sculpt';
import { hull } from '../solids';

export const shell = (levels: Level[], bevel = 0.55): Mesh =>
  plates(loft(levels), { bevel });

export const oval = (c: Vec3, radii: Vec3): Mesh =>
  hull(round(c, radii).dome(-90, 24, 12));

// Rings with broad flats across the front and sides. A shift in y sets the
// changing depth of the chest and the bulge behind the knee.
type Ring = [
  z: number,
  halfWidth: number,
  back: number,
  front: number,
  x?: number,
];
export function form(rows: Ring[], flat = 0.36): Mesh {
  return hull(
    rows.flatMap(([z, w, b, f, x = 0]) => {
      const m = (b + f) / 2,
        d = (f - b) / 2;
      const arc = [
        [flat, 1],
        [0.74, 0.84],
        [0.94, 0.55],
        [1, 0.24],
      ];
      const points: Vec3[] = [];
      for (const s of [-1, 1])
        for (const t of [-1, 1])
          for (const [u, v] of arc)
            points.push([x + s * w * u, m + t * d * v, z]);
      return points;
    }),
  );
}

// Skin a succession of equal-sized rings. Connecting corresponding edges
// retains undercuts at the brow, visor and flared ankle.
export { loft as sweep } from '../solids';
