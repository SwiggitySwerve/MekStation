import { mul, type AddPart, type Vec3 } from '../mesh';
import { neg, plates, sym, tile, vent, X, Y, Z } from '../sculpt';
import { box, xdrum, zdrum } from '../shapes';
import { rear } from './back';
import { both, facet, flat, framed, oct } from './trim';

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
  // Two flat walls for the chest guns side by side, clear of the canopy.
  add('bay', box(6, 12.5, -3, 5.2, 70, 80.8, 0.3));
  add('wall', box(12.8, 18.7, 0.4, 5.2, 74.9, 81.2, 0.3));
  // The collar at the shoulder runs on above and below the outer wall.
  add(
    'rib-top',
    plates(
      [
        [12.8, 1, 85.4],
        [18.6, 0.4, 84.8],
        [12.8, 5.4, 81.5],
        [18.7, 5, 81.5],
        [12.8, -4, 85.4],
        [18.6, -4, 84.8],
        [12.8, -4, 80],
        [18.7, -4, 80],
      ],
      { bevel: 0.35 },
    ),
  );
  add(
    'rib-foot',
    plates(
      [
        [12.8, 6.4, 74.6],
        [18.4, 5.6, 74.6],
        [12.8, 7.6, 71.2],
        [17.6, 6.4, 70.4],
        [19, 5.4, 72.6],
        [19, -3, 72.6],
        [12.8, -4, 74.6],
        [18.4, -4, 74.6],
        [12.8, 2, 69.4],
        [17.6, 2, 69.4],
      ],
      { bevel: 0.35 },
    ),
  );
  // Roof over the bay, set back from the guns.
  add(
    'deck',
    plates(
      [
        [6.8, 3.4, 82.2],
        [12.5, 3.4, 82.2],
        [6.8, 1.4, 84.8],
        [12.5, 1.4, 84.8],
        [6.8, -9, 84.8],
        [12.5, -9, 84.8],
        [6.8, 3.6, 80],
        [12.5, 3.6, 80],
        [6.8, -9, 80],
        [12.5, -9, 80],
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
      [7.4, 0.6, 84],
      [12, 0.6, 84],
      [7.8, 0, 86.4],
      [11.6, 0, 86.4],
      [7.4, -4.4, 84],
      [12, -4.4, 84],
      [7.8, -3.8, 86.4],
      [11.6, -3.8, 86.4],
    ]),
  );
  part(
    'rt-frame-sensor',
    tile([9.7, 0.4, 85.2], [0, 1, 0.24], 2.8, 1, 0.12, 0.15),
  );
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
