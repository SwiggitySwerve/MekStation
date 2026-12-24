import type { AddPart, Vec3 } from '../mesh';

import { X, Z, at, loft, plates, vent } from '../sculpt';
import { zdrum } from '../shapes';
import { drum, place } from '../solids';
import { around, on, oval, patch, rad } from './helmet';
import { optics } from './optics';

export function head(part: AddPart): void {
  part('hd-frame-neck', zdrum([0, -0.6, 79], 5.4, 5, 14));
  part('hd-frame-neck-ring', zdrum([0, -0.6, 80], 6.3, 0.9, 14));

  // Dome: clean and round, two fine seams over the crown.
  const dome: Vec3[] = [on(0, 90)];
  for (let el = 0; el < 90; el += 11)
    for (const az of around(28)) dome.push(on(az, el));
  part(
    'hd-shell',
    plates(dome, {
      cuts: [X(3.1), X(-3.1)],
      gap: 0.3,
      depth: 0.32,
      bevel: 0.22,
    }),
  );
  // Rear rim and a low spine plate behind the crown.
  for (const [i, a] of [
    [0, 122],
    [1, 151],
    [2, 180],
    [3, 209],
    [4, 238],
  ] as const)
    part(
      'hd-rim' + i,
      patch(
        a - 13.8,
        a + 13.8,
        [
          [-9, 0.93, 1.03],
          [1, 0.95, 1.05],
          [13, 0.95, 1.03],
        ],
        0.35,
      ),
    );
  part(
    'hd-spine',
    patch(
      172,
      188,
      [
        [24, 0.95, 1.02],
        [36, 0.95, 1.05],
        [68, 0.95, 1.05],
        [76, 0.95, 1.01],
      ],
      0.3,
    ),
  );

  // Jaw: a full lower face that wraps round to the nape.
  const jaw: Vec3[] = [];
  for (const az of around(18))
    jaw.push(
      oval(az, 80.3, 5.7, 6.5, 7.2),
      oval(az, 82.4, 6.9, 7.5, 8.3),
      oval(az, Math.cos(az * rad) > -0.2 ? 85.4 : 88.4, 7.6, 7.6, 8.9),
    );
  part(
    'hd-jaw',
    plates(jaw, {
      cuts: [at([0, 1.2, 84], [0, 1, 0.42]), at([0, -4.4, 84], [0, 1, -0.1])],
      gap: 0.34,
      depth: 0.4,
      bevel: 0.35,
    }),
  );
  // Face shield: one tall prow plate from under the eyes to the chin.
  const shield: Vec3[] = [];
  for (const s of [1, -1])
    shield.push(
      [1.5 * s, 8.7, 87],
      [2.9 * s, 8.1, 86.1],
      [3.1 * s, 8.9, 84.4],
      [2.9 * s, 8.6, 80.7],
      [2.5 * s, 8.3, 80],
      [3.3 * s, 5, 86.6],
      [3.4 * s, 5, 84],
      [3.1 * s, 5, 80],
    );
  part('hd-mask', plates(shield, { bevel: 0.45 }));
  part(
    'hd-frame-breather',
    plates(
      loft([
        [80.5, -1, 1, 6, 8.9, 0.3],
        [81.4, -0.8, 0.8, 6, 9, 0.3],
      ]),
      { bevel: 0.15 },
    ),
  );
  for (const s of [1, -1]) {
    const k = s > 0 ? '-r' : '-l';
    const m = (p: Vec3[]): Vec3[] => p.map(([x, y, z]) => [x * s, y, z]);
    // Cheek plate, swept back from the shield to the ear.
    part(
      'hd-cheek' + k,
      plates(
        m([
          [3.5, 7.9, 85.5],
          [3.3, 7.8, 82.6],
          [6.9, 4.6, 86.3],
          [7.7, 2.2, 86.3],
          [6.3, 4.6, 83.6],
          [7.2, 2.2, 84.4],
          [3.5, 6, 85.5],
          [3.3, 6, 82.6],
          [6.6, 1.6, 86.3],
          [6.2, 1.6, 84.2],
        ]),
        { bevel: 0.35 },
      ),
    );
    part(
      'hd-frame-cheek-vent' + k,
      vent([s * 4.2, 5.7, 81.7], [s * 0.62, 0.72, -0.34], 2.1, 1.2, 2),
    );
    // Tall ear guard.
    part(
      'hd-ear' + k,
      plates(
        m([
          [7.2, -5.6, 88],
          [7.2, 1.8, 88],
          [7, -4.4, 82],
          [7, 0.2, 82],
          [6.6, -4, 94],
          [6.6, 0.6, 94],
          [9.5, -4.6, 88.6],
          [9.5, 0.8, 88.6],
          [8.5, -3.8, 82.8],
          [8.5, -0.6, 82.8],
          [8.7, -3.4, 93],
          [8.7, -0.2, 93],
        ]),
        { cuts: [Z(86.6), at([0, 0, 90.9], [0, 0, 1])], gap: 0.3, bevel: 0.4 },
      ),
    );
    part(
      'hd-frame-ear-hub' + k,
      place(drum(1.35, 1, 14), {
        at: [s * 8.75, -1.9, 88.75],
        rot: [0, 0, -90 * s],
      }),
    );
  }

  // Visor: a wide band of windows that slopes in under the brow, framed all round.
  part(
    'hd-frame-eyes',
    plates(
      [-66, -44, -22, 0, 22, 44, 66].flatMap((a) => [
        on(a, -19, 0.8),
        on(a, 6, 0.88),
        on(a, -19, 0.4),
        on(a, 6, 0.4),
      ]),
      { bevel: 0.2 },
    ),
  );
  for (const [i, a, w] of [
    [1, -24.5, 21],
    [2, 0, 21],
    [3, 24.5, 21],
    [4, 49, 21],
  ] as const) {
    part(
      'hd-glass-eye' + i,
      patch(
        a - w / 2,
        a + w / 2,
        [
          [-15, 0.66, 0.85],
          [3.5, 0.66, 0.92],
        ],
        0.15,
      ),
    );
    part(
      'hd-sill' + i,
      patch(
        a - w / 2 - 1.6,
        a + w / 2 + 1.6,
        [
          [-22, 0.72, 0.94],
          [-14.5, 0.72, 0.965],
        ],
        0.25,
      ),
    );
  }
  for (const [i, a] of [
    [1, -36.8],
    [2, -12.2],
    [3, 12.2],
    [4, 36.8],
    [5, 61.2],
  ] as const)
    part(
      'hd-window-bar' + i,
      patch(
        a - 2,
        a + 2,
        [
          [-16, 0.66, 0.955],
          [4, 0.66, 1.0],
        ],
        0.18,
      ),
    );

  // Brow: two rows of flat armour plates lying on the dome, all the way round.
  const step = 21.4;
  for (let i = -3; i <= 3; i++) {
    const a = i * step;
    part(
      'hd-brow-low' + (i + 3),
      patch(
        a - step / 2 + 0.9,
        a + step / 2 - 0.9,
        [
          [1.5, 0.9, 1.055],
          [3, 0.9, 1.075],
          [12.5, 0.92, 1.065],
          [14, 0.92, 1.05],
        ],
        0.25,
      ),
    );
    part(
      'hd-brow' + (i + 3),
      patch(
        a - step / 2 + 0.9,
        a + step / 2 - 0.9,
        [
          [16, 0.92, 1.045],
          [18, 0.92, 1.055],
          [33, 0.94, 1.04],
          [40, 0.95, 1.012],
        ],
        0.3,
      ),
    );
  }
  // Two raised blocks on the upper row, between the middle and the camera.
  for (const [i, a] of [
    [0, 0],
    [1, 20],
  ] as const)
    part(
      'hd-brow-block' + i,
      patch(
        a - 9.2,
        a + 9.2,
        [
          [13, 0.95, 1.16],
          [16, 0.95, 1.21],
          [25, 0.96, 1.22],
          [35, 0.97, 1.12],
        ],
        0.4,
      ),
    );

  optics(part);
  // Aerial.
  part('hd-frame-aerial-foot', zdrum([-5, -5, 93.4], 0.9, 3.2, 8));
  part(
    'hd-frame-aerial',
    zdrum(
      [-5, -5, (94 + 100 / 0.975 - 1.2) / 2],
      0.38,
      100 / 0.975 - 1.2 - 94,
      6,
    ),
  );
}
