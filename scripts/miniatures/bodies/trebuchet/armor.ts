import type { AddPart, Vec3 } from '../mesh';

import { rack } from '../concave';
import { hand } from '../hand';
import {
  barrel,
  beam,
  box,
  eachSide,
  extrude,
  frame,
  pairs,
  slab,
  sx,
  turned,
  vents,
  xdrum,
} from '../shapes';
import { hull, place } from '../solids';

/** A stock launcher lifts out as one shell. Its flat, closed backing stays
 * with the armour even on a variant without a launcher. A square rim and
 * four-sided wells keep the lip and all 15 openings identical after board
 * simplification. The gallery replaces the whole face with full-size tubes. */
function launcher(x: number, y: number, z: number) {
  const wells: Vec3[] = [];
  for (let j = -1; j <= 1; j++)
    for (let i = -2; i <= 2; i++) wells.push([x + 2.05 * i, z + 2.5 * j, 0.79]);
  return rack(
    x - 5.8,
    x + 5.8,
    y - 1.4,
    y + 2.5,
    z - 4.2,
    z + 4.2,
    wells,
    2,
    0,
    4,
  );
}

export function chest(part: AddPart): void {
  const both = pairs(part);
  part(
    'bearing',
    turned(
      [0, 0, 57],
      [
        [0, -2],
        [7.8, -2],
        [8.7, -1.3],
        [8.7, 1.2],
        [7.7, 2.1],
        [0, 2.1],
      ],
      20,
    ),
  );
  part(
    'sternum',
    slab(
      [
        [58, -6, 6, -3, 6],
        [66, -6, 6, -3, 13],
        [83, -6, 6, -2, 13],
        [87, -5, 5, -1, 9],
      ],
      1,
    ),
  );
  both(
    'flank',
    slab(
      [
        [61, 5, 14, -2, 7],
        [65, 5, 20, -3, 11],
        [83, 5, 20, -3, 11],
        [86, 5, 18, -4, 9],
      ],
      1,
    ),
  );
  both(
    'cheek',
    extrude(
      [
        [5.7, 66],
        [15, 64.4],
        [20, 68],
        [20, 83.5],
        [17.6, 86],
        [5.7, 86],
      ],
      7.6,
      13.5,
      0.85,
    ),
  );
  both('cheek-rim', box(6.6, 18.6, 12.9, 14.2, 83.3, 84.6, 0.3));
  both('cooler', vents([12.4, 13.5, 68.5], 9.3, 3.8, 3));
  both(
    'ridge',
    slab(
      [
        [82, 5.6, 20.8, -7, 13.6],
        [87.8, 6, 20.8, -7, 13.6],
        [90.8, 10, 20.6, -6.7, 11.8],
      ],
      0.65,
    ),
  );
  both(
    'lower-plate',
    extrude(
      [
        [5.8, 62.6],
        [10, 59.5],
        [15.6, 59.5],
        [20.5, 63.6],
        [20.5, 69.5],
        [5.8, 69.5],
      ],
      3.5,
      13.2,
      0.62,
    ),
  );
  both('edge', box(18.5, 20.9, 7.8, 13.6, 70, 83, 0.35));
  part('intake', vents([-12.8, 13.65, 77.1], 10, 8.5, 5));
  part('WEAPON-chest', launcher(12.8, 13.5, 77.2));
  part(
    'keel',
    extrude(
      [
        [-3.8, 68],
        [0, 65],
        [3.8, 68],
        [3.8, 82.5],
        [-3.8, 82.5],
      ],
      11,
      13.9,
    ),
  );
  // Deep visor surround, central divider and jaw guard.
  frame(-5.6, 5.6, 89.9, 95.8, 7.6, 11.4, 1.15).forEach((m, i) =>
    part('canopy-' + i, m),
  );
  part('divider', box(-0.42, 0.42, 8.4, 11.55, 90.7, 95, 0.2));
  part(
    'jaw',
    extrude(
      [
        [-5.3, 84.3],
        [5.3, 84.3],
        [5.7, 90.4],
        [-5.7, 90.4],
      ],
      6.3,
      14.7,
      0.55,
    ),
  );
  both(
    'guard',
    beam([5.4, 8.2, 94.8], [7.3, 6.3, 88], [1.5, 2.3], [2.2, 3], 0.38),
  );
}

export function arms(part: AddPart): void {
  const both = pairs(part);
  // A single deep skirt wraps each shoulder, with a flared lip over the
  // pivot. The lifting arm runs inside the skirt all the way to the axle.
  both('axle', xdrum([21, 0, 81], 5.6, 12));
  both(
    'pauldron',
    slab(
      [
        [75, 22, 32, -6, 6],
        [82, 21, 34, -8, 8],
        [87.5, 21.5, 32, -7.4, 7.4],
        [90.5, 23, 27.5, -6, 6],
      ],
      1.6,
    ),
  );
  both('shoulder-band', box(21.3, 34.4, -8.4, 8.4, 80.7, 83, 0.65));
  both('shoulder-boss', xdrum([33.3, 0, 81.8], 4.5, 3));
  eachSide((s, tag) => {
    // The left cuff hangs lower to leave the launcher and laser separate.
    const z = s === 1 ? 65 : 60;
    part(
      'upper-arm' + tag,
      beam([26 * s, 0, 82], [29.5 * s, -1, z], [9, 10], [8, 8], 1.35),
    );
    part('elbow' + tag, xdrum([29.5 * s, -0.8, z], 5.3, 13.2, s));
    const y = s === 1 ? 24 : 20;
    const span = sx(s, 22.3, 36.7);
    part(
      'sleeve' + tag,
      beam(
        [29.5 * s, -2, z],
        [29.5 * s, y - 2, z],
        [11.4, 10.8],
        [14.3, 14.2],
        2,
      ),
    );
    part(
      'cuff' + tag,
      box(...span, y - 11, y, s === 1 ? z - 7.8 : z - 10.8, z + 7.8, 1.05),
    );
    part(
      'brace' + tag,
      box(...sx(s, 35.3, 37.4), y - 10, y - 2, z - 4.5, z + 4.5, 0.62),
    );
    part(
      'wrist-band' + tag,
      box(...sx(s, 22, 37), y - 12, y - 9, z - 7.6, z + 7.6, 0.72),
    );
    const laser = (x: number, h: number) =>
      place(barrel(1.13, 11.5, 1.44, 0.54, 16), { at: [x, y - 1.25, h] });
    if (s === 1) {
      part('WEAPON-inner', laser(26, z));
      part('WEAPON-outer', laser(33, z));
    } else {
      part('WEAPON-arm', launcher(-29.5, y, z + 2.6));
      part('WEAPON-left', laser(-29.5, z - 6.9));
      hand([29.5, 13, z - 10], s, part);
    }
  });
}

export function legArmour(part: AddPart): void {
  const both = pairs(part);
  both(
    'knee',
    extrude(
      [
        [9, 36],
        [11, 32.6],
        [18.2, 32.6],
        [20, 36],
        [19, 41],
        [10, 41],
      ],
      10,
      16.8,
      0.85,
    ),
  );
  both(
    'greave',
    slab(
      [
        [15, 10.2, 19.1, 1, 6],
        [18, 9.3, 19.9, 1, 10.6],
        [28, 9.3, 19.9, 6, 13.6],
        [31, 10.4, 18.9, 8, 13.6],
      ],
      0.8,
    ),
  );
  both('keel', beam([14.5, 9, 17], [14.5, 13.4, 29.8], [2, 2.5], [3, 2], 0.55));
  for (const x of [12, 18])
    both(
      'toe-' + x,
      hull(
        [x - 1.75, x + 1.75].flatMap((a): Vec3[] => [
          [a, 9.4, 6.4],
          [a, 9.4, 8.3],
          [a, 11.4, 7.4],
          [a, 13.2, 5.2],
          [a, 16.4, 3.7],
          [a, 16.4, 1.6],
          [a, 13, 3],
        ]),
      ),
    );
  both(
    'heel',
    hull(
      [12.4, 18].flatMap((a): Vec3[] => [
        [a, -7.4, 6.2],
        [a, -7.4, 8.2],
        [a, -10.4, 6.6],
        [a, -13.4, 4.6],
        [a, -13.4, 2.6],
        [a, -10, 3.6],
      ]),
    ),
  );
}
