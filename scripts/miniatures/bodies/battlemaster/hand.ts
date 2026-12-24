import type { AddPart, Mesh, Vec3 } from '../mesh';

import { plates, Y } from '../sculpt';
import { zdrum, type Side } from '../shapes';
import { place } from '../solids';

/** Armoured glove, closed: one block of four fingers with a thumb across
 * them. Made hanging from the wrist at the origin, back of the hand toward
 * +X, thumb toward +Y; `set` lays it on the forearm. The knuckles end in one
 * flat face 5.6 by 7.4. */
export function glove(part: AddPart, s: Side, set: (mesh: Mesh) => Mesh): void {
  const put: AddPart = (name, mesh) =>
    part('hand-' + name, set(place(mesh, { scale: [s, 1, 1] })));
  const wall = (
    outline: readonly (readonly [number, number])[],
    y0: number,
    y1: number,
  ): Vec3[] =>
    outline.flatMap(([x, z]): Vec3[] => [
      [x, y0, z],
      [x, y1, z],
    ]);
  put('frame-wrist', zdrum([0, 0, 0], 3, 4, 16));
  put(
    'palm',
    plates(
      wall(
        [
          [-2.4, -0.9],
          [2.6, -0.9],
          [3, -5.4],
          [-3, -5.4],
        ],
        -3.7,
        3.5,
      ),
      { bevel: 0.35 },
    ),
  );
  put(
    'back',
    plates(
      wall(
        [
          [2.2, -0.7],
          [3.7, -1.5],
          [4.4, -4.9],
          [2.2, -5.6],
        ],
        -3.5,
        3.3,
      ),
      { bevel: 0.35 },
    ),
  );
  put(
    'fingers',
    plates(
      wall(
        [
          [3.6, -4.8],
          [4.1, -6],
          [3.8, -9],
          [2.9, -9.9],
          [-2.9, -9.9],
          [-3.9, -8.9],
          [-3.9, -5],
          [-2.4, -4],
        ],
        -3.9,
        3.7,
      ),
      { cuts: [Y(-2), Y(-0.1), Y(1.8)], gap: 0.26, depth: 0.4, bevel: 0.25 },
    ),
  );
  put(
    'thumb',
    plates(
      wall(
        [
          [1.4, -2.2],
          [2.2, -4.4],
          [-0.6, -7.8],
          [-4.5, -7.6],
          [-4.7, -5.4],
          [-1.8, -2.4],
        ],
        2.9,
        5.1,
      ),
      { bevel: 0.35 },
    ),
  );
  put(
    'thumb-tip',
    plates(
      wall(
        [
          [-3.4, -5.2],
          [-3.4, -7.7],
          [-5.2, -7.5],
          [-5.2, -5.4],
        ],
        -0.4,
        4.6,
      ),
      { bevel: 0.35 },
    ),
  );
}
