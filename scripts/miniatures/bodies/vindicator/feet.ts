import type { AddPart, Mesh, Vec3 } from '../mesh';

import { at, neg, plates, tile, X, Y } from '../sculpt';
import { extrude, facePart, type Side } from '../shapes';
import { place } from '../solids';
import { bolt, octagon, panel } from './forms';

/** Degrees each foot turns outward against the hips. */
const TOE_OUT = { right: 8, left: 6 };

/** Heights with a plan from heel to toe, given for the right half. */
const stack = (
  rows: readonly [z: number, plan: readonly [number, number][]][],
): Vec3[] =>
  rows.flatMap(([z, plan]) =>
    plan.flatMap(([x, y]): Vec3[] => [
      [x, y, z],
      [-x, y, z],
    ]),
  );

/** Low, wide wedge of a foot in segments, under a collar of ankle guards. */
export function foot(part: AddPart, s: Side, ankle: Vec3): void {
  const put: AddPart = (name, m) =>
    part(
      name,
      place(m, {
        at: [ankle[0], ankle[1], 0],
        rot: [0, 0, -s * (s > 0 ? TOE_OUT.right : TOE_OUT.left)],
      }),
    );
  // Straight across the toes, broadest just behind them.
  const tread = (grow: number): [number, number][] => [
    [6 + grow, -1.4],
    [7.9 + grow, 10.6],
    [5.4 + grow * 0.6, 15 + grow],
  ];
  put(
    'sole',
    plates(
      stack([
        [0, tread(-0.4)],
        [1.6, tread(-0.3)],
      ]),
      { bevel: 0.18 },
    ),
  );
  const wall = stack([
    [0.8, tread(0)],
    [3.9, tread(-0.1)],
    [4.7, tread(-0.9)],
  ]);
  const seams = { gap: 0.36, depth: 0.55, bevel: 0.24 };
  const corner = (e: number) => at([e * 5.2, 15, 0], [e, 0.38, 0]);
  put(
    'toe-blocks',
    plates(wall, {
      ...seams,
      keep: [neg(Y(8.6))],
      cuts: [X(0), corner(1), corner(-1)],
    }),
  );
  put(
    'side-blocks',
    plates(wall, { ...seams, keep: [Y(8.3)], cuts: [X(0), Y(3.4)] }),
  );
  // Two broad flat slopes from the ankle down to the toe wall.
  put(
    'deck',
    plates(
      stack([
        [
          4,
          [
            [5.8, -1.4],
            [7, 10.2],
            [4.8, 13.7],
          ],
        ],
        [
          9.8,
          [
            [4.5, -1.4],
            [4.5, 2.6],
            [3.4, 4],
          ],
        ],
      ]),
      {
        cuts: [
          X(0),
          at([4.6, 13, 0], [1, 0.12, 0]),
          at([-4.6, 13, 0], [-1, 0.12, 0]),
        ],
        gap: 0.32,
        depth: 0.5,
        bevel: 0.28,
      },
    ),
  );
  for (const [i, e] of [1, -1].entries())
    for (const [j, y] of [5.2, 7].entries())
      put(
        `foot-bolt-${i}${j}`,
        facePart(
          [e * (6.95 + (y - 5.2) * 0.158), y, 2],
          [e, -0.16, 0],
          bolt(0.4, 0.35),
        ),
      );
  const heel = stack([
    [
      0,
      [
        [5.6, -1],
        [5.8, -6.4],
        [4.4, -8.6],
      ],
    ],
    [
      3.6,
      [
        [6, -1],
        [6.1, -6.6],
        [4.6, -9],
      ],
    ],
    [
      6.4,
      [
        [4.6, -1],
        [4.6, -5.8],
        [3.4, -7.4],
      ],
    ],
  ]);
  put(
    'heel',
    plates(heel, {
      cuts: [X(-2.2), X(2.2), Y(-4)],
      gap: 0.4,
      depth: 0.55,
      bevel: 0.3,
    }),
  );
  for (const [i, e] of [1, -1].entries()) {
    const side = (m: Mesh, y = 0, z = 0): Mesh =>
      facePart([e * 5, -0.7 + y, 11 + z], [e, 0, 0.05], m);
    put(
      'ankle-guard-' + i,
      side(extrude(octagon(7.8, 7.6, 2.2), -1.4, 1.9, 0.5)),
    );
    put('ankle-boss-' + i, side(panel(3.4, 3.2, 2.3, 0.8)));
    for (const [j, z] of [2.6, -2.6].entries())
      put(`ankle-bolt-${i}${j}`, side(bolt(0.36, 2.2), 0, z));
  }
  // Tongue from the shin down over the deck.
  put(
    'tongue',
    plates(
      [
        [15, 4.8, 2.5],
        [13.6, 6.2, 3.1],
        [8.6, 9.2, 3.1],
        [7, 9.4, 2.6],
      ].flatMap(([z, y, w]): Vec3[] => [
        [-w, 0, z],
        [-w, y - 0.7, z],
        [0.7 - w, y, z],
        [w - 0.7, y, z],
        [w, y - 0.7, z],
        [w, 0, z],
      ]),
      { bevel: 0.32 },
    ),
  );
  put('tongue-panel', tile([0, 8.55, 9.7], [0, 1, 0.6], 3.8, 2, 0.35, 0.25));
}
