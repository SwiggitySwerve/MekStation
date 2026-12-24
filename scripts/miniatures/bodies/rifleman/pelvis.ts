import type { AddPart } from '../mesh';

import { X, Y, Z } from '../sculpt';
import { box } from '../shapes';
import { fairing, shell } from './forms';

export function pelvis(part: AddPart): void {
  part(
    'ct-belt',
    shell(
      [
        [54, -12.5, 12.5, -8.5, 8.7, 3],
        [55.8, -15.6, 15.6, -9.4, 10, 4.6],
        [59.2, -15.6, 15.6, -9.4, 10, 4.6],
        [60.8, -12, 12, -7.6, 8.5, 3.4],
      ],
      0.29,
      [X(-6), X(6)],
    ),
  );
  // Fasteners on the projecting corners of the belt.
  for (const s of [1, -1] as const) {
    const x = 8.46 * s;
    part(
      'ct-buckle-' + s,
      fairing(
        [
          [9.55, x - 2.12, x + 2.12, 55.65, 59.33, 0.64],
          [10.73, x - 1.74, x + 1.74, 55.91, 59.08, 0.61],
        ],
        0.17,
      ),
    );
    part(
      'ct-clasp-' + s,
      box(x - 1.2, x + 1.2, 10.25, 11.11, 56.88, 58.14, 0.13),
    );
  }
  part(
    'ct-pelvis',
    shell(
      [
        [40, -3.2, 3.2, -5, 6, 1.6],
        [45, -5.9, 5.9, -8, 8.5, 2],
        [53, -8.4, 8.4, -8.6, 8.6, 2.2],
        [57, -7.8, 7.8, -7, 8.6, 2.2],
      ],
      0.31,
      [Y(-3.95)],
    ),
  );
  part(
    'ct-belt-lock',
    fairing(
      [
        [-10.07, -4.25, 4.25, 49.2, 55.8, 1.1],
        [-7.01, -5.67, 5.67, 47.35, 56.8, 1.3],
      ],
      0.27,
      [Z(51.4)],
    ),
  );
  for (const s of [1, -1] as const) {
    const x = s * 4.41;
    part(
      'ct-apron-edge-' + s,
      shell(
        [
          [44.9, x - 0.71, x + 0.71, 6, 9.57, 0.41],
          [46.2, x - 0.88, x + 0.88, 6, 10.59, 0.37],
          [53.39, x - 0.95, x + 0.95, 6, 10.66, 0.41],
          [54.42, x - 0.63, x + 0.63, 6, 9.73, 0.36],
        ],
        0.17,
      ),
    );
  }
  part(
    'ct-apron',
    shell(
      [
        [40.2, -3, 3, 3.5, 7.5, 1],
        [45, -4.1, 4.1, 5, 10.3, 1],
        [55.9, -4.6, 4.6, 5, 10.3, 1],
      ],
      0.25,
      [Z(45.2), Z(53.9)],
    ),
  );
}
