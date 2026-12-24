import type { AddPart } from '../mesh';

import { tile, X } from '../sculpt';
import { facePart, ring, xdrum } from '../shapes';
import { shell } from './forms';

export function pelvis(part: AddPart): void {
  part(
    'ct-frame-waist',
    shell([
      [54.5, -9.5, 9.5, -7, 8, 4],
      [59.5, -10.5, 10.5, -7.6, 9, 4],
    ]),
  );
  part(
    'ct-pelvis',
    shell(
      [
        [43.8, -6.4, 6.4, -5.4, 6.6, 1.8],
        [46.4, -8.6, 8.6, -7.4, 8.8, 2],
        [54.8, -9.2, 9.2, -8, 9.8, 2],
        [56.6, -8, 8, -7, 8, 2],
      ],
      { cuts: [X(0)], bevel: 0.34 },
    ),
  );
  // Raised bars form a V in front and behind.
  for (const [end, y0, y1] of [
    ['front', 9.05, 9.65],
    ['rear', -7.6, -7.9],
  ] as const)
    for (const s of [1, -1]) {
      const f = Math.sign(y0);
      part(
        `ct-vee-${end}-${s > 0 ? 0 : 1}`,
        tile(
          [s * 3.75, (y0 + y1) / 2, 50.4],
          [0, f, f * -0.08 * f],
          2.1,
          9.9,
          0.65,
          0.24,
          [s * 0.66, 0, 1],
        ),
      );
    }
  part(
    'ct-tail',
    shell([
      [40.6, -2.6, 2.6, -2.4, 3.4, 0.9],
      [45, -3.6, 3.6, -3, 5, 0.9],
    ]),
  );
  part('ct-frame-tail', tile([0, 4.2, 42.9], [0, 1, -0.3], 3.4, 0.9, 0.2, 0.1));
  // The hip axle is dark and shows as a round between pelvis and thigh.
  part('ct-frame-hips', xdrum([0, 0, 51.6], 5, 25, 1, 18));
  for (const s of [1, -1] as const)
    part(
      'ct-hip-ring-' + (s > 0 ? 0 : 1),
      facePart([s * 8.7, 0, 51.6], [s, 0, 0], ring(2.6, 4.1, 0.9, 0.2, 16)),
    );
}
