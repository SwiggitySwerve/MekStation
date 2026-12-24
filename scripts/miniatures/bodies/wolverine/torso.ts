/** The WVR's boat-shaped chest, stepped shoulders and narrow, raked cab. */
import type { AddPart } from '../mesh';

import {
  beam,
  box,
  extrude,
  pairs,
  slab,
  turned,
  vents,
  xdrum,
  zdrum,
} from '../shapes';
import { CORE, DECK, KEEL, WAIST } from './print';

const FRONT = 19;
const CHEST_TOP = 78;
const OUTER = 23;
const ROOF = 86;
const BROW = 91.5;
const GLASS = 88.3;
const GLASS_TOP = GLASS + 2.4;
const CHEEK_FACE = 14;
const SPINE_BACK = -21;
const EXHAUST_BACK = -18;

export function torso(part: AddPart): void {
  const pair = pairs(part);
  part(
    'bearing',
    turned(
      [0, 0, WAIST],
      [
        [0, -1.2],
        [10, -1.2],
        [10, 0],
        [11.6, 0.5],
        [11.6, 2.3],
        [10.5, 2.7],
        [10.5, KEEL - WAIST + 1.6],
        [0, KEEL - WAIST + 1.6],
      ],
      16,
    ),
  );
  part(
    'bow',
    extrude(
      [
        [-5, KEEL],
        [-9, 70],
        [-9, DECK],
        [-6, CHEST_TOP],
        [6, CHEST_TOP],
        [9, DECK],
        [9, 70],
        [5, KEEL],
      ],
      12,
      FRONT,
      0.85,
    ),
  );
  pair(
    'bow-strake',
    slab(
      [
        [KEEL + 1, 5, 8, 10, 17],
        [71, 8, 11.5, 10, 18],
        [DECK + 1, 8, 11.5, 9, 18],
      ],
      0.5,
    ),
  );
  pair(
    'bow-rib',
    beam(
      [4.7, FRONT - 0.3, 66],
      [7, FRONT - 0.1, DECK],
      [1.6, 1.6],
      [1.6, 1.6],
      0.25,
    ),
  );
  part(
    'deck',
    slab(
      [
        [DECK - 1, -CORE, CORE, -17, 16],
        [CHEST_TOP, -CORE, CORE, -17, 15],
        [82, -8, 8, -14, 12],
      ],
      2.2,
    ),
  );
  part('spine', box(-5, 5, SPINE_BACK, -13, 68, 82, 1.4));
  part('radiator', vents([0, SPINE_BACK, 75], 7.2, 10, 3, true));
  // Low inner webs tie the two gun decks into the retained hull.
  pair('web', box(CORE - 2, CORE + 4, -13, 12, 68, 80, 1.3));
  pair(
    'sponson',
    slab(
      [
        [KEEL - 1, CORE + 2, 19, -12, 10],
        [69, CORE + 0.6, OUTER, -16, 12],
        [81, CORE + 0.6, OUTER, -16, 12],
        [ROOF, CORE + 0.6, OUTER - 1, -14, 9],
      ],
      1.7,
    ),
  );
  const bottom = KEEL - 2.5;
  pair(
    'cheek',
    extrude(
      [
        [9, 66],
        [11, bottom],
        [21.8, bottom],
        [OUTER, 65],
        [OUTER, 82.5],
        [21, 85],
        [11, 85],
        [9, 82],
      ],
      6,
      CHEEK_FACE,
      0.55,
    ),
  );
  // The two bands follow the flare of the bow to the shoulder shelves.
  pair(
    'chest-band',
    extrude(
      [
        [10, 71],
        [10, 68.5],
        [21.5, 71.5],
        [22.5, 74.5],
      ],
      CHEEK_FACE - 2,
      CHEEK_FACE + 1,
      0.4,
    ),
  );
  pair(
    'chest-lip',
    extrude(
      [
        [10.5, 78],
        [10.5, 75.6],
        [22.5, 78.6],
        [22.5, 81],
      ],
      CHEEK_FACE - 2,
      CHEEK_FACE + 1,
      0.4,
    ),
  );
  pair('rail-base', box(12.5, OUTER - 1.5, -13, 9, 80, ROOF - 1, 0.9));
  pair('launch-rail', box(12.4, OUTER - 0.1, -14, 11, ROOF - 3, ROOF, 0.55));
  pair('exhaust', box(13, 21, EXHAUST_BACK, -14, 68, 81, 0.8));
  pair('vanes', vents([17, EXHAUST_BACK, 74.5], 6, 10, 3, true));
  pair('arm-bearing', xdrum([OUTER, -5, 76], 5.8, 6, 1, 12));
}

export function cockpit(part: AddPart): void {
  // A short socket below the glass leaves a flush plate for the head gun.
  part('chin', box(-5.5, 5.5, 9, FRONT, CHEST_TOP - 0.6, 86.5, 0.8));
  part('socket', box(-5, 5, FRONT - 1, FRONT + 0.8, 78.8, 86, 0.45));
  part('cab-base', zdrum([0, 0, 82], 7.5, 5, 12));
  part(
    'cab',
    slab(
      [
        [83, -6.2, 6.2, -10, 14],
        [BROW, -5.6, 5.6, -8, 9],
        [94, -4.5, 4.5, -7, 6],
      ],
      1.4,
    ),
  );
  part(
    'bezel',
    slab(
      [
        [86, -6, 6, 6, 15],
        [BROW, -6, 6, 5, 12],
      ],
      0.7,
    ),
  );
  part(
    'glass',
    slab(
      [
        [GLASS, -4.8, 4.8, 10, 15.3],
        [GLASS_TOP, -4.8, 4.8, 9, 14],
      ],
      0.6,
    ),
  );
  part('sunshade', box(-6.3, 6.3, 4, 14.5, GLASS_TOP, BROW + 0.9, 0.4));
  part('hatch', box(-4.3, 4.3, -6, 4, 93, 95, 0.5));
  const pair = pairs(part);
  pair('radio', box(4.3, 6.9, -8, -1, 85, 92, 0.8));
  // Keep the entire cap inside the gallery's head cut at either level.
  const x = 6.2,
    y = -13;
  pair('aerial', beam([5.5, -5, 91], [x, y, 99.5], [1.5, 1.5], [1, 1], 0.2));
  pair('aerial-tip', box(x - 0.7, x + 0.7, y - 0.7, y + 0.7, 98.5, 100, 0.3));
}
