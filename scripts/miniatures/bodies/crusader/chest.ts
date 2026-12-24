import type { AddPart, Vec3 } from '../mesh';

import { at, tile, X, Z } from '../sculpt';
import { eachSide, mirrorX } from '../shapes';
import { armour, facing, shell, socket } from './form';

/** Two broad breastplates standing out over a narrower, plated belly. */
export function chest(part: AddPart): void {
  part(
    'ct-spine',
    shell(
      [
        [63.6, -8.7, 8.7, -6.4, 6, 2.5],
        [70.1, -11.8, 11.8, -9.6, 7.4, 3],
        [79.6, -11.2, 11.2, -10.4, 8, 2.6],
        [85.5, -8, 8, -7, 5.9, 2.7],
      ],
      [Z(68), Z(74.6), X(3.2), X(-3.2)],
    ),
  );
  part(
    'ct-keel',
    shell(
      [
        [63.1, -4.2, 4.2, 4.8, 8.7, 1],
        [66, -4.7, 4.7, 5, 10.1, 1.1],
        [74, -5.2, 5.2, 5.5, 11.2, 1.1],
        [74.8, -5, 5, 6, 10.6, 1],
      ],
      [at([0, 9, 65.1], [0, -0.2, 1]), at([0, 9, 67.2], [0, -0.2, 1])],
    ),
  );
  part(
    'ct-frame-hatch',
    tile([0, 10.7, 69.35], [0, 1, -0.14], 4.6, 2.5, 0.12, 0.1),
  );
  part('ct-hatch', tile([0, 10.7, 69.35], [0, 1, -0.14], 3.9, 1.8, 0.45, 0.25));
  part(
    'ct-breastbone',
    facing(
      [
        [3, -6, 6, 74, 84.4, 1.4],
        [10, -5.2, 5.2, 74.4, 83.4, 1],
        [14, -4.6, 4.6, 75.4, 81.2, 0.6],
      ],
      [at([0, 13, 79.1], [0, 0.18, 1])],
    ),
  );
  part(
    'ct-collar',
    armour(
      [
        [-2.7, 11.7, 81.4],
        [2.7, 11.7, 81.4],
        [-2.7, 13, 81],
        [2.7, 13, 81],
        [-3.3, 9, 83.9],
        [3.3, 9, 83.9],
        [-3.3, 9, 82],
        [3.3, 9, 82],
      ],
      [X(0)],
      0.2,
    ),
  );
  eachSide((s) => {
    const side: AddPart = (tag, m) =>
      part((s > 0 ? 'rt-' : 'lt-') + tag, s > 0 ? m : mirrorX(m));
    side(
      'flank',
      shell(
        [
          [63.7, 3.9, 9.6, -5.9, 5.7, 1.7],
          [68, 4.6, 13.4, -7.8, 8.1, 2.4],
          [74.5, 5, 16.2, -8.9, 8.8, 2.7],
          [83, 5, 16.8, -7.3, 6.2, 1.7],
        ],
        [at([9, 8, 68.2], [-0.72, 0, 1]), at([0, 0.4, 70], [0, 1, 0.12])],
      ),
    );
    socket(side, 'flank-bolt', [7.45, 8.05, 69.5], [0.06, 1, -0.32], 0.85);
    // The outer plate carries the armpit; the breast stands ahead of it.
    side(
      'chest-side',
      facing(
        [
          [-5, 5.5, 16.4, 74.2, 86.2, 2.1],
          [3, 4.6, 17.7, 73.6, 87.6, 2.6],
          [7.6, 6, 17.6, 73.4, 86, 2.1],
          [9.4, 7.4, 16.9, 74.2, 84.4, 1.8],
        ],
        [Y0(1.2)],
      ),
    );
    side(
      'breast',
      armour([
        ...breast(() => 4.5, 0, 1.6),
        ...breast((x) => 12.9 - Math.max(0, x - 9) * 0.55, 0, 0),
        ...breast((x) => 15.8 - (x - 3) * 0.24, 1.2, 0),
      ]),
    );
    side(
      'chest-clip',
      tile([16.3, 8.9, 75.2], [0.3, 0.8, -0.5], 1.7, 1.1, 0.75, 0.25),
    );
    for (const x of [7.4, 11.2])
      side(
        'frame-chest-slot-' + (x < 9 ? 'inner' : 'outer'),
        tile([x, 9.6, 85.35], [0, 0.19, 1], 2.1, 0.6, 0.14, 0.05),
      );
    // Ribbed cuffs between the collar and the shoulder.
    const cuff = Array.from({ length: 10 }, (_, i): Vec3[] => {
      const a = ((i + 0.5) * Math.PI) / 5;
      const y = 0.4 + Math.cos(a) * 4.9;
      const z = 85.2 + s * 0.65 + Math.sin(a) * 4.9;
      return [
        [7.4, 0.4 + (y - 0.4) * 0.85, z],
        [19.4, y, z],
      ];
    }).flat();
    side('yoke', armour(cuff, [X(11.1), X(15.2)]));
  });
}

/** Breastplate outline in front view, wider than tall and turned outboard.
 * `depth` sets how far each corner stands forward, `inset` draws the outline
 * in, and `lift` raises its roof. */
const breast = (
  depth: (x: number) => number,
  inset: number,
  lift: number,
): Vec3[] =>
  (
    [
      [4.4, 73.3, 1, 1],
      [12.6, 73.3, -1.5, 1],
      [15.9, 76, -2, 0.7],
      [16.8, 82, -2.1, -0.4],
      [14.5, 84.7, -1.6, -1],
      [4.9, 84.7, 0.6, -1],
      [2.7, 82.4, 1, -0.7],
      [2.7, 75.2, 1, 0.6],
    ] as const
  ).map(
    ([x, z, i, j]): Vec3 => [
      x + i * inset,
      depth(x),
      z + j * inset + (z > 80 ? lift : 0),
    ],
  );

const Y0 = (y: number) => at([0, y, 0], [0, 1, 0.1]);
