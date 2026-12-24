import type { AddPart, Vec3 } from '../mesh';

import { at, loft, tile, X } from '../sculpt';
import { yaw } from '../shapes';
import { place } from '../solids';
import { armour, facing, shell } from './form';

/** Heel and split toe, held apart so that the ankle drum shows between them. */
export function foot(part: AddPart, ankle: Vec3): void {
  const put: AddPart = (tag, m) =>
    part(tag, place(yaw(m, 0, 0, 6), { at: [ankle[0], ankle[1], 0] }));
  put(
    'frame-sole',
    shell([
      [0, -4.7, 4.7, -8, 4, 0.9],
      [3.4, -4.3, 4.3, -7.4, 4, 0.9],
      [6, -3.2, 3.2, -4.4, 4, 0.8],
    ]),
  );
  put(
    'heel',
    shell(
      [
        [0, -5.4, 5.4, -11.6, -5.4, 1.2],
        [2.2, -5.8, 5.8, -11.9, -5.2, 1.3],
        [6.6, -5.2, 5.2, -10.8, -5.9, 1.2],
        [8, -4.2, 4.2, -9.9, -6.4, 0.9],
      ],
      [at([0, 0, 2.6], [0, 0.06, 1])],
    ),
  );
  put(
    'toe',
    armour(
      [
        ...loft([
          [0, -5.9, 5.9, 3.2, 8, 0.8],
          [8, -5.3, 5.3, 3.4, 7, 0.8],
        ]),
        ...loft([
          [0, -4.7, 4.7, 13, 17, 1.3],
          [1.9, -4.6, 4.6, 13, 16.7, 1.2],
        ]),
      ],
      [X(1.9), X(-1.9)],
    ),
  );
  put(
    'frame-instep',
    shell([
      [4, -4.4, 4.4, 0, 6.6, 0.9],
      [9, -4.2, 4.2, 0.8, 6, 0.9],
    ]),
  );
  put(
    'instep',
    shell(
      [
        [6.9, -5.8, 5.8, 3.2, 9.4, 0.9],
        [8.9, -5.7, 5.7, 2, 9.4, 1],
        [11.4, -4.5, 4.5, 2.4, 6.6, 0.9],
      ],
      [],
    ),
  );
  put('instep-panel', tile([0, 8.05, 10.2], [0, 0.7, 0.75], 3.6, 2, 0.3, 0.25));
  for (const o of [1, -1])
    put(
      'ankle-guard-' + (o > 0 ? 'outer' : 'inner'),
      facing([
        [0, -3.5, 3.5, -3.7, 3.7, 1.7],
        [1.5, -3.5, 3.5, -3.7, 3.7, 1.7],
        [2.1, -2.9, 2.9, -3.1, 3.1, 1.4],
      ]).map(
        (t) =>
          t
            .map(([x, y, z]): Vec3 => [o * (4.9 + y), 7 - o * x, 4.3 + z])
            .slice() as typeof t,
      ),
    );
}
