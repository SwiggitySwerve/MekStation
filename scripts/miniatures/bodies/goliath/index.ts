/**
 * Goliath. Retain the hull, rear of the turret and the leg castings from
 * Dridge's kit. None of the alternate barrels or launcher faces go into
 * the body. The three roof positions take the main gun on different models.
 * @spec docs/miniature-weapon-mounts.md
 */
import { partList, type AddPart, type IPart, type Mesh } from '../mesh';
import { box, extrude, pairs, slab, turned } from '../shapes';
import { legs } from './legs';
import { assembly } from './print';

export { GOLIATH_PRINT } from './print';

function cab(part: AddPart) {
  part(
    'prow',
    slab(
      [
        [51, -10, 10, 7, 32],
        [56, -15, 15, 7, 43],
        [64, -16, 16, 7, 43],
        [78, -14, 14, 7, 34],
        [82, -12, 12, 7, 25],
      ],
      2.5,
    ),
  );
  part('keel', box(-9, 9, 37, 44, 54, 64, 1.3));
  part(
    'chin',
    slab(
      [
        [63, -9, 9, 32, 44],
        [65, -11, 11, 31, 47],
        [72, -11, 11, 30, 47],
        [78, -9, 9, 29, 42],
      ],
      1.6,
    ),
  );
  part('canopy', box(-10, 10, 34, 45, 71.5, 78.5, 1.2));
  part('glass', box(-7.7, 7.7, 44, 45.8, 73.3, 75.5, 0.45));
  part(
    'visor',
    slab(
      [
        [77, -11, 11, 29, 46],
        [79, -11, 11, 29, 46],
        [81, -9, 9, 26, 37],
      ],
      1.4,
    ),
  );
}

function turret(part: AddPart) {
  part(
    'bearing',
    turned(
      [0, 0, 80],
      [
        [0, -5],
        [20, -5],
        [21, -3],
        [21, 0],
        [19, 0],
        [19, 2],
        [21, 2],
        [21, 4],
        [19, 5],
        [0, 5],
      ],
      24,
    ),
  );
  part(
    'breech',
    slab(
      [
        [80, -13, 13, 6, 26],
        [84, -15, 15, 5, 30],
        [95, -14, 14, 5, 28],
        [98, -11, 11, 5, 23],
      ],
      2,
    ),
  );
  part(
    'mantlet',
    extrude(
      [
        [-10, 85],
        [-6, 81],
        [6, 81],
        [10, 85],
        [10, 93],
        [6, 97],
        [-6, 97],
        [-10, 93],
      ],
      24,
      32,
      1.4,
    ),
  );
  const both = pairs(part);
  both(
    'cheek',
    slab(
      [
        [80, 10, 28, -6, 25],
        [88, 11, 31, -9, 27],
        [96, 12, 30, -4, 27],
        [98, 14, 28, 2, 24],
      ],
      1.5,
    ),
  );
  both(
    'roof-seat',
    extrude(
      [
        [13, 88],
        [16, 85],
        [27, 85],
        [30, 88],
        [30, 94],
        [27, 97],
        [16, 97],
        [13, 94],
      ],
      23,
      30,
      0.8,
    ),
  );
}

function batteries(part: AddPart) {
  const both = pairs(part);
  both(
    'sponson',
    slab(
      [
        [64, 12, 35, -19, 21],
        [72, 11, 42, -17, 25],
        [85, 12, 41, -9, 25],
        [89, 14, 37, -4, 22],
      ],
      3,
    ),
  );
  both(
    'battery',
    extrude(
      [
        [14, 70],
        [18, 66],
        [38, 66],
        [44, 72],
        [44, 86],
        [40, 92],
        [30, 92],
        [27, 88],
        [15, 88],
      ],
      18,
      29,
      1.1,
    ),
  );
  both('lower-lip', box(18, 39, 25, 30, 65, 68, 0.7));
  both(
    'rail',
    slab(
      [
        [70, 42, 46, 4, 26],
        [73, 41, 47, 1, 27],
        [85, 40, 47, 3, 27],
        [89, 38, 44, 9, 26],
      ],
      1.2,
    ),
  );
  for (const z of [74, 80]) {
    both('side-rib-' + z, box(45, 48, 6, 22, z, z + 3, 0.7));
  }
  both(
    'skirt',
    slab(
      [
        [63, 14, 37, -30, 12],
        [66, 14, 40, -31, 18],
        [70, 14, 40, -26, 18],
        [73, 15, 34, -20, 14],
      ],
      2,
    ),
  );
  both('radiator', box(24, 40, -20, -5, 69, 83, 1.5));
  for (const z of [72, 77]) {
    both('louvre-' + z, box(23, 27, -22, -17, z, z + 2.5, 0.6));
  }
}

export function goliath(print: Mesh): IPart[] {
  const casting = assembly(print);
  const { part, parts } = partList();
  part('hull', casting.hull);
  part('turret', casting.turret);
  cab(part);
  turret(part);
  batteries(part);
  legs(part, casting.front, true);
  legs(part, casting.rear, false);
  return parts;
}
