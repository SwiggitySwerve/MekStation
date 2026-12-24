import type { AddPart } from '../mesh';

import { box, eachSide, mirrorX, slab, turned, xdrum } from '../shapes';
import { across, WAIST } from './layout';

const ANKLE_X = 18.6;
const STANCE = 3.5;
const SHIN_X = ANKLE_X - 0.5;

function leg(part: AddPart, y: number): void {
  const knee = y + 4.2;
  part('hip', xdrum([11.6, 0, 38.6], 2.7, 6, 1, 12));
  // Horizontal sections keep even the forward thigh clear of the hip cut.
  part(
    'thigh',
    slab(
      [
        [27, 9.3, 23.3, knee - 7, knee + 4.3],
        [30, 8.8, 23, knee - 7.3, knee + 5],
        [38.8, 7.6, 20.8, -6.1, 6.5],
        [40.3, 9.1, 19.4, -4.8, 5],
      ],
      1.8,
    ),
  );
  part('knee', xdrum([17, knee, 25.6], 5.3, 16, 1, 12));
  const x = SHIN_X,
    w = 5.6;
  part(
    'shin',
    slab(
      [
        [9, x - 5.4, x + 5.4, y - 5, y + 5.4],
        [20, x - 6.8, x + 6.8, y - 6.4, y + 7],
        [24, x - 6.6, x + 6.6, y - 5.6, y + 6],
      ],
      1.6,
    ),
  );
  const plate = y + 9.8;
  part(
    'greave',
    across(
      [
        [y + 3, 8.6],
        [plate - 0.4, 9.4],
        [plate - 0.4, 25.2],
        [plate - 1.8, 31],
        [plate - 4.8, 31],
        [y + 4, 24],
      ],
      x - w,
      x + w,
    ),
  );
  for (const [name, lo, hi] of [
    ['upper', 17.6, 25.2],
    ['lower', 9.4, 17.2],
  ] as const)
    part(
      'shin-' + name,
      box(x - w + 0.2, x + w - 0.2, plate - 2, plate, lo, hi, 0.38),
    );
  part('calf', box(x - 4, x + 4, y - 8, y - 4, 10.4, 22, 0.75));
  part('ankle', xdrum([ANKLE_X, y, 7.6], 3.6, 12.8, 1, 12));
}

function foot(part: AddPart, y: number): void {
  const x = ANKLE_X,
    toe = y + 14.4,
    heel = y - 7.6;
  const inner = x - 7.8,
    outer = x + 8.6;
  part(
    'sole',
    slab(
      [
        [0, inner + 0.5, outer - 0.5, heel, toe - 0.5],
        [0.7, inner, outer, heel, toe],
        [3.6, inner, outer, heel, toe],
        [6.8, inner + 1.8, outer - 1.8, y - 6, y + 6.8],
      ],
      2.4,
    ),
  );
  for (const s of [-1, 1]) {
    const mid = (inner + outer) / 2 + 3.5 * s;
    part(
      'toe-' + s,
      slab(
        [
          [2.9, mid - 3.2, mid + 3.2, y + 5, toe + 0.4],
          [4.2, mid - 3.2, mid + 3.2, y + 5, toe + 0.4],
          [6.9, mid - 2.8, mid + 2.8, y + 4.2, y + 8.3],
        ],
        0.85,
      ),
    );
  }
  // A broad recoil spade stands on the ground behind each heel.
  part(
    'spade',
    across(
      [
        [heel - 6, 0],
        [heel + 0.6, 0],
        [heel + 2.2, 6],
        [heel - 2, 7.6],
      ],
      inner + 1.8,
      outer - 1.8,
    ),
  );
  part('heel-hinge', xdrum([x + 0.4, heel, 5], 1.85, 14.8, 1, 8));
}

export function undercarriage(part: AddPart): void {
  const deck = WAIST - 1.3;
  part(
    'pelvis',
    slab(
      [
        [34, -5, 5, -5, 5],
        [39, -9.4, 9.4, -7, 7],
        [deck, -9, 9, -6.5, 6.5],
      ],
      1.6,
    ),
  );
  part(
    'apron',
    across(
      [
        [5.5, 33],
        [8.8, 35],
        [9.4, deck - 1.5],
        [5.5, deck - 0.7],
      ],
      -5.6,
      5.6,
      0.8,
    ),
  );
  part('rear-belt', box(-6, 6, -9.4, -5.6, 36.5, deck - 0.9, 0.8));
  part(
    'waist',
    turned(
      [0, 0, WAIST],
      [
        [0, -1.7],
        [11, -1.7],
        [11.8, -1.1],
        [11.8, 1.1],
        [11, 1.7],
        [8, 1.7],
        [8, 4.2],
        [0, 4.2],
      ],
      16,
    ),
  );
  eachSide((s, tag) => {
    const add: AddPart = (name, mesh) =>
      part(name + tag, s > 0 ? mesh : mirrorX(mesh));
    const y = -1 - s * STANCE;
    leg(add, y);
    foot(add, y);
  });
}
