import type { AddPart, Vec3 } from '../mesh';

import { alongLine } from '../plates';
import { Z, at, loft, plates, sym, tile, vent } from '../sculpt';
import { beam, mx, sx, xdrum, type Side } from '../shapes';
import { place } from '../solids';
import { disc } from './disc';
import { foot } from './foot';

export function leg(part: AddPart, s: Side): void {
  const c = s > 0 ? 'rl-' : 'll-';
  // Both poses use a 21.9 thigh and 21.5 shin. The rear knee drops as it folds.
  const hip: Vec3 = [10.2 * s, 1.5 * s, 48.3];
  const knee: Vec3 =
    s > 0 ? [11.615, 15.256, 31.319] : [-12.119, -4.751, 26.728];
  const ankle: Vec3 = s > 0 ? [13, 14, 9.9] : [-14, -18, 9.9];
  const thigh = alongLine(knee, hip);
  const shin = alongLine(ankle, knee);
  part(c + 'frame-thigh', beam(knee, hip, [6.4, 7]));
  part(
    c + 'thigh',
    thigh(
      plates(
        loft([
          [2.4, -4, 4, -4.6, 4, 0.8],
          [9.4, -5.6, 5.6, -6.2, 5.6, 1.5],
          [20.5, -5.6, 5.6, -6.2, 7.35, 1.5],
          [23.4, -4.6, 4.6, -4, 4.6, 1],
        ]),
        {
          cuts: [Z(9.2), at([s * 1.65, 0, 14], [s, -0.07, 0.05])],
          gap: 0.21,
          depth: 0.38,
          bevel: 0.33,
        },
      ),
    ),
  );
  part(
    c + 'thigh-key',
    thigh(tile([s * 2.12, 5.67, 9.1], [0, 1, -0.21], 1.2, 3.8, 0.54, 0.2)),
  );
  part(
    c + 'hip-guard',
    thigh(
      plates(
        loft([
          [8.3, ...sx(s, 4.6, 6.5), -4.3, 2.8, 0.5],
          [17, ...sx(s, 4.6, 6.5), -5.2, 3.2, 0.5],
          [21.8, ...sx(s, 4.6, 5.9), -4, 1.2, 0.5],
        ]),
        { bevel: 0.33 },
      ),
    ),
  );
  part(c + 'frame-hip', thigh(xdrum([s * 6.25, -1.5, 15], 2.55, 1.5, s)));
  part(c + 'frame-knee', xdrum(knee, 4.9, 10.6, s, 20));
  for (const k of [1, -1]) {
    part(
      c + 'knee-disc' + k,
      place(disc(5.6, 2.1), {
        at: [knee[0] + k * 4.6, knee[1], knee[2]],
        rot: [0, 0, -90 * k],
      }),
    );
  }
  part(
    c + 'hub',
    place(
      plates(
        [
          [-0.7, -4.4],
          [0.7, -4.4],
          [0.7, 4.4],
          [-0.7, 4.4],
        ].flatMap(([a, b]): Vec3[] => [
          [5.5 * s, a, b],
          [7.28 * s, a, b],
        ]),
        { bevel: 0.2 },
      ),
      { at: knee, rot: [s > 0 ? 36 : -28, 0, 0] },
    ),
  );
  part(
    c + 'frame-knee-ring',
    xdrum([knee[0] + s * 6.6, knee[1], knee[2]], 3.65, 0.58, s, 18),
  );
  part(
    c + 'frame-pivot',
    xdrum([knee[0] - s * 6.4, knee[1], knee[2]], 2.8, 1.5, s > 0 ? -1 : 1),
  );
  part(
    c + 'knee-cap',
    place(
      plates(
        sym([
          [2.6, 4, 5.6],
          [2.6, 7.3, 2.5],
          [2.6, 6.8, -1.8],
          [3.5, 6.4, 2.5],
          [3.5, 5.9, -1.8],
          [3.2, 3.2, -3.5],
          [3.2, 1, 4],
        ]),
        { bevel: 0.33 },
      ),
      { at: knee },
    ),
  );

  part(
    c + 'knee-latch',
    tile(
      [knee[0], knee[1] + 7.05, knee[2] + 0.6],
      [0, 1, -0.12],
      4.1,
      3.75,
      0.8,
      0.23,
    ),
  );
  part(
    c + 'frame-knee-slot',
    tile(
      [knee[0], knee[1] + 7.78, knee[2] + 0.1],
      [0, 1, -0.12],
      2.85,
      2.45,
      0.33,
      0.16,
    ),
  );
  part(c + 'frame-shin', beam(ankle, knee, [5.6, 5.2]));
  part(
    c + 'frame-boot',
    shin(
      plates(
        loft([
          [2.1, -4.8, 4.8, -4.65, 4.8, 1.2],
          [4.7, -5, 5, -5, 5, 1.2],
        ]),
        { bevel: 0.27 },
      ),
    ),
  );
  // Ease the face of the trailing shin toward the front despite the knee bend.
  const rake = s > 0 ? 0 : 0.9;
  part(
    c + 'shin',
    shin(
      plates(
        loft([
          [3.9, -5.2, 5.2, -5.3, 5.4, 1],
          [6.4, -5.6, 5.6, -6.2, 6.1 + rake, 1.3],
          [16.8, -5.6, 5.6, -6.2, 6.1 - rake, 1.3],
          [20, -5, 5, -4.3, 4.4, 1],
        ]),
        { bevel: 0.33 },
      ),
    ),
  );
  for (const k of [1, -1] as const) {
    const rail = loft([
      [6.4, 3.2, 5.6, 2, 6.4 + rake, 0.5],
      [8, 3.2, 5.8, 2, 7.2 + 0.7 * rake, 0.65],
      [18, 3.2, 5.8, 2, 7.2 - 1.2 * rake, 0.65],
      [19.3, 3.2, 5.6, 2, 6 - rake, 0.5],
    ]);
    part(c + 'shin-rail' + k, shin(plates(rail.map(mx(k)), { bevel: 0.34 })));
  }
  part(
    c + 'knee-yoke',
    shin(
      plates(
        loft([
          [12.6, ...sx(s, 4.7, 6.4), -5.6, -1.4, 0.7],
          [15.5, ...sx(s, 4.7, 6.6), -6.15, 0.6, 0.85],
          [20.4, ...sx(s, 4.7, 6.3), -3.6, 1.8, 0.7],
        ]),
        { bevel: 0.29 },
      ),
    ),
  );
  part(
    c + 'strut',
    shin(
      plates(
        loft([
          [7, ...sx(s, 4.65, 5.9), -5.5, -2.3, 0.44],
          [13, ...sx(s, 4.65, 6.24), -6.25, -2.3, 0.5],
          [14, ...sx(s, 4.65, 6.24), -5.5, -2.1, 0.5],
        ]),
        { bevel: 0.28 },
      ),
    ),
  );
  part(
    c + 'calf',
    shin(
      plates(
        loft([
          [4.2, -3.8, 3.8, -5.9, -2, 0.8],
          [9, -4.5, 4.5, -8.5, -2, 1.5],
          [16, -4.5, 4.5, -8.5, -2, 1.5],
          [19, -3.8, 3.8, -5.9, -2, 0.8],
        ]),
        { bevel: 0.33 },
      ),
    ),
  );
  part(
    c + 'frame-calf-vent',
    shin(vent([0, -8.5, 12.5], [0, -1, 0], 4.5, 3.6, 4)),
  );
  foot(part, c, ankle, s);
}
