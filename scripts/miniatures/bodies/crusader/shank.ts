import type { AddPart, Vec3 } from '../mesh';

import { at, tile, X } from '../sculpt';
import { place } from '../solids';
import { armour, grille, shell } from './form';

/** Side outline of the calf housing: forward, up the shin. */
const outline: readonly (readonly [number, number])[] = [
  [3.4, 23.6],
  [-2.4, 24.4],
  [-9, 18.8],
  [-13, 11.8],
  [-12.6, 6.6],
  [-7.6, 3.6],
  [4.2, 4.4],
  [6.3, 7],
  [6.1, 13.5],
];

const housing = (x0: number, x1: number, bend: number, deep = 1): Vec3[] =>
  outline.flatMap(([y, z]): Vec3[] => {
    const yy = y < 0 ? y * deep : y;
    const k = (v: number, mid: number): number =>
      v - Math.sign(v - mid) * Math.min(bend, Math.abs(v - mid));
    return [
      [x0, yy, z],
      [x1 - bend, yy, z],
      [x1, k(yy, -3), k(z, 13)],
    ];
  });

/** Shin, tall split knee guard and flat-sided calf housings, built up +Z from
 * the ankle with +X outboard. */
export function shank(put: AddPart): void {
  put(
    'greave',
    shell(
      [
        [4.6, -4.7, 4.6, -4.6, 6.2, 1.2],
        [7.6, -5.7, 5.3, -6.4, 8.9, 1.5],
        [12, -5.9, 5.5, -7, 9.4, 1.5],
        [23.4, -5.4, 5.3, -5, 8.8, 1.4],
        [25.6, -4.8, 4.8, -4, 7.6, 1.2],
      ],
      [at([0, 9, 11.9], [0, -0.04, 1])],
    ),
  );
  for (const x of [-2.2, 1.9])
    put(
      'frame-shin-notch-' + (x < 0 ? 'inner' : 'outer'),
      tile([x, 9.3, 11.75], [0, 1, 0.02], 0.95, 1.05, 0.12, 0.05),
    );
  put(
    'knee-guard',
    shell(
      [
        [23, -4.6, 4.6, 3, 8.6, 1.2],
        [25.6, -5.5, 5.5, 1.8, 11.2, 1.7],
        [31.6, -5.1, 5.1, 3.6, 12, 1.6],
        [33.6, -4.5, 4.5, 5, 11.2, 1.4],
      ],
      [X(1.1)],
    ),
  );
  put(
    'knee-point',
    shell(
      [
        [32.6, -4.1, 4.1, 5.2, 11.2, 1.2],
        [35, -3.9, 3.9, 5.3, 11, 1.2],
        [43.2, -2.6, 2.6, 5.6, 8.8, 0.8],
      ],
      [X(1.1)],
      0.28,
    ),
  );
  // The knee guard's roots run back beside the pivot.
  put(
    'knee-brace',
    shell([
      [21.6, -5, 5, -3.6, 5, 1],
      [25, -4.7, 4.7, -2.6, 6, 1],
      [29.4, -4.3, 4.3, 1.8, 6, 0.8],
    ]),
  );
  const seam = at([0, -4, 12.9], [0, 0.1, 1]);
  put('calf', armour(housing(1.5, 9.5, 1.15), [seam]));
  put(
    'calf-inner',
    armour(
      housing(1.5, 7.7, 1.1, 0.82).map(([x, y, z]): Vec3 => [-x, y, z]),
      [seam],
    ),
  );
  // A clasp crosses the seam at the front edge.
  put(
    'calf-clasp',
    place(
      shell([
        [9.6, 5.2, 8.9, 2.2, 7.3, 0.6],
        [11, 5.2, 9.5, 2.2, 7.5, 0.7],
        [14.4, 5.2, 9.5, 2.2, 7.3, 0.7],
        [15.6, 5.2, 8.9, 2.2, 6.7, 0.6],
      ]),
      {},
    ),
  );
  grille(put, 'calf-vent-upper', [9.45, -3.4, 17.4], [1, 0, 0], [7.2, 4.4]);
  grille(put, 'calf-vent-lower', [9.45, -4.2, 8.5], [1, 0, 0], [7.8, 4.2]);
  put(
    'frame-calf-window-upper',
    tile([7.3, 5.05, 18.6], [0.25, 1, 0.22], 1.6, 3.6, 0.12, 0.05),
  );
  grille(
    put,
    'calf-inner-vent-upper',
    [-7.65, -2.2, 17.2],
    [-1, 0, 0],
    [6.2, 4],
  );
  grille(
    put,
    'calf-inner-vent-lower',
    [-7.65, -3.2, 8.6],
    [-1, 0, 0],
    [6.6, 3.9],
  );
  put(
    'frame-calf-core',
    shell([
      [5.4, -2.4, 2.4, -9, -4, 0.6],
      [11.6, -2.4, 2.4, -9.7, -4, 0.6],
      [19.6, -2.4, 2.4, -6.6, -3, 0.6],
    ]),
  );
}
