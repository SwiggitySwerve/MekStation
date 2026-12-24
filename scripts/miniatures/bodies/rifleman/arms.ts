import type { AddPart } from '../mesh';

import { at, Y, Z, tile, vent } from '../sculpt';
import { box, facePart, ring, type Side, xdrum } from '../shapes';
import { drum, place } from '../solids';
import { fairing, shell } from './forms';

export function arm(part: AddPart, side: Side): void {
  const prefix = side === 1 ? 'ra-' : 'la-';
  const add: AddPart = (name, m) =>
    part(
      prefix + name,
      place(m, {
        at: [side * 29.4, 0, 75.7],
        scale: [side, 1, 1],
      }),
    );
  add('frame-pivot', xdrum([-6.6, 0, 0], 7.25, 7.5, 1, 20));
  add(
    'carriage',
    fairing(
      [
        [-19.2, -4.4, 4.8, -5.4, 4.8, 1.8],
        [-14.9, -6.2, 6.3, -7.5, 6.5, 2.3],
        [-2, -6.5, 6.6, -7.7, 7.2, 2.5],
        [10, -6.1, 6.1, -7.6, 7.4, 2.4],
        [18, -5, 5, -6.9, 6.9, 2],
      ],
      0.32,
      [Y(-10.6), at([0, 7, 0], [0, 1, 0.21])],
    ),
  );
  add(
    'breech',
    fairing(
      [
        [-19.5, 0, 5.1, -3.4, 3.4, 1.4],
        [-14, 2, 8.9, -5.4, 5.8, 1.9],
        [-7, 2.5, 8.9, -5.3, 5.6, 1.8],
        [-0.85, 2, 6.95, -3.5, 5.7, 1.25],
      ],
      0.3,
      [Z(-2.2)],
    ),
  );
  // Two equal-depth beds with a recessed seam between their inner edges.
  add(
    'upper-cradle',
    fairing(
      [
        [12, -5.9, 5.9, 0.23, 7.6, 1.42],
        [19.6, -5.4, 5.4, 0.23, 7.9, 1.36],
        [25, -4.62, 4.62, 0.23, 7.1, 1.28],
      ],
      0.23,
      [Y(20.85)],
    ),
  );
  add(
    'lower-cradle',
    fairing(
      [
        [12, -5.9, 5.9, -7.4, -0.04, 1.42],
        [19.6, -5.4, 5.4, -7.4, -0.04, 1.36],
        [25, -4.62, 4.62, -6.9, -0.04, 1.28],
      ],
      0.23,
      [Y(20.85)],
    ),
  );
  add('web', box(-4, 4, 16.5, 24.43, -1.2, 1.4, 0.16));

  add('trunnion', xdrum([-6.5, 0, 0], 7.7, 1.7, 1, 20));
  add(
    'hinge',
    facePart([6, 3.9, 0], [1, 0, 0], ring(3.05, 3.96, 1.32, 0.16, 16)),
  );
  add('frame-hinge', xdrum([6.46, 3.9, 0], 3.34, 1.14, 1, 16));
  add('axle', xdrum([6.79, 3.9, 0], 1.85, 1.16, 1, 8));
  // Rear receiver and cooling vanes along its outboard cheek.
  add(
    'frame-vent',
    tile([8.91, -10.54, 0.7], [1, 0, 0], 5.6, 5.55, 0.11, 0.18),
  );
  add('vanes', vent([8.95, -10.54, 0.7], [1, 0, 0], 5.24, 5.3, 4));
  add(
    'rear-lock',
    facePart([0, -18.9, 0], [0, -1, 0], ring(1.45, 2.23, 1.13, 0.22, 8)),
  );
  add('frame-recess', facePart([0, -19, 0], [0, -1, 0], drum(1.53, 0.62, 10)));
  add(
    'skirt',
    fairing(
      [
        [-17.6, -3.3, 3.6, -6.9, -4.7, 0.57],
        [-12, -4.6, 4.8, -8.25, -4, 0.7],
        [2, -4.3, 4.4, -8.25, -5.6, 0.65],
        [8, -3.5, 3.7, -7.55, -6.3, 0.48],
      ],
      0.26,
      [Y(-4.5)],
    ),
  );
  add(
    'receiver-spine',
    shell(
      [
        [5.4, -2.62, 2.62, -15.4, 3, 0.96],
        [7.61, -2.41, 2.41, -12.9, 2, 0.9],
        [7.92, -1.96, 1.96, -11.75, 0.78, 0.74],
      ],
      0.23,
      [Y(-6.3)],
    ),
  );
  add(
    'sight',
    shell(
      [
        [6.1, -3.7, 3.7, 6.6, 15, 1.1],
        [8.8, -3.3, 3.3, 8, 14.7, 0.9],
        [10.3, -2.2, 2.2, 9, 14.1, 0.7],
      ],
      0.25,
    ),
  );
  add(
    'sight-ring',
    facePart([0, 14.09, 8.62], [0, 1, 0], ring(0.89, 1.52, 0.98, 0.16, 16)),
  );
  add('frame-sight', facePart([0, 14.2, 8.62], [0, 1, 0], drum(1, 0.62, 16)));
  // Paired cheeks wrap around the level gun bed without crossing its face.
  for (const sign of [-1, 1] as const) {
    add(
      'cheek-' + sign,
      place(
        fairing(
          [
            [19.6, 4.4, 5.52, -4.6, 5.3, 0.4],
            [21.1, 4.4, 5.8, -5.1, 5.58, 0.38],
            [24.75, 3.56, 5.31, -5.82, 6.1, 0.51],
            [24.96, 3.84, 5.32, -5.25, 5.55, 0.32],
          ],
          0.18,
        ),
        { scale: [sign, 1, 1] },
      ),
    );
  }
  add('rail', box(5.08, 6.25, 12.8, 20.45, -3.8, 4.2, 0.5));
  for (let j = 0; j < 3; j++) {
    add(
      'link-' + j,
      box(5.91, 6.7, 16.9, 20.58, 1.45 - j * 1.85, 2.55 - j * 1.85, 0.22),
    );
  }
}
