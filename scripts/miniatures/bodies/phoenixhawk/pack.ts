import type { AddPart, Vec3 } from '../mesh';

import { at, loft, tile } from '../sculpt';
import { facePart, mx, type Side } from '../shapes';
import { lathe } from '../solids';
import { armour } from './armour';

// Thin returns stand clear of the recessed duct, including round its rolled lip.
// [height, inner edge, outer edge, back, lip, duct back]
const scoop = [
  [82.4, 6.9, 15.02, -14.7, -3.04, -5.21],
  [85.4, 7.1, 14.84, -13.18, -1.82, -4.58],
  [92.8, 7.34, 14.61, -8.99, 0.41, -2.73],
  [95.2, 7.47, 14.48, -7.72, 0.54, -2.56],
  [96.77, 7.61, 14.34, -6.86, 0.02, -2.82],
  [98.35, 7.85, 14.1, -6, -1.32, -3.24],
  [99.34, 8.14, 13.81, -5.46, -2.45, -3.83],
  [100, 8.73, 13.22, -5.06, -3.5, -4.15],
];
const down: Vec3 = [0, -0.5, -Math.sqrt(0.75)];
const nozzles: readonly Vec3[] = [
  [8.45, -14.3, 70.6],
  [13.25, -14.3, 70.6],
  [10.85, -18.1, 72.79],
];
/** The open ends of the right pack's bells, for keeping guns out of the jets. */
export const exhausts = nozzles.map(([x, y, z]) => ({
  outlet: [x, y + 9.52 * down[1], z + 9.52 * down[2]] as Vec3,
  axis: down,
  radius: 2.35,
}));

export function pack(add: AddPart, s: Side): void {
  const part: AddPart = (name, m) => add((s > 0 ? 'rt-' : 'lt-') + name, m);
  const side = mx(s);
  const skin = (points: Vec3[]) => armour(points.map(side), { bevel: 0.15 });
  for (const edge of [0, 1]) {
    const wall = scoop.flatMap(([z, l, r, b, f]) => {
      const x = edge ? r : l;
      return loft([[z, edge ? x - 1.03 : x, edge ? x : x + 1.03, b, f, 0.3]]);
    });
    part('scoop-wall-' + edge, skin(wall));
  }
  part(
    'scoop',
    skin(
      scoop.flatMap(([z, l, r, b, , d]) =>
        loft([[z, l + 0.46, r - 0.46, b, d, 0.22]]),
      ),
    ),
  );
  part(
    'scoop-lip',
    skin(
      scoop
        .slice(-3)
        .flatMap(([z, l, r, b, f]) =>
          loft([[z, l + 0.39, r - 0.39, b + 0.19, f, 0.24]]),
        ),
    ),
  );
  part(
    'frame-intake',
    skin(
      scoop
        .slice(0, -1)
        .flatMap(([z, l, r, , f, d]) =>
          loft([
            [
              z,
              l + 0.75,
              r - 0.75,
              d - 0.8,
              Math.min(f - 0.35, d + 0.26),
              0.18,
            ],
          ]),
        ),
    ),
  );
  for (let i = 0; i < 8; i++) {
    const z = 85.85 + i * 1.43;
    const y = Math.min(-2.33, -4.15 + (z - 85.85) * 0.245);
    part(
      'frame-intake-rib-' + i,
      tile(
        side([10.975, y, z]),
        [0, 1, -0.29],
        5.35 - i * 0.052,
        0.51,
        0.68,
        0.12,
      ),
    );
  }
  part(
    'scoop-pivot',
    facePart(
      side([14.51, -5.34, 87.1]),
      side([1, 0, 0]),
      lathe(
        [
          [0, -0.81],
          [1.87, -0.81],
          [1.87, 0.49],
          [1.52, 0.77],
          [1.13, 0.77],
          [1, 0.58],
          [0, 0.58],
        ],
        16,
      ),
    ),
  );
  part(
    'scoop-stay',
    skin(
      loft([
        [84.42, 13.94, 15.25, -12.86, -4.95, 0.45],
        [87.74, 14.04, 15.18, -6.55, -3.34, 0.42],
        [89.05, 14.05, 15.02, -4.99, -3.66, 0.29],
      ]),
    ),
  );
  part(
    'engine',
    armour(
      loft([
        [67, 6.14, 15.72, -19.31, -11.8, 1.26],
        [71.85, 5.33, 16.57, -23.45, -8.8, 1.68],
        [75.6, 5.25, 16.65, -22.28, -5.5, 1.9],
        [83.8, 6.45, 15.44, -16.8, -2.9, 1.52],
        [85.1, 7, 15.03, -14.6, -2.46, 1.4],
      ]).map(side),
      {
        cuts: [
          at([0, -17, 79], [0, 0.55, 1]),
          at([0, -17, 71.7], [0, 0.55, 1]),
        ],
      },
    ),
  );
  part(
    'spine',
    skin(
      loft([
        [70.8, 8.74, 13.19, -24.33, -20.1, 0.64],
        [73.7, 8.87, 13.06, -24.77, -20, 0.7],
        [82, 9.38, 12.56, -19.33, -15.8, 0.49],
        [85.54, 9.61, 12.35, -16.27, -13.34, 0.54],
      ]),
    ),
  );
  part(
    'dorsal',
    skin(
      loft([
        [82.46, 9.9, 12.06, -16.4, -12.4, 0.4],
        [86.35, 9.9, 12.06, -13.96, -11.13, 0.42],
        [96.7, 10.13, 11.82, -7.51, -5.91, 0.31],
      ]),
    ),
  );
  for (const [i, [x, y, z]] of nozzles.entries()) {
    const base = side([x, y, z]);
    part(
      'frame-exhaust-' + i,
      facePart(
        base,
        down,
        lathe(
          [
            [0, 0],
            [2.21, 0],
            [2.42, 0.64],
            [2.42, 4.31],
            [2.21, 4.55],
            [2.21, 8.3],
            [2.35, 8.45],
            [2.35, 9.28],
            [2.23, 9.52],
            [1.82, 9.52],
            [1.66, 9.28],
            [1.45, 6.25],
            [0, 6.25],
          ],
          20,
        ),
      ),
    );
  }
}
