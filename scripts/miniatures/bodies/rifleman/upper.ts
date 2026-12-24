import type { AddPart } from '../mesh';

import { tile, vent, X, Y, Z } from '../sculpt';
import { box, facePart, mirrorX, ring, turned } from '../shapes';
import { drum } from '../solids';
import { bezel, fairing, shell } from './forms';

// The dark back is set inside the mouth, behind the rib leading edges.
function intake(
  add: AddPart,
  name: string,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
): void {
  add('frame-' + name, bezel(x, y, z, w, h, 0.26, 0.68));
  for (const s of [-1, 1] as const) {
    const edge = x + s * (w / 2 + 0.41);
    add(
      name + '-wall-' + s,
      fairing(
        [
          [
            y - 0.65,
            edge - 0.71,
            edge + 0.71,
            z - h / 2 - 0.36,
            z + h / 2 + 0.38,
            0.46,
          ],
          [
            y + 1.82,
            edge - 0.52,
            edge + 0.52,
            z - h / 2 + 0.13,
            z + h / 2 - 0.2,
            0.32,
          ],
        ],
        0.17,
      ),
    );
    const lip = z + s * (h / 2 + 0.36);
    add(name + '-lip-' + s, bezel(x, y, lip, w + 1.12, 1.04, 1.64, 0.34));
  }
  for (let i = -1; i <= 1; i++) {
    const mid = x + (i * w) / 4;
    add(
      name + '-rib-' + i,
      shell(
        [
          [z - h / 2 - 0.14, mid - 0.38, mid + 0.38, y - 0.21, y + 1.5, 0.12],
          [z - h / 2 + 1.05, mid - 0.4, mid + 0.4, y - 0.21, y + 1.23, 0.13],
          [z + h / 2 + 0.15, mid - 0.38, mid + 0.38, y - 0.2, y + 1.11, 0.12],
        ],
        0.13,
      ),
    );
  }
}

export function torso(part: AddPart): void {
  part(
    'ct-frame-waist',
    turned(
      [0, 0, 58.5],
      [
        [0, 0],
        [8.3, 0],
        [8.3, 2.48],
        [9.16, 2.65],
        [9.16, 3.05],
        [8.4, 3.18],
        [8.4, 3.52],
        [9.3, 3.67],
        [9.3, 4.14],
        [8.5, 4.3],
        [8.5, 6.5],
        [0, 6.5],
      ],
      24,
    ),
  );
  part(
    'ct-keel',
    fairing(
      [
        [-18, -5, 5, 69, 84, 2],
        [-13, -8, 8, 64, 90, 3],
        [-5, -10, 10, 63, 90, 2.7],
        [8, -10, 10, 63, 87, 2.7],
        [15.05, -8, 8, 63.6, 84, 1.5],
      ],
      0.34,
      [Z(66.3)],
    ),
  );
  // The undercut returns over the turntable, leaving the belt free to rotate.
  part(
    'ct-throat',
    fairing(
      [
        [7.2, -7.9, 7.9, 62.48, 66.6, 1],
        [15.8, -6.55, 6.55, 62.25, 66.15, 0.97],
        [17.4, -4.45, 4.45, 62.8, 65.18, 0.64],
      ],
      0.24,
    ),
  );
  part(
    'ct-spine',
    fairing(
      [
        [-19, -3.4, 3.4, 71, 84, 1.3],
        [-14, -4.7, 4.7, 69, 92, 1.4],
        [-10, -4.7, 4.7, 72, 94, 1.3],
        [-3, -4.5, 4.5, 82, 94, 1.3],
        [1, -3.7, 3.7, 84, 88, 1],
      ],
      0.32,
      [Y(-8)],
    ),
  );
  part(
    'ct-radar-mast',
    shell(
      [
        [91, -3.1, 3.1, -15.4, -7, 1.3],
        [98.1, -2.15, 2.15, -15.8, -10.6, 0.8],
      ],
      0.24,
    ),
  );
  part(
    'ct-radar',
    shell(
      [
        [97.24, -15.8, 15.8, -15.8, -10.2, 0.6],
        [99.4, -15.8, 15.8, -16.4, -9.9, 0.5],
      ],
      0.16,
      [X(-3.55), X(3.55)],
    ),
  );
  for (const side of [1, -1] as const) {
    const prefix = side === 1 ? 'rt-' : 'lt-';
    const sided: AddPart = (name, m) =>
      part(prefix + name, side === 1 ? m : mirrorX(m));
    part(
      'ct-radar-' + (side === 1 ? 'right' : 'left'),
      box(16 * side - 0.6, 16 * side + 0.6, -16.9, -9.3, 96.5, 100, 0.28),
    );
    sided(
      'chest',
      fairing(
        [
          [-17.5, 6, 17, 71, 84, 2.5],
          [-11, 5, 21.5, 65, 86, 3.5],
          [5, 5, 22, 65, 85, 3.5],
          [13, 5, 22, 71, 82, 2.5],
          [16, 5.5, 21.5, 73.3, 80.8, 1.2],
        ],
        0.32,
        [Y(-11.3), X(13.7)],
      ),
    );
    sided(
      'hood',
      fairing(
        [
          [-15.5, 6.1, 16.7, 80, 87, 1.2],
          [-10, 5.8, 17.2, 79, 93.2, 1.6],
          [0, 6.2, 17.5, 80, 93.2, 1.5],
          [12.2, 7.7, 18.1, 80.4, 89.4, 1.35],
        ],
        0.31,
        [Y(-5.3), Y(6.35)],
      ),
    );
    sided(
      'scoop',
      fairing(
        [
          [-4, 9, 19, 66, 74, 1.5],
          [9, 10, 20.2, 64.5, 74, 1.5],
          [14.85, 9.8, 20.45, 64.2, 71.8, 1.25],
        ],
        0.28,
        [Y(6)],
      ),
    );

    intake(sided, 'upper', 12.92, 12.35, 85.4, 7.81, 6.04);
    intake(sided, 'lower', 15.16, 14.99, 67.87, 8.12, 5.37);
    // Keep the inner half of the shelf flush for a removable emitter.
    sided('lamp-rim', bezel(17.34, 15.96, 77, 7.11, 5.37, 0.18, 1.08));
    sided('frame-lamp-bed', bezel(17.33, 16.12, 77, 6.25, 4.47, 0.21, 0.85));
    for (const x of [16.1, 18.63]) {
      sided(
        'lamp-ring-' + x,
        facePart([x, 16.1, 77], [0, 1, 0], ring(0.91, 1.26, 0.7, 0.12, 12)),
      );
      sided(
        'lamp-' + x,
        facePart([x, 16.01, 77], [0, 1, 0], drum(0.94, 0.56, 12)),
      );
    }
    sided(
      'hood-hinge',
      facePart(
        [12.63, 3.28, 92.13],
        [0, 0.29, 1],
        ring(0.45, 0.91, 0.78, 0.11, 10),
      ),
    );
    sided(
      'hood-lock',
      tile([12.63, 3.38, 92.24], [0, 0.27, 1], 2.25, 3.15, 0.24, 0.24),
    );
    sided(
      'frame-exhaust',
      tile([12, -14.49, 68.02], [0, -6, -6.5], 8.5, 6.55, 0.32, 0.23),
    );
    sided('exhaust', vent([12, -14.58, 67.92], [0, -6, -6.5], 7.8, 6.07, 4));
    sided(
      'rear-rail',
      fairing(
        [
          [-18.68, 16.1, 17.5, 73.28, 81.6, 0.42],
          [-15.05, 15.7, 18.84, 72.8, 84.2, 0.56],
        ],
        0.22,
      ),
    );
    sided(
      'rear-cover',
      fairing(
        [
          [-18.4, 7.8, 15.9, 73.4, 81.8, 1.24],
          [-16.6, 6.6, 16.8, 71.9, 83.4, 1.52],
        ],
        0.28,
        [Z(76.5)],
      ),
    );
    sided('latch', box(10.71, 12.99, -18.92, -18.04, 75.37, 77.49, 0.26));
    for (const z of [74, 80]) {
      part(
        'ct-lock-' + side + '-' + z,
        box(
          2 * side - 1.1,
          2 * side + 1.1,
          -20.4,
          -18.2,
          z - 1.35,
          z + 1.35,
          0.31,
        ),
      );
    }
  }
}
