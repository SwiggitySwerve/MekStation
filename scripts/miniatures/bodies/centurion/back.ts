import type { AddPart, Vec3 } from '../mesh';

import { at, loft, neg, tile, X, Z } from '../sculpt';
import { box, ring } from '../shapes';
import { place } from '../solids';
import { armour, onSide, panel, pin } from './kit';

/** Tapered back plates, the ribbed feed on the left and the rear mount. */
export function back(part: AddPart): void {
  for (const s of [1, -1] as const) {
    const side = onSide(s);
    const add: AddPart = (name, m) =>
      part((s > 0 ? 'rt-' : 'lt-') + name, side(m));
    add(
      'back',
      armour(
        [
          [0.4, -4.6, 86.4],
          [7.6, -4.6, 86.4],
          [0.4, -8.8, 83],
          [8, -8.6, 83],
          [0.4, -9, 74],
          [7, -8.7, 74],
          [0.4, -6, 70],
          [4.8, -5.6, 70],
          [7.6, -3, 86.4],
          [6.6, -3, 71],
          [0.4, -3, 70],
        ],
        { cuts: [at([3.7, 0, 78], [1, 0, -0.06])] },
      ),
    );
    add(
      'back-wing',
      armour(
        [
          [8.4, -4.2, 86],
          [14.6, -3.4, 85],
          [8.6, -8, 82.4],
          [14.2, -6.4, 81.6],
          [7.6, -8, 74.6],
          [11.6, -6.4, 74],
          [7, -5, 71],
          [10.4, -4, 71.2],
          [15.4, -2, 84.4],
          [13.4, -2, 73],
          [8, -2, 84],
          [7, -2, 71],
        ],
        { cuts: [at([0, 0, 78.6], [0.12, 0, 1])] },
      ),
    );
    add('frame-slab', box(6, 11, -6.2, -2, 65.6, 72, 0.5));
  }
  // Feed belt running up behind the left shoulder, in a dark bed.
  const feed = (x: number, y: number, z: number): Vec3 => [-x, y, z];
  const line: Vec3 = [-0.42, -1, 0.04];
  part(
    'lt-frame-feed',
    tile(feed(12.2, -7.3, 78.2), line, 2.8, 12.6, 0.42, 0.3),
  );
  for (let i = 0; i < 7; i++)
    part(
      `lt-feed-${i}`,
      tile(feed(12.2, -7.3, 73 + i * 1.72), line, 3.1, 0.95, 0.85, 0.2),
    );
  part(
    'rt-hatch',
    tile([11.4, -7.3, 81.2], [0.24, -1, 0.1], 2.6, 2.4, 0.5, 0.3),
  );
  part(
    'rt-frame-port',
    tile([11, -7.1, 76.6], [0.3, -1, -0.02], 2, 2, 0.45, 0.3),
  );
  // Closed mount for the rear laser, high on the spine.
  part(
    'ct-rear-mount',
    armour(
      [
        [-3.3, -10.2, 79.4],
        [3.3, -10.2, 79.4],
        [-3.3, -10.2, 73.8],
        [3.3, -10.2, 73.8],
        [-2, -9.6, 71.8],
        [2, -9.6, 71.8],
        [-2.9, -8, 81.4],
        [2.9, -8, 81.4],
        [-3.3, -6, 81.4],
        [3.3, -6, 81.4],
        [-2, -6, 71.8],
        [2, -6, 71.8],
        [-3.3, -6, 73.8],
        [3.3, -6, 73.8],
      ],
      { bevel: 0.3 },
    ),
  );
  part(
    'ct-rear-ring',
    place(ring(0.8, 1.35, 0.35, 0.12, 20), {
      at: [0, -10.15, 76.6],
      rot: [0, 0, 180],
    }),
  );
  part('ct-frame-rear-lens', pin([0, -10.15, 76.6], [0, -1, 0], 0.85, 0.12));
  // Overlapping belly bands below the back plates.
  part('ct-frame-spine', box(-6.4, 6.4, -6.6, -2, 61.6, 72, 0.6));
  for (let i = 0; i < 3; i++)
    part(
      `ct-band-${i}`,
      armour(
        loft([
          [
            63 + i * 2.7,
            -4.6 - i * 0.4,
            4.6 + i * 0.4,
            -7.5 - i * 0.2,
            -4,
            0.5,
          ],
          [
            65.2 + i * 2.7,
            -4.9 - i * 0.4,
            4.9 + i * 0.4,
            -7.9 - i * 0.2,
            -4,
            0.5,
          ],
        ]),
      ),
    );
  part(
    'ct-nape',
    armour(
      loft([
        [82, -5.4, 5.4, -5.6, -3, 0.6],
        [86.9, -4.6, 4.6, -5, -3, 0.6],
      ]),
      { cuts: [X(0)], keep: [neg(Z(82.2))] },
    ),
  );
}

/** Rear of the belt and pelvis. */
export function rump(part: AddPart): void {
  part('ct-belt-lock', box(-2.4, 2.4, -7.7, -5, 56.6, 61.8, 0.5));
  part('ct-rump-ring', pin([0, -5.9, 51.8], [0, -1, 0], 2.3, 0.45));
  part('ct-frame-rump-eye', pin([0, -5.9, 51.8], [0, -1, 0], 1.6, 0.6));
  part(
    'ct-frame-rump-port',
    tile([4.7, -5.9, 52.2], [0, -1, 0], 1.7, 2.1, 0.14, 0.25),
  );
  part(
    'ct-rump-pad',
    panel(
      [-4.6, -5.9, 52],
      [0, -1, 0],
      [
        [-1.2, -1.6],
        [-1.2, 1],
        [-0.6, 1.6],
        [1.2, 1.6],
        [1.2, -1.6],
      ],
      0.4,
    ),
  );
  part('ct-frame-rump-grille', box(-3.6, 3.6, -5.6, -4, 45, 47.4, 0.2));
  for (let i = 0; i < 5; i++)
    part(
      `ct-rump-slat-${i}`,
      box(-3.1 + i * 1.35, -2.3 + i * 1.35, -5.9, -4, 45.1, 47.3, 0.15),
    );
}
