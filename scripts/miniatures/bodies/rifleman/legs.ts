import type { AddPart, Vec3 } from '../mesh';

import { alongLine } from '../plates';
import { at, tile, vent, Y, Z } from '../sculpt';
import { box, facePart, ring, type Side, xdrum } from '../shapes';
import { place } from '../solids';
import { fairing, shell } from './forms';

// Intersect the two link circles at the selected lateral knee position.
function kneePoint(hip: Vec3, ankle: Vec3, x: number): Vec3 {
  const dy = hip[1] - ankle[1],
    dz = hip[2] - ankle[2];
  const d = Math.hypot(dy, dz);
  const calf = 29.5 ** 2 - (ankle[0] - x) ** 2;
  const thigh = 17.5 ** 2 - (hip[0] - x) ** 2;
  const reach = (d * d + calf - thigh) / (2 * d);
  const offset = Math.sqrt(calf - reach * reach);
  return [
    x,
    ankle[1] + (dy * reach + dz * offset) / d,
    ankle[2] + (dz * reach - dy * offset) / d,
  ];
}

export function leg(add: AddPart, s: Side): void {
  const part: AddPart = (name, m) => add((s === 1 ? 'rl-' : 'll-') + name, m);
  const hip: Vec3 = [10.6 * s, 0, 50];
  const ankle: Vec3 = s === 1 ? [13, 6.5, 10.6] : [-13, -5, 10.6];
  const knee = kneePoint(hip, ankle, s * 12.2);
  const thigh = alongLine(knee, hip);
  const shin = alongLine(ankle, knee, [s * 0.07, 1, 0]);
  part('frame-hip', xdrum([8.6 * s, 0, 50], 5.6, 9));
  part(
    'thigh',
    thigh(
      shell(
        [
          [2.2, -4.9, 4.9, -4.6, 6.5, 1.6],
          [6, -5.9, 5.9, -6.8, 8.3, 2.2],
          [14, -6.5, 6.5, -8.2, 7.6, 2.3],
          [19, -5.7, 5.7, -6.2, 5.6, 2],
          [22, -4.6, 4.6, -4, 3.4, 1.7],
        ],
        0.32,
        [Z(12.7)],
      ),
    ),
  );
  part('hip', thigh(xdrum([4 * s, 0, 16.9], 5.6, 5.8, 1, 16)));
  part('frame-knee', xdrum(knee, 4.6, 10, 1, 16));
  part(
    'calf',
    shin(
      shell(
        [
          [4.9, -5.4, 5.4, -5.5, 5.5, 1.7],
          [9, -6.9, 6.9, -8.7, 7.6, 2.2],
          [17.2, -8.3, 8.3, -10.6, 8.3, 2.1],
          [24.5, -8.3, 8.3, -9.6, 8.4, 2.15],
          [29.8, -7.3, 7.3, -5.8, 4.6, 2],
        ],
        0.32,
        [Y(5.2), at([0, -4.2, 17], [0, 0.17, 1])],
      ),
    ),
  );
  const guard = alongLine(knee, [
    knee[0],
    knee[1] + (hip[1] - knee[1]) * 0.48,
    hip[2],
  ]);
  part(
    'knee',
    guard(
      shell(
        [
          [-1.7, -4.1, 4.1, 2.4, 6.5, 1.2],
          [1.6, -4.8, 4.8, 2.3, 8.8, 1.5],
          [8.2, -4.6, 4.6, 0.5, 8.4, 1.4],
          [10.4, -4, 4, -0.5, 6.4, 1.15],
        ],
        0.25,
        [Z(7.7)],
      ),
    ),
  );
  part(
    'kneecap',
    guard(
      fairing(
        [
          [7.6, -4.61, 4.61, 1.1, 8.11, 0.76],
          [8.82, -4.01, 4.01, 1.26, 7.6, 0.59],
          [9.36, -3.54, 3.54, 1.86, 6.69, 0.51],
        ],
        0.19,
      ),
    ),
  );
  part(
    'shin',
    shin(
      shell(
        [
          [14.5, -4.8, 4.8, 4.8, 8.5, 1.4],
          [20, -5.3, 5.3, 4.6, 10.3, 1.4],
          [26.5, -4.8, 4.8, 3.3, 10.3, 1.5],
          [28.8, -4, 4, 3, 7.8, 1.1],
        ],
        0.28,
        [Z(19.5)],
      ),
    ),
  );
  part(
    'cuff',
    shin(
      shell([
        [4.7, -7.6, 7.6, -7.2, 7.1, 1.7],
        [5.9, -7.7, 7.7, -7.5, 7.1, 1.7],
        [9.6, -6.5, 6.5, -8.2, 6.8, 1.6],
      ]),
    ),
  );
  part(
    'frame-knee-slot',
    guard(tile([0, 7.74, -0.15], [0, 1, -0.69], 5.9, 1.69, 0.28, 0.18)),
  );
  part(
    'knee-stop',
    guard(tile([0, 7.84, -0.14], [0, 1, -0.69], 4.55, 0.72, 0.45, 0.13)),
  );
  part(
    'hip-flange',
    thigh(
      place(
        shell(
          [
            [4.8, 3.3, 5.9, -5.7, 4.8, 1.1],
            [7.6, 4.3, 7.11, -7.06, 5.6, 1.1],
            [12.2, 3.7, 6.92, -7.2, 5.65, 1.1],
            [14.4, 3.6, 6.1, -6.65, 4.9, 1],
          ],
          0.25,
          [Z(9.05)],
        ),
        { scale: [s, 1, 1] },
      ),
    ),
  );
  // A faceted outer greave runs from the knee to the ankle flare.
  part(
    'greave',
    shin(
      place(
        shell(
          [
            [9.52, 5.88, 7.57, -5.6, 4.7, 0.67],
            [12.6, 6.18, 8.06, -7.48, 4.87, 0.65],
            [22.4, 6.7, 8.83, -7.48, 4.84, 0.65],
            [25.8, 6.65, 8.46, -5.78, 3.04, 0.65],
          ],
          0.23,
          [at([0, 0, 19.8], [0, 0.21, 1]), Y(-3.9)],
        ),
        { scale: [s, 1, 1] },
      ),
    ),
  );
  part('knee-collar', shin(xdrum([s * 7.1, 0.3, 27.65], 3.12, 2.46, s, 14)));
  part('knee-pin', shin(xdrum([s * 8.2, 0.3, 27.65], 1.77, 1.28, s, 10)));
  part(
    'hip-rim',
    thigh(
      facePart(
        [s * 6.52, 0, 16.9],
        [s, 0, 0],
        ring(3.45, 4.72, 0.88, 0.22, 16),
      ),
    ),
  );
  part('hip-cap', thigh(xdrum([s * 6.88, 0, 16.9], 2.04, 1.2, s, 8)));
  part(
    'frame-cooling',
    shin(tile([0, -10.15, 20.45], [0, -1, 0.14], 7.8, 5.1, 0.29, 0.24)),
  );
  part('cooling', shin(vent([0, -10.31, 20.48], [0, -1, 0.14], 7.2, 4.64, 3)));
  for (const side of [-1, 1] as const) {
    part(
      'frame-cuff-' + side,
      shin(
        tile([side * 2.66, 7.69, 10.64], [0, 1, -0.08], 2.6, 1.66, 0.32, 0.21),
      ),
    );
    part(
      'catch-' + side,
      shin(
        box(side * 2.66 - 1, side * 2.66 + 1, 7.21, 8.27, 10.12, 10.93, 0.15),
      ),
    );
  }
  part('frame-ankle', xdrum(ankle, 5.45, 11.8, s, 16));
  part(
    'ankle-pin',
    xdrum([ankle[0] + s * 5.78, ankle[1], ankle[2]], 2.98, 1.29, s, 12),
  );
  part(
    'ankle-collar',
    facePart(
      [ankle[0] + s * 5.55, ankle[1], ankle[2]],
      [s, 0, 0],
      ring(2.81, 4.34, 1.05, 0.2, 12),
    ),
  );
  part(
    'ankle-hub',
    xdrum([ankle[0] + s * 6.3, ankle[1], ankle[2]], 1.48, 1.25, s, 8),
  );
  const foot: AddPart = (name, m) =>
    part(
      name,
      place(m, {
        at: [ankle[0], ankle[1], 0],
        rot: [0, 0, -s * 5],
        scale: [1.13, 1.06, 1.04],
      }),
    );
  foot(
    'instep',
    shell([
      [0, -8.4, 8.4, -6.2, 10.8, 2.5],
      [3, -8.7, 8.7, -6.2, 10.8, 2.3],
      [7.5, -7.2, 7.2, -5.6, 6.2, 2],
      [9.7, -5, 5, -4.5, 4, 1.1],
    ]),
  );
  foot(
    'heel',
    shell(
      [
        [0, -8.5, 8.5, -11.7, -3, 1.65],
        [2.7, -8.5, 8.5, -11.7, -3, 1.65],
        [7.4, -7.5, 7.5, -9.8, -2, 1.3],
        [8.5, -6.5, 6.5, -8.5, -2, 1.2],
      ],
      0.28,
      [Z(2.2)],
    ),
  );
  foot('heel-joint', box(-4.12, 4.12, -10.21, -7.6, 6.1, 7.67, 0.39));
  foot('heel-rail', box(-5.3, 5.3, -12.06, -10.16, 2.94, 4.11, 0.22));
  foot('bridge', box(-2.27, 2.27, 9, 11.9, 1.37, 3.76, 0.37));
  foot(
    'ankle-cover',
    shell(
      [
        [6, -3.1, 3.1, 2.8, 7.5, 0.9],
        [9.5, -3, 3, 2, 6.6, 0.88],
        [12.3, -2.4, 2.4, 1, 5.8, 0.72],
      ],
      0.23,
    ),
  );
  foot(
    'instep-latch',
    tile([0, 6.84, 8.1], [0, 1, 0.26], 4.08, 2.98, 0.48, 0.34),
  );
  for (const sign of [1, -1] as const) {
    foot(
      sign === 1 ? 'right-toe' : 'left-toe',
      place(
        fairing(
          [
            [-2.5, 2.9, 8.4, 0, 7, 1],
            [5, 2.7, 9.9, 0, 9.1, 1.05],
            [10.5, 2.9, 9.8, 0, 7.2, 1.1],
            [15, 3.25, 8.9, 0, 2, 0.6],
          ],
          0.27,
          [Z(1.12), Y(5.9), at([0, 11.2, 6.3], [0, 1, -0.22])],
        ),
        { scale: [sign, 1, 1] },
      ),
    );
  }
}
