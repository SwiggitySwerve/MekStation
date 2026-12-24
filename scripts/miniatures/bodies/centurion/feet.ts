import type { AddPart, Vec3 } from '../mesh';

import { loft, sym, tile } from '../sculpt';
import { box, facePart, xdrum, type Side } from '../shapes';
import { place } from '../solids';
import { armour, cover, slot } from './kit';

/** Collar around the ankle over a broad foot with two split toes. */
export function foot(add: AddPart, [x, y]: Vec3, s: Side): void {
  const part: AddPart = (name, m) =>
    add(name, place(m, { at: [x, y, 0], rot: [0, 0, -9 * s] }));
  part(
    'heel',
    armour(
      sym([
        [3.6, 3, 0],
        [3.4, -9, 0],
        [3.6, 3, 2],
        [3.2, -9.4, 2.4],
        [3.6, 3, 7.6],
        [3, -4, 7.2],
      ]),
    ),
  );
  for (const t of [-1, 1] as const) {
    const tag = t > 0 ? '-right' : '-left';
    const side = (points: readonly Vec3[]): Vec3[] =>
      points.map(([a, b, c]): Vec3 => [a * t, b, c]);
    part(
      'sole' + tag,
      armour(
        side([
          [3.2, 2.6, 0],
          [7.8, 2.6, 0],
          [3.2, -8.8, 0],
          [6.9, -8.6, 0],
          [7.8, 2.6, 3],
          [6.8, -8.8, 2.8],
          [4.6, 2.6, 6.9],
          [4.2, -4.6, 6.7],
          [3.2, 2.6, 6.9],
          [3.2, -4.6, 6.7],
        ]),
      ),
    );
    part(
      'toe' + tag,
      armour(
        side([
          [1.7, 2.8, 0],
          [7.6, 2.8, 0],
          [1.7, 15.8, 0],
          [6.4, 15, 0],
          [1.7, 15.7, 2.4],
          [6.2, 14.8, 2.2],
          [2, 14.6, 3.2],
          [5.8, 13.8, 3],
          [7.5, 2.8, 3.8],
          [1.7, 4.4, 7.2],
          [4.6, 4, 7],
        ]),
      ),
    );
    part(
      'frame-toe-notch' + tag,
      facePart(
        [4 * t, 15.3, 1.3],
        [0.14 * t, 1, 0],
        box(-1.1, 1.1, -0.6, 0.16, -0.7, 0.6, 0.2),
      ),
    );
    part(
      'clamp' + tag,
      tile([3.6 * t, 6.8, 5.9], [0, 0.34, 1], 2, 3, 0.7, 0.4),
    );
    part('disc' + tag, cover([5.6 * t, -0.6, 10.4], [t, 0, 0], 3.1, 1.2));
    part(
      'frame-disc-slot' + tag,
      slot([5.6 * t, -0.6, 10.4], [t, 0, 0], 1.8, 1.2),
    );
  }
  part(
    'toe-middle',
    armour(
      sym([
        [1.5, 2.8, 0],
        [1.5, 15.2, 0],
        [1.5, 15.1, 2],
        [1.5, 14, 2.8],
        [1.5, 4.4, 6.6],
      ]),
    ),
  );
  part(
    'bridge',
    armour(
      sym([
        [1.6, 3, 7.9],
        [1, 9.4, 5.6],
        [1.6, 3, 4],
        [1, 9.6, 4],
      ]),
    ),
  );
  part('latch', tile([0, 9.2, 5.7], [0, 0.36, 1], 1.1, 3.4, 0.7, 0.25));
  // Broad band across the front of the ankle.
  part(
    'cuff',
    armour([
      ...sym([
        [3.6, 6.8, 8],
        [3.6, 6.1, 14.2],
        [5.9, 3.6, 8],
        [5.9, 3.2, 14.2],
        [5.9, -1.8, 8.4],
        [5.9, -1.8, 13.8],
        [3.2, 6, 7.2],
        [5.2, 3, 7.2],
      ]),
    ]),
  );
  part(
    'cuff-tab',
    armour(
      loft([
        [12.4, -1.7, 1.7, 4, 6.9, 0.4],
        [15.4, -2.1, 2.1, 4, 6.4, 0.4],
      ]),
    ),
  );
  part('frame-ankle', xdrum([0, -0.6, 10.4], 3.2, 11.4, 1, 24));
  part('frame-heel-link', box(-2, 2, -6.4, -1, 5, 11.4, 0.5));
}
