import type { Mesh, Vec3 } from '../mesh';
import type { IPlane } from '../plates';

import { type Level, loft, plates } from '../sculpt';
import { cutRect, extrude } from '../shapes';

/** Plates over a core with the seams this body uses throughout. */
export function skin(points: Vec3[], bevel: number, cuts: IPlane[]): Mesh {
  return plates(points, {
    bevel,
    cuts,
    gap: 0.27,
    depth: 0.48,
    coreBevel: 0.13,
  });
}

export function shell(rows: Level[], bevel = 0.31, cuts: IPlane[] = []): Mesh {
  return skin(loft(rows), bevel, cuts);
}

// Transverse sections listed from the breech or back towards the nose.
export function fairing(
  rows: Level[],
  bevel = 0.32,
  cuts: IPlane[] = [],
): Mesh {
  return skin(
    loft(rows).map(([x, z, y]): Vec3 => [x, y, z]),
    bevel,
    cuts,
  );
}

export function bezel(
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  depth: number,
  c = 0.8,
): Mesh {
  return extrude(
    cutRect(x - w / 2, x + w / 2, z - h / 2, z + h / 2, c),
    y - 0.55,
    y + depth,
    0.19,
  );
}
