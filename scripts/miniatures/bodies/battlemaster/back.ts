import type { AddPart, Vec3 } from '../mesh';

import { neg, plates, sym, tile, vent, X, Z } from '../sculpt';
import { both, framed, oct, panel } from './trim';

/** Back armour. Its middle band stands upright for the rear guns. */
const back: Vec3[] = sym([
  [17, 4.6, 70],
  [17, 1, 83],
  [15.8, -1, 84.4],
  [15.8, -13, 83.6],
  [16.6, -15, 81],
  [16.2, -15, 66.4],
  [13, -12.4, 60.4],
  [17.2, -4, 68],
  [11.4, -9, 58.4],
]);

export function rear(part: AddPart): void {
  const add = both(part, 'rt-', 'lt-');
  const cuts = [Z(79.6), Z(66)];
  part(
    'ct-back',
    plates(back, { keep: [X(5.3), neg(X(-5.3))], cuts, gap: 0.3, bevel: 0.35 }),
  );
  add(
    'back',
    plates(back, { keep: [neg(X(5.6))], cuts, gap: 0.3, bevel: 0.35 }),
  );
  add(
    'back-crest',
    framed(
      [11.4, -15, 75.6],
      [0, -1, 0],
      // Seen from behind, +u runs toward the unit's left.
      [
        [-3.6, 2.4],
        [3.6, 2.4],
        [3.6, 0],
        [0.6, -2.2],
        [-3.6, -2.2],
      ],
      { t: 0.3, width: 0.35 },
    ),
  );
  // Plate on the slope below, clear of the exhaust.
  add(
    'back-hem',
    panel([10.4, -13.8, 63.4], [0, -0.92, -0.4], oct(6.4, 3.4, 0.9), {
      t: 0.5,
    }),
  );
  part(
    'ct-hump',
    plates(
      sym([
        [6.8, -1, 82],
        [5.2, -1, 86.6],
        [4.8, -10.4, 86.6],
        [7.2, -13.6, 82],
      ]),
      { bevel: 0.35 },
    ),
  );
  part(
    'ct-pack',
    plates(
      sym([
        [4.6, -13, 82],
        [4.6, -16.6, 80.8],
        [4.6, -16.6, 69.4],
        [4, -14, 67.8],
      ]),
      { cuts: [Z(77.6)], gap: 0.3, bevel: 0.35 },
    ),
  );
  part(
    'ct-pack-spine',
    panel([0, -16.6, 73.2], [0, -1, 0], oct(3, 7.4, 0.8), { t: 0.6 }),
  );
  part(
    'ct-pack-hatch',
    framed([0, -16.6, 79.2], [0, -1, 0], oct(5.4, 2, 0.5), { width: 0.35 }),
  );
  for (const t of [1, -1]) {
    const n = t > 0 ? '-right' : '-left';
    part(
      'ct-frame-louvre' + n,
      tile([t * 3.1, -16.6, 73.2], [0, -1, 0], 1.7, 7, 0.06, 0.15),
    );
    part(
      'ct-louvre' + n,
      vent([t * 3.1, -16.6, 73.2], [0, -1, 0], 1.6, 6.8, 7),
    );
  }
  // Exhaust grille low on the back.
  const low: Vec3 = [0, -13.8, 63.4];
  const out: Vec3 = [0, -0.92, -0.4];
  part('ct-exhaust-rim', framed(low, out, oct(8.4, 4.4, 0.8), { width: 0.6 }));
  part('ct-frame-exhaust', tile(low, out, 7.2, 3.2, 0.08, 0.2));
  part('ct-exhaust', vent(low, out, 7, 3.1, 4));
}
