import type { AddPart, Mesh, Vec3 } from '../mesh';

import { at, loft, neg, plates, tile, X, Z } from '../sculpt';
import { box, eachSide, facePart, xdrum, zdrum } from '../shapes';
import { drum, lathe, place } from '../solids';
import { grille, pair, profile, shell, slotted, solid, tunnel } from './forms';

export function belly(add: AddPart): void {
  add(
    'ct-belly',
    solid(
      [-10.6, 10.6, -8, 12, 61, 69.6],
      [
        at([0, 12, 65], [0, 1, -0.14]),
        at([0, 11.6, 62.4], [0, 0.6, -0.8]),
        ...pair([8.6, 12, 65], [0.72, 0.7, -0.08]),
        ...pair([10.6, 0, 63.4], [0.7, 0, -0.72]),
      ],
      { cuts: [Z(65), X(2.8)], bevel: 0.35 },
    ),
  );
  add(
    'ct-belly-plate',
    tile([4.6, 11.75, 63.7], [0, 1, -0.14], 4.4, 1, 0.3, 0.1),
  );
  // Slatted cooler on the right side only.
  const cooler: Vec3 = [12.2, 9.4, 65.4];
  const face: Vec3 = [0.5, 0.87, 0];
  add(
    'rt-cooler',
    solid(
      [8, 14.2, -5, 11, 61.4, 69.4],
      [
        at(cooler, face),
        at([12.2, 9.4, 68.2], [0.4, 0.5, 0.76]),
        at([12.2, 9.4, 62.6], [0.4, 0.5, -0.76]),
      ],
    ),
  );
  grille(
    (name, m) => add('rt-' + name, m),
    'cooler-grille',
    cooler,
    face,
    [4.2, 5.4],
    6,
  );
  // Small laser housing on the left side only. Its round front is flat, so a
  // gun of any size carries it on.
  add(
    'lt-housing',
    tunnel(
      [
        [1, -13.6, -5.2, 61, 69, 2.1],
        [12.2, -13.6, -5.2, 61, 69, 2.1],
        [13.4, -12.9, -5.9, 61.7, 68.3, 1.9],
      ],
      { cuts: [at([0, 9.6, 0], [0, 1, 0])], gap: 0.3 },
    ),
  );
  add(
    'lt-housing-collar',
    place(
      lathe(
        [
          [0, 0],
          [3.7, 0],
          [3.7, 1.7],
          [3.45, 1.95],
          [0, 1.95],
        ],
        24,
      ),
      { at: [-9.4, 12.8, 65] },
    ),
  );
  add('ct-frame-waist', zdrum([0, 0, 60.4], 6.6, 5, 20));
}

export function pelvis(add: AddPart): void {
  add(
    'ct-belt',
    shell(
      [
        [54.4, -7, 7, -7, 7.8, 1.8],
        [56.8, -10.4, 10.4, -8, 10, 2.8],
        [59, -10.8, 10.8, -8, 10.2, 3],
        [60.8, -9, 9, -7.2, 8.8, 2.6],
      ],
      { cuts: [X(4.4), neg(X(-4.4)), X(0)], gap: 0.3, bevel: 0.35 },
    ),
  );
  eachSide((s, tag) => {
    add(
      'ct-lug' + tag,
      tile([4.4 * s, 9.6, 56.6], [0, 1, -0.3], 1, 2.4, 0.7, 0.15),
    );
    add(
      'ct-button' + tag,
      facePart([7.2 * s, 9.9, 58], [0.12 * s, 1, 0], drum(0.95, 0.6, 14)),
    );
  });
  crotch(add);
  add(
    'ct-tail',
    profile(
      -5.2,
      5.2,
      [
        [-4, 57.6],
        [-9.4, 57.4],
        [-10.2, 54.6],
        [-8.8, 45.4],
        [-6.4, 43.4],
        [-4, 43.4],
      ],
      { cuts: [Z(54), Z(49)], gap: 0.3 },
    ),
  );
  // Ribbed hip sockets between the box and the thighs.
  eachSide((s, tag) =>
    [
      [6.6, 4.9],
      [8, 4.3],
      [9.4, 4.9],
      [10.8, 4.3],
    ].forEach(([x, r], i) =>
      add(`ct-frame-socket-${i}${tag}`, xdrum([x * s, 0, 50.4], r, 1.7, s, 20)),
    ),
  );
}

/** Long box between the legs: a header with a button and a ribbed slot over
 * one narrow, split panel (unit's right) and one wide one. */
function crotch(add: AddPart): void {
  const form = (x0: number, x1: number, z0: number, z1: number): Vec3[] =>
    loft([
      [z0, x0, x1, -6, 8 - (z0 < 44 ? 1.2 : 0), 0.8],
      [z0 + 1.6, x0, x1, -6, 8.4, 0.8],
      [z1, x0, x1, -6, 8.8, 0.8],
    ]);
  add(
    'ct-box-right',
    plates(form(1.1, 5.8, 43.2, 52), {
      cuts: [Z(48.6)],
      gap: 0.3,
      bevel: 0.35,
    }),
  );
  add('ct-box-left', plates(form(-5.8, 0.8, 43.2, 52), { bevel: 0.35 }));
  const header = slotted(
    form(-5.9, 5.9, 52.3, 56),
    { x: [-4.6, 1.6], z: [53, 55], from: 4 },
    { depth: 0.7 },
  );
  add('ct-header', header.armor);
  add('ct-frame-header-bed', header.bed);
  const ribs: Mesh = Array.from({ length: 6 }, (_, i) =>
    box(-4.1 + i * 0.95, -3.6 + i * 0.95, 7.6, 8.6, 53.3, 54.7, 0.1),
  ).flat();
  add('ct-header-ribs', ribs);
  add('ct-header-button', place(drum(0.85, 1.2, 14), { at: [3.4, 8, 54] }));
  add(
    'ct-keel',
    shell([
      [41.4, -3.8, 3.8, -4.4, 5, 1],
      [42.4, -4.8, 4.8, -5, 6.2, 1.2],
      [44, -5, 5, -5, 6.6, 1.2],
    ]),
  );
}
