import type { AddPart, Vec3 } from '../mesh';

import { at, neg, plates, sym, tile, X, Z } from '../sculpt';
import { both, framed, oct, panel } from './trim';

const crisp = { gap: 0.3, bevel: 0.35 };

/** The front hip plate is one plane: how far forward it lies at (x, z). */
const face = (x: number, z: number): number =>
  8.6 - 0.11 * (x - 6.2) + 0.3 * (52 - z);
const onFace = (x: number, z: number): Vec3 => [x, face(x, z), z];

export function pelvis(part: AddPart): void {
  part(
    'ct-belt',
    plates(
      sym([
        [14.8, 5, 54.6],
        [12.4, 5.4, 50],
        [14.8, -6.6, 54.6],
        [12.4, -7, 50],
        [6, 3, 45],
        [6, -5, 45],
      ]),
      { cuts: [X(6), X(-6)], ...crisp },
    ),
  );
  part(
    'ct-apron',
    plates(
      sym([
        [4.4, 9.8, 55.2],
        [5.6, 11.8, 53],
        [5.6, 12.6, 47.8],
        [4.6, 12.1, 45.8],
        [5.6, 3, 54.6],
        [5.6, 1, 45],
      ]),
      { bevel: 0.35 },
    ),
  );
  part(
    'ct-apron-field',
    panel([0, 12.2, 50.4], [0, 1, 0.153], oct(7.6, 5.2, 1.3), { t: 0.45 }),
  );
  part(
    'ct-frame-apron-catch',
    tile([0, 12.8, 48.2], [0, 1, 0.153], 0.9, 1, 0.2, 0.15),
  );
  part(
    'ct-apron-tail',
    plates(
      sym([
        [4, 11.2, 47],
        [3.9, 11.2, 44.8],
        [2.9, 7.8, 38.6],
        [2.9, 2, 37.4],
        [4, 1, 47],
      ]),
      { cuts: [at([0, 9.4, 41.6], [0, 0.3, 1])], ...crisp },
    ),
  );
  part(
    'ct-seat',
    plates(
      sym([
        [4.4, -9.6, 55],
        [5.2, -11.4, 52.6],
        [4.8, -10.8, 46],
        [2.8, -5.6, 39.6],
        [2.8, 0, 38.6],
        [5.2, -3, 54],
      ]),
      { cuts: [at([0, -10.8, 46], [0, 0.4, 1])], ...crisp },
    ),
  );
  part(
    'ct-seat-field',
    framed([0, -11.1, 49.4], [0, -1, -0.09], oct(6.6, 4.6, 1.1)),
  );

  // Hip armour: front and rear plates and a longer one outside, all flaring.
  const add = both(part, 'rl-', 'll-');
  add(
    'skirt-front',
    plates(
      [
        [6.4, 6.2, 55],
        [15.6, 5.2, 55],
        onFace(6.2, 52),
        onFace(17, 52),
        onFace(6.2, 48.4),
        onFace(17.3, 48),
        onFace(8, 45.6),
        onFace(15.4, 45.6),
        [7, 3, 54],
        [16, 3, 54],
        [7, 6, 46],
        [16, 5, 46],
      ],
      { bevel: 0.35 },
    ),
  );
  const out: Vec3 = [0.105, 0.95, 0.286];
  add(
    'skirt-field',
    framed(
      onFace(11.4, 49.2),
      out,
      [
        [-3.9, 1.9],
        [2.6, 1.9],
        [4, 0.4],
        [4, -2],
        [-0.6, -2],
        [-3.9, 0],
      ],
      { t: 0.35, width: 0.4 },
    ),
  );
  add(
    'skirt-latch',
    tile([13.8, 7, 53.2], [0.1, 0.8, 0.6], 2.4, 1.8, 0.9, 0.3),
  );
  add(
    'frame-latch',
    tile([13.88, 7.65, 53.7], [0.1, 0.8, 0.6], 1, 0.8, 0.2, 0.12),
  );
  add(
    'skirt-side',
    plates(
      [
        [14.6, 3.4, 55.4],
        [14.6, -6.2, 55.4],
        [18.4, 4.4, 52],
        [18.4, -7.4, 52],
        [19.9, 5.6, 42.6],
        [19.9, -8.2, 42.6],
        [19, 2.8, 37.6],
        [19, -5.8, 37.6],
        [16.8, 2.8, 37.8],
        [16.8, -5.8, 37.8],
        [15.4, 5, 50],
        [15.4, -7, 50],
      ],
      { cuts: [neg(at([18.4, 0, 51.6], [0.25, 0, -1])), Z(40.6)], ...crisp },
    ),
  );
  for (const y of [-5.6, 2.8])
    add(
      y < 0 ? 'skirt-clip-rear' : 'skirt-clip-front',
      tile([18.4, y, 51.4], [1, 0, 0.3], 0.9, 2.4, 0.5, 0.2),
    );
  add(
    'skirt-side-field',
    framed([19.2, -1.4, 45.6], [1, 0, 0.16], oct(9.6, 7.4, 2), {
      t: 0.35,
      width: 0.45,
    }),
  );
  add(
    'skirt-rear',
    plates(
      [
        [6, -7.4, 55],
        [15.4, -6.6, 55],
        [6.2, -10, 51.6],
        [16.6, -9, 51.6],
        [6.6, -10.4, 46.2],
        [16.4, -9.4, 46.2],
        [6.6, -4, 54],
        [16, -4, 54],
        [7, -6, 46.4],
        [16, -6, 46.4],
      ],
      { bevel: 0.35 },
    ),
  );
  add(
    'skirt-rear-field',
    framed([11.4, -9.7, 48.9], [0.095, -0.99, -0.07], oct(7, 3.6, 0.9)),
  );
}
