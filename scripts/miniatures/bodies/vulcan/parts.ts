import type { Mesh, Vec3 } from '../mesh';
import type { Side } from '../shapes';

import { drum, loft, place } from '../solids';

/** Joint drum facing forward, centred on the socket. */
export function socket([x, y, z]: Vec3, radius: number, length: number): Mesh {
  return place(drum(radius, length, 20), { at: [x, y - length / 2, z] });
}

export type Section = [
  x: number,
  back: number,
  front: number,
  bottom: number,
  top: number,
];

/** Loft a wing or shoulder cap through bevelled cross sections along X. */
export function wing(
  sections: readonly Section[],
  side: Side,
  bevel: number,
): Mesh {
  return loft(
    sections.map(([x, y0, y1, z0, z1]) => {
      const k = Math.min(bevel, (y1 - y0) / 3, (z1 - z0) / 3);
      return [
        [y0 + k, z0],
        [y1 - k, z0],
        [y1, z0 + k],
        [y1, z1 - k],
        [y1 - k, z1],
        [y0 + k, z1],
        [y0, z1 - k],
        [y0, z0 + k],
      ].map(([y, z]): Vec3 => [x * side, y, z]);
    }),
  );
}
