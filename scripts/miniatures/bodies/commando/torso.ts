import type { AddPart } from '../mesh';

import { X, Z, at, loft, neg, plates, sym, tile, vent } from '../sculpt';
import { mx, sx, xdrum, zdrum } from '../shapes';

// One breastplate, from the neck opening to the prow and back under the ribs.
// The two oblique flats beside the nose are part of the same hull.
const chest = sym([
  [7.8, 8.2, 81.1],
  [12.4, 4, 81.7],
  [12.4, -5.6, 81.7],
  [5.7, 17.5, 75.7],
  [13.2, 13.75, 75.7],
  [16.4, 3.6, 79.7],
  [16.4, -5, 79.7],
  [5.7, 17.5, 68.6],
  [10.5, 15.1, 68.6],
  [13.5, 6, 64.4],
  [14.4, -5, 65.6],
  [6.3, 12.3, 63.2],
  [10.9, 6, 63.2],
  [11.4, -6.2, 63.2],
  [8.4, -10.2, 78.8],
  [8.4, -10.2, 67],
]);

export function torso(part: AddPart): void {
  // The seams diverge toward the back, leaving the outer faces uninterrupted.
  const edge = (s: number, gap: number) =>
    at([s * (5.8 + gap), 17.5, 0], [s, 0.16, 0]);
  part(
    'ct-chest',
    plates(chest, { keep: [edge(1, 0), edge(-1, 0)], bevel: 0.31 }),
  );
  // Small catches above and below the flat central bay.
  for (const z of [68.8, 75.5]) {
    part('ct-latch' + z, tile([0, 17.42, z], [0, 1, 0], 3.2, 0.86, 0.52, 0.16));
  }
  part(
    'ct-frame-lining',
    plates(
      loft([
        [66, -11, 11, -6, 9, 1.6],
        [76, -12, 12, -6, 9, 1.6],
      ]),
      { bevel: 0.2 },
    ),
  );
  for (const s of [1, -1] as const) {
    const c = s > 0 ? 'rt-' : 'lt-';
    part(
      c + 'chest',
      plates(chest, {
        keep: [neg(edge(s, 0.19))],
        cuts: [at([0, 12, 67.1], [0, -0.42, 1])],
        gap: 0.19,
        depth: 0.35,
        bevel: 0.31,
      }),
    );
    part(c + 'frame-socket', xdrum([s * 16, 1.6, 75.6], 4.8, 8, s));
    part(
      'ct-bay-guide' + s,
      tile([s * 5.16, 17.45, 72.15], [0, 1, 0], 0.79, 5.5, 0.52, 0.2),
    );
    part(
      'ct-tab' + s,
      tile([s * 2.6, 14.35, 77.58], [0, 0.58, 1], 4.25, 5.4, 0.9, 0.32),
    );
    part(
      c + 'catch',
      tile([s * 9.7, 11.5, 77.66], [s * 0.23, 0.55, 1], 1.75, 4.8, 1.25, 0.25),
    );
    part(
      c + 'collar',
      plates(
        (
          [
            [8.8, 8, 80],
            [12.6, 6, 80],
            [8.8, 4, 82.4],
            [12.6, 3.6, 82.4],
            [8.8, -5.4, 82.4],
            [12.6, -5.4, 82.4],
            [9, -6, 78],
            [13, -6, 78],
          ] as const
        ).map(mx(s)),
        { bevel: 0.31 },
      ),
    );
    part(
      'ct-chin' + s,
      plates(
        loft([
          [62.8, ...sx(s, 0.16, 6.2), 10, 13.6, 0.6],
          [67.2, ...sx(s, 0.16, 5.2), 12, 18.4, 0.6],
          [68.2, ...sx(s, 0.16, 4.9), 12, 17.3, 0.5],
        ]),
        { bevel: 0.31 },
      ),
    );
    part(
      c + 'rib',
      plates(
        (
          [
            [7.3, 15.9, 68.2],
            [10.5, 14.94, 68.2],
            [12.4, 10.2, 67.5],
            [7.3, 16.4, 67.1],
            [10.5, 15.44, 67.1],
            [11.85, 12.585, 63.6],
            [8.65, 13.545, 63.6],
            [7, 9, 64],
            [8, 10, 69.1],
          ] as const
        ).map(mx(s)),
        { bevel: 0.31 },
      ),
    );
    part(
      c + 'frame-rib-vent',
      vent([s * 9.45, 14.6, 65.45], [s * 0.3, 1, -0.7], 2.4, 2.4, 3),
    );
    part(
      c + 'frame-gills',
      vent([s * 8.4, 9.21, 55.7], [s * 0.76, 0.65, -0.27], 3.75, 2.4, 3),
    );
  }
  part('ct-frame-pack-vent', vent([0, -14, 73], [0, -1, 0], 8.8, 6.6, 6));
  for (const s of [1, -1] as const) {
    part(
      'ct-pack-guard' + s,
      plates(
        loft([
          [66.2, ...sx(s, 4.8, 6.3), -13.3, -10.6, 0.35],
          [69, ...sx(s, 4.8, 6.9), -14.8, -10.6, 0.35],
          [77, ...sx(s, 4.8, 6.9), -14.8, -10.6, 0.35],
          [79.6, ...sx(s, 4.8, 6.3), -13.3, -10.6, 0.35],
        ]),
        { bevel: 0.31 },
      ),
    );
  }
  part(
    'ct-pack',
    plates(
      loft([
        [64.6, -6.6, 6.6, -11.8, -5, 1.8],
        [68, -7.6, 7.6, -14, -5, 2],
        [78, -7.6, 7.6, -14, -5, 2],
        [80.3, -6, 6, -11.8, -5, 1.2],
      ]),
      { bevel: 0.31 },
    ),
  );

  part(
    'ct-belly',
    plates(
      sym([
        [6.5, 11.8, 63.6],
        [11.8, 5.6, 63.6],
        [11.8, -5.6, 63.6],
        [8, -8.6, 63.6],
        [6.5, 11.8, 57],
        [11.8, 5.6, 56],
        [11.8, -5.6, 56],
        [5, 10.5, 53],
        [10.3, 4.7, 53],
        [10.3, -5, 53],
        [8, -8.6, 53],
      ]),
      { bevel: 0.31 },
    ),
  );
  part(
    'ct-abdomen',
    plates(
      loft([
        [53.1, -5, 5, 7, 11.6, 0.85],
        [57, -6.4, 6.4, 7, 13.1, 0.85],
        [63, -6.4, 6.4, 7, 13.1, 0.85],
      ]),
      { cuts: [X(0), Z(57.6)], gap: 0.22, depth: 0.36, bevel: 0.29 },
    ),
  );

  part('ct-frame-lumbar', vent([0, -8.6, 58], [0, -1, 0], 7.6, 3.6, 4));
  part('ct-frame-waist', zdrum([0, 0, 52.3], 7.5, 4, 16));
  part('ct-frame-hips', xdrum([0, 0, 48.3], 4.2, 20));
  part(
    'ct-frame-sump',
    tile([0, 6.95, 43.4], [0, 1, -0.36], 5.2, 1.65, 0.46, 0.25),
  );
  part('ct-belt', tile([0, 8, 51.6], [0, 1, 0], 10.5, 1.6, 1.35, 0.25));
  part(
    'ct-pelvis',
    plates(
      loft([
        [41.6, -4.6, 4.6, -5.4, 6.4, 1.6],
        [46, -8, 8, -7.4, 8, 1.6],
        [51.4, -8, 8, -6, 7.5, 1.4],
      ]),
      { bevel: 0.31 },
    ),
  );
  for (const s of [1, -1] as const) {
    part(
      'ct-buckle' + s,
      plates(
        loft([
          [45.3, ...sx(s, 0.9, 6.2), 5, 10.5, 0.85],
          [48.4, ...sx(s, 0.4, 6.2), 5, 11.5, 0.85],
          [51, ...sx(s, 0.35, 5.4), 5, 8.5, 0.5],
        ]),
        { bevel: 0.31 },
      ),
    );
  }
}
