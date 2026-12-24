import { mul, type AddPart, type Vec3 } from '../mesh';
import { neg, plates, sym, tile, vent, X, Y, Z } from '../sculpt';
import { box, xdrum, zdrum } from '../shapes';
import { both, facet, flat, framed, oct, panel } from './trim';

/** Jutting breast: the crease runs down from the armpit to the keel, and all
 * the armour below it slopes back under in two flat facets a side. */
const KEEL: Vec3 = [3.6, 17.9, 65.6];
const CORNER: Vec3 = [12.6, 13.2, 68];
const ARMPIT: Vec3 = [16.9, 4.4, 70.2];
const UNDER: Vec3 = [10.8, 8.8, 58.2];
const COLLAR: Vec3 = [6, 11.8, 72.8];
const breast: Vec3[] = sym([
  KEEL,
  CORNER,
  ARMPIT,
  UNDER,
  COLLAR,
  flat(KEEL, CORNER, COLLAR, 12.8, 73.4),
  flat(KEEL, CORNER, UNDER, 3.6, 56.6),
  flat(CORNER, ARMPIT, UNDER, 14.2, 60),
  [16.6, 1, 74],
  [16.9, -5, 70],
  [16, -13, 71],
  [13.8, -4, 59.4],
  [11, -10.5, 58.6],
]);

function keel(part: AddPart): void {
  part(
    'ct-keel',
    plates(
      sym([
        [4.7, 17.6, 67.2],
        [3.9, 19.7, 66.4],
        [3.9, 20.1, 63.6],
        [4.8, 18, 63],
        [4, 12.6, 56],
        [5, 10.4, 56],
        [4.7, 8, 67.8],
        [4.2, 5, 56.4],
      ]),
      { bevel: 0.35 },
    ),
  );
  // Lamp slots over the grille, and the grille on the slope below them.
  const lip: Vec3 = [0, 1, 0.14];
  for (const i of [-1, 0, 1]) {
    part(
      `ct-slot-${i + 2}`,
      framed([i * 2.3, 19.9, 65], lip, oct(1.75, 1.5, 0.3), {
        t: 0.35,
        width: 0.3,
      }),
    );
    part(
      `ct-frame-slot-${i + 2}`,
      tile([i * 2.3, 19.9, 65], lip, 1.2, 0.95, 0.12, 0.1),
    );
  }
  const slope = facet([-3.6, 20.1, 63.6], [3.6, 20.1, 63.6], [0, 12.6, 56]);
  const mid = slope.on(3.6, 5.2);
  part(
    'ct-grille-rim',
    framed(mid, slope.n, oct(6, 7.4, 0.8), { up: slope.up, width: 0.55 }),
  );
  part('ct-frame-grille', tile(mid, slope.n, 5, 6.4, 0.08, 0.2, slope.up));
  for (const t of [1, -1])
    part(
      t > 0 ? 'ct-grille-right' : 'ct-grille-left',
      vent(slope.on(3.6 + t * 1.2, 5.2), slope.n, 1.9, 6, 6, slope.up),
    );
}

function chest(part: AddPart): void {
  const add = both(part, 'rt-', 'lt-');
  add('breast', plates(breast, { keep: [neg(X(4.5))], bevel: 0.35 }));
  // A house-shaped plate on the upper facet, a slanted intake on the lower.
  const top = facet(KEEL, CORNER, COLLAR);
  const low = facet(KEEL, CORNER, UNDER);
  add(
    'breast-crest',
    framed(
      top.on(5.6, 2.7),
      top.n,
      [
        [-2.8, -1.7],
        [2.8, -1.7],
        [2.8, 0.7],
        [1.4, 1.9],
        [-1.4, 1.9],
        [-2.8, 0.7],
      ],
      { up: mul(top.up, -1), t: 0.35, width: 0.4 },
    ),
  );
  add(
    'intake-rim',
    framed(low.on(5.5, 4.2), low.n, oct(7.8, 2.9, 1.1), {
      up: low.up,
      t: 0.5,
      width: 0.5,
    }),
  );
  add(
    'frame-intake',
    tile(low.on(5.5, 4.2), low.n, 6.8, 1.9, 0.08, 0.2, low.up),
  );
  add('intake-bar', tile(low.on(5.5, 4.4), low.n, 5.6, 0.6, 0.4, 0.15, low.up));
  const side = facet(CORNER, ARMPIT, UNDER);
  add('latch', tile(side.on(4, 3.4), side.n, 4, 2.6, 0.6, 0.35, side.up));
  add('latch-pin', tile(side.on(4, 3.4), side.n, 2, 1, 1, 0.25, side.up));
  // Flat wall for the chest guns, between the canopy and the shoulder rib.
  add('bay', box(6, 14.2, -3, 5.2, 70, 80.6, 0.3));
  add(
    'rib',
    plates(
      [
        [13.9, 1, 85.6],
        [18.4, 0.4, 85],
        [14, 4.6, 83],
        [18.4, 3.8, 82.4],
        [14, 9.6, 71],
        [17.6, 8, 70.4],
        [13.9, -4, 85.6],
        [18.4, -4, 85],
        [14, 2, 69.4],
        [17.6, 2, 69.4],
      ],
      { cuts: [Z(80.4)], gap: 0.3, bevel: 0.35 },
    ),
  );
  // Roof over the bay, set back from the guns.
  add(
    'deck',
    plates(
      [
        [6.8, 3.4, 82.2],
        [14, 3.4, 82.2],
        [6.8, 1.4, 84.8],
        [14, 1.4, 84.8],
        [6.8, -9, 84.8],
        [14, -9, 84.8],
        [6.8, 3.6, 80],
        [14, 3.6, 80],
        [6.8, -9, 80],
        [14, -9, 80],
      ],
      { cuts: [Y(-1.4), Y(-5.2)], gap: 0.3, bevel: 0.35 },
    ),
  );
  add('frame-socket', xdrum([18.6, -5, 77.2], 4.3, 5, 1, 24));
  // Flank ribs under the arm.
  for (const i of [0, 1, 2])
    add(
      `flank-${i + 1}`,
      tile([16.1, -6 + i * 3.1, 65.6], [1, 0, -0.28], 2.3, 5.4, 0.7, 0.4),
    );
  add('hem', tile([12.2, 3.6, 59.9], [0.86, 0.4, -0.42], 7.6, 2, 0.6, 0.4));
  // Sensor block on the roof of the right side only: the box fills the left.
  part(
    'rt-sensor',
    plates([
      [8.4, 0.6, 84],
      [11.6, 0.6, 84],
      [8.8, 0, 86.4],
      [11.2, 0, 86.4],
      [8.4, -6.4, 84],
      [11.6, -6.4, 84],
      [8.8, -5.6, 86.4],
      [11.2, -5.6, 86.4],
    ]),
  );
  part(
    'rt-frame-sensor',
    tile([10, 0.4, 85.2], [0, 1, 0.24], 1.6, 1, 0.12, 0.15),
  );
}

/** Back armour. Its middle band stands upright for the rear guns. */
const back: Vec3[] = sym([
  [17, 4.6, 70],
  [17, 1, 83],
  [15.8, -1, 84.4],
  [15.8, -13, 83.6],
  [16.6, -15, 81],
  [16.2, -15, 66.4],
  [13, -12.4, 60.4],
  [17.2, -4, 68],
  [11.4, -9, 58.4],
]);

function rear(part: AddPart): void {
  const add = both(part, 'rt-', 'lt-');
  const cuts = [Z(79.6), Z(66)];
  part(
    'ct-back',
    plates(back, { keep: [X(5.3), neg(X(-5.3))], cuts, gap: 0.3, bevel: 0.35 }),
  );
  add(
    'back',
    plates(back, { keep: [neg(X(5.6))], cuts, gap: 0.3, bevel: 0.35 }),
  );
  add(
    'back-crest',
    framed(
      [11.4, -15, 75.6],
      [0, -1, 0],
      // Seen from behind, +u runs toward the unit's left.
      [
        [-3.6, 2.4],
        [3.6, 2.4],
        [3.6, 0],
        [0.6, -2.2],
        [-3.6, -2.2],
      ],
      { t: 0.3, width: 0.35 },
    ),
  );
  // Plate on the slope below, clear of the exhaust.
  add(
    'back-hem',
    panel([10.4, -13.8, 63.4], [0, -0.92, -0.4], oct(6.4, 3.4, 0.9), {
      t: 0.5,
    }),
  );
  part(
    'ct-hump',
    plates(
      sym([
        [6.8, -1, 82],
        [5.2, -1, 86.6],
        [4.8, -10.4, 86.6],
        [7.2, -13.6, 82],
      ]),
      { cuts: [Y(-7.4)], gap: 0.3, bevel: 0.35 },
    ),
  );
  part(
    'ct-pack',
    plates(
      sym([
        [4.6, -13, 82],
        [4.6, -16.6, 80.8],
        [4.6, -16.6, 69.4],
        [4, -14, 67.8],
      ]),
      { cuts: [Z(77.6)], gap: 0.3, bevel: 0.35 },
    ),
  );
  part(
    'ct-pack-spine',
    panel([0, -16.6, 73.2], [0, -1, 0], oct(3, 7.4, 0.8), { t: 0.6 }),
  );
  part(
    'ct-pack-hatch',
    framed([0, -16.6, 79.2], [0, -1, 0], oct(5.4, 2, 0.5), { width: 0.35 }),
  );
  for (const t of [1, -1]) {
    const n = t > 0 ? '-right' : '-left';
    part(
      'ct-frame-louvre' + n,
      tile([t * 3.1, -16.6, 73.2], [0, -1, 0], 1.7, 7, 0.06, 0.15),
    );
    part(
      'ct-louvre' + n,
      vent([t * 3.1, -16.6, 73.2], [0, -1, 0], 1.6, 6.8, 7),
    );
  }
  // Exhaust grille low on the back.
  const low: Vec3 = [0, -13.8, 63.4];
  const out: Vec3 = [0, -0.92, -0.4];
  part('ct-exhaust-rim', framed(low, out, oct(8.4, 4.4, 0.8), { width: 0.6 }));
  part('ct-frame-exhaust', tile(low, out, 7.2, 3.2, 0.08, 0.2));
  part('ct-exhaust', vent(low, out, 7, 3.1, 4));
}

export function trunk(part: AddPart): void {
  part(
    'ct-breast',
    plates(breast, { keep: [X(4.2), neg(X(-4.2))], bevel: 0.35 }),
  );
  keel(part);
  chest(part);
  rear(part);
  part('ct-frame-waist', zdrum([0, 0, 56], 8.4, 6, 24));
}
