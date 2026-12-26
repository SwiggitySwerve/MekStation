import type { AddPart, Mesh, Point2, Vec3 } from '../mesh';
import type { IPlane } from '../plates';

import { plates, tile, Y } from '../sculpt';
import {
  box,
  cutRect,
  facePart,
  ring,
  type Side,
  xdrum,
  zdrum,
} from '../shapes';
import { drum, lathe, loft, place } from '../solids';
import { fairing } from './forms';

/** Convex cross-sections [[x, z], ...] at stations along Y, joined into one
 * flat-sided block with crisp edges. */
type Station = readonly [y: number, outline: readonly Point2[]];
const wedge = (
  stations: readonly Station[],
  bevel = 0.28,
  cuts: readonly IPlane[] = [],
): Mesh =>
  plates(
    stations.flatMap(([y, outline]) =>
      outline.map(([x, z]): Vec3 => [x, y, z]),
    ),
    { bevel, cuts, gap: 0.27, depth: 0.48, coreBevel: 0.13 },
  );

/** Outline of a flank block: flush under the deck edge at the top, a face that
 * leans out to a ledge, and an undercut below. `k` insets the outer side,
 * `drop` lowers the top edge along the same face. */
const cheek = (inner: number, k = 0, drop = 0): Point2[] => [
  [inner, 5.15 - drop],
  [4.75 + drop * 0.405 - k, 5.15 - drop],
  [7.4 - k, -1.4],
  [7.4 - k, -3.1],
  [6.2 - k, -4.2 + k * 0.5],
  [inner, -4.2 + k * 0.5],
];

/** Upper half of a circle about (0, middle), seen from the front. */
const arc = (r: number, middle: number): Point2[] =>
  Array.from({ length: 11 }, (_, i): Point2 => {
    const a = Math.PI * (1 - i / 10);
    return [r * Math.cos(a), middle + r * Math.sin(a)];
  });

export function arm(part: AddPart, side: Side): void {
  const prefix = side === 1 ? 'ra-' : 'la-';
  const add: AddPart = (name, m) =>
    part(
      prefix + name,
      place(m, {
        at: [side * 29.4, 0, 75.7],
        scale: [side, 1, 1],
      }),
    );
  add('frame-pivot', xdrum([-6.6, 0, 0], 6, 7.5, 1, 20));
  // The core. Its outer wall is the back of the pocket, its rear end the floor
  // of the slot.
  add(
    'carriage',
    fairing(
      [
        [-7.6, -4.2, 3, -4.4, 4.4, 0.9],
        [-5, -4.6, 3.1, -4.6, 4.7, 1.2],
        [12, -4.6, 3.1, -4.6, 4.7, 1.2],
        [19.5, -4.6, 2.4, -4.6, 5.6, 1.1],
      ],
      0.28,
      [Y(7)],
    ),
  );
  // Two square blocks close the flank, flush under the deck edge. A short
  // pocket stays open between them, in the upper half only.
  add(
    'breech',
    wedge([
      [-9.9, cheek(4.3, 0.8, 1)],
      [-8.9, cheek(4, 0, 0.8)],
      [-7.1, cheek(3)],
      [-2.7, cheek(2)],
    ]),
  );
  add(
    'forward-cheek',
    wedge([
      [3.9, cheek(1.5)],
      [10.6, cheek(1.5)],
      [13.4, cheek(1.5, 1.9)],
    ]),
  );
  // The rail steps down with the cap at the rear end.
  const rail = (y0: number, y1: number, drop: number, cuts: IPlane[]): Mesh =>
    wedge(
      [y0, y1].map(
        (y): Station => [
          y,
          [
            [2, 6.35 - drop],
            [3.8, 6.35 - drop],
            [4.85, 5.5 - drop],
            [4.85, 4.75 - drop],
            [4.4, 4.2 - drop],
            [2, 4.2 - drop],
          ],
        ],
      ),
      0.2,
      cuts,
    );
  add('upper-rail', [
    ...rail(-6.95, 13.4, 0, [Y(-2.85), Y(4.05)]),
    ...rail(-9.4, -7.2, 0.8, []),
  ]);
  // The solid flank below the pocket. Its top is the pocket floor.
  add(
    'sill',
    wedge(
      [-6, 7].map(
        (y): Station => [
          y,
          [
            [1.5, 1.1],
            [3.2, 1],
            [6.4, -0.1],
            [7.1, -1.5],
            [7.1, -3],
            [5.95, -4],
            [1.5, -4],
          ],
        ],
      ),
      0.2,
    ),
  );
  // Two equal-depth beds with a recessed seam between their inner edges. The
  // lower one deepens from the shallow casing to its full seat.
  add(
    'upper-cradle',
    fairing(
      [
        [12, -5.1, 5.1, 0.23, 7.11, 1.3],
        [18.4, -5.1, 5.1, 0.23, 7.11, 1.3],
        [23, -4.91, 4.91, 0.23, 7.11, 1.3],
        [25, -4.62, 4.62, 0.23, 7.11, 1.28],
      ],
      0.23,
      [Y(20.85)],
    ),
  );
  add(
    'lower-cradle',
    fairing(
      [
        [19.2, -5.1, 5.1, -5.2, -0.04, 1.3],
        [23, -4.91, 4.91, -7.09, -0.04, 1.3],
        [25, -4.62, 4.62, -6.9, -0.04, 1.28],
      ],
      0.23,
      [Y(20.85)],
    ),
  );
  add('web', box(-4, 4, 16.5, 24.43, -1.2, 1.4, 0.16));

  add('trunnion', xdrum([-6.5, 0, 0], 6.4, 1.7, 1, 20));
  // A small ribbed panel on the back wall of the pocket, a lug on its floor.
  add(
    'hinge',
    [-0.6, 0.6, 1.8].flatMap((y) =>
      box(3.1, 3.75, y - 0.34, y + 0.34, 1.25, 3.75, 0.16),
    ),
  );
  add('frame-hinge', box(2.6, 3.3, -1.25, 2.45, 1, 4, 0.18));
  add('axle', tile([5.2, 0.8, 0.35], [0.325, 0, 0.946], 1.7, 0.75, 0.4, 0.16));
  add('frame-vent', box(-3, 3, -7.95, -6.9, -4.2, 2.6, 0.15));
  // A round port sits low in the outer rear corner.
  add(
    'vanes',
    facePart([5.3, -9.65, -2.2], [0, -1, 0], ring(0.62, 1.1, 0.4, 0.13, 14)),
  );
  // Two upright rails and two cross bars in front of the dark slot, on a chin
  // plate, under the cap at the end of the deck.
  add('rear-lock', [
    ...[-3.25, 3.25].flatMap((x) => zdrum([x, -9.05, -1.7], 0.9, 4.4, 12)),
    ...[-0.4, -1.65].flatMap((z) =>
      box(-3, 3, -8.95, -8.15, z - 0.34, z + 0.34, 0.18),
    ),
    ...wedge(
      [
        [-10.1, cutRect(-3.1, 3.1, -4.45, -3.6, 0.3)],
        [-9.2, cutRect(-4.2, 4.2, -4.7, -3.35, 0.4)],
        [-7, cutRect(-4.4, 4.4, -4.7, -3.2, 0.4)],
      ],
      0.2,
    ),
  ]);
  add(
    'frame-recess',
    facePart([5.3, -9.65, -2.2], [0, -1, 0], drum(0.72, 0.2, 12)),
  );
  // A strip of hull shows under the flank. It deepens inboard to a keel that
  // covers the lower rim of the shoulder disc.
  add(
    'skirt',
    wedge(
      (
        [
          [-7.4, -4.9],
          [-4.6, -6.5],
          [4.6, -6.5],
          [11.5, -5.3],
        ] as Point2[]
      ).map(
        ([y, keel]): Station => [
          y,
          [
            [4.4, -3.8],
            [4.4, -4.6],
            [3.8, -4.9],
            [-1.8, keel],
            [-3.6, keel],
            [-4.4, -4.6],
            [-4.4, -3.8],
          ],
        ],
      ),
      0.22,
      [Y(1.5)],
    ),
  );
  // The deck is a narrow strip. Its inner edge falls away steeply and leaves a
  // gap to the torso. The cap at the rear end sits a step lower.
  add('receiver-spine', [
    ...wedge(
      [-7, 12].map(
        (y): Station => [
          y,
          [
            [3.9, 4],
            [3.9, 6.6],
            [-2, 6.6],
            [-4.5, 4.3],
            [-4.5, 4],
          ],
        ],
      ),
      0.22,
      [Y(-2.85)],
    ),
    ...wedge(
      (
        [
          [-7.25, 0],
          [-9.7, 0],
          [-10.9, 1],
        ] as Point2[]
      ).map(
        ([y, k]): Station => [
          y,
          [
            [-4.5 + k, 1.2 + k * 0.4],
            [-4.5 + k, 3.6 - k * 0.6],
            [-2.1 + k * 0.2, 5.8 - k * 1.1],
            [3.5 - k * 1.1, 5.8 - k * 1.1],
            [4.6 - k, 4.8 - k * 1.5],
            [4.6 - k, 1.2 + k * 0.4],
            [3.8 - k, 0.4 + k * 0.4],
            [-3.7 + k, 0.4 + k * 0.4],
          ],
        ],
      ),
      0.24,
    ),
  ]);
  // A half-round housing keeps its full section back to a blunt rear face with
  // two small fittings.
  const housing: Point2[] = [[-2.6, 5.6], ...arc(2.45, 7.1), [3, 6.35]];
  add('sight', [
    ...wedge(
      [
        [5.2, housing],
        [12.4, housing],
      ],
      0.24,
    ),
    ...box(-1.5, 0.3, 4.3, 5.6, 6.3, 7.9, 0.2),
    ...facePart([1.2, 5.4, 7.5], [0, -1, 0], drum(0.55, 0.85, 10)),
  ]);
  // A thin curved brow stands ahead of the lens.
  add(
    'sight-ring',
    loft(
      arc(1, 0).map(([x, z], i, all): Vec3[] => {
        const end = i === 0 || i === all.length - 1;
        return (
          [
            [1.95, 12],
            [2.55, 12],
            [2.55, 13.25],
            [2.4, 13.45],
            [2.1, 13.45],
            [1.95, 13.25],
          ] as Point2[]
        ).map(([r, y]) => [r * x, y, end ? 6.35 : 7.1 + r * z]);
      }),
    ),
  );
  add('frame-sight', facePart([0, 12.1, 7.2], [0, 1, 0], drum(1.8, 0.75, 16)));
  // The casing closes around the beds in two halves. Ahead of its front edge
  // the beds stand alone as a narrower collar for the guns.
  const half = (k: number): Point2[] => [
    [0.135, -5.3 + k],
    [4.2 - k, -5.3 + k],
    [5.6 - k, -3.9 + k],
    [5.6 - k, 5.9 - k],
    [4.2 - k, 7.3 - k],
    [0.135, 7.3 - k],
  ];
  for (const sign of [-1, 1] as const) {
    add(
      'cheek-' + sign,
      place(
        wedge(
          [
            [11, half(0.7)],
            [12, half(0)],
            [19.7, half(0)],
            [20.2, half(0.3)],
          ],
          0.2,
        ),
        { scale: [sign, 1, 1] },
      ),
    );
  }
  add('rail', box(5.1, 6.3, 14.1, 16.3, -3.6, 2.8, 0.3));
  // Three small round ribs in each flank, at the front edge of the casing.
  const rib = lathe(
    [
      [0, 0],
      [0.36, 0],
      [0.6, 0.24],
      [0.6, 1.76],
      [0.36, 2],
      [0, 2],
    ],
    12,
  );
  for (let j = 0; j < 3; j++) {
    add(
      'link-' + j,
      [-5.6, 5.6].flatMap((x) => place(rib, { at: [x, 17.4, 0.1 - j * 1.55] })),
    );
  }
}
