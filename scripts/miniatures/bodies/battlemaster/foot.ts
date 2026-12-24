import type { AddPart, Vec3 } from '../mesh';
import type { Side } from '../shapes';

import { at, loft, plates, sym, tile, X } from '../sculpt';
import { place } from '../solids';
import { framed } from './trim';

const crisp = { gap: 0.3, bevel: 0.35 };

/** A broad blunt foot: a row of four toes, a sloping top plate, a split cuff
 * over the instep and a spur behind. */
export function foot(part: AddPart, ankle: Vec3, s: Side): void {
  const put: AddPart = (name, m) =>
    part(
      'foot-' + name,
      place(m, { at: [ankle[0], ankle[1], 0], rot: [0, 0, -s * 5] }),
    );
  put(
    'toes',
    plates(
      sym([
        [6.9, 15, 0],
        [6.7, 15.4, 3],
        [6.2, 14.6, 4],
        [7, 9, 0],
        [6.9, 9, 4.4],
      ]),
      { cuts: [X(-3.4), X(0), X(3.4)], gap: 0.5, depth: 0.7, bevel: 0.3 },
    ),
  );
  put(
    'top',
    plates(
      sym([
        [5.7, 14, 4.2],
        [6.5, 13.2, 3.2],
        [5.5, 7.4, 8],
        [6.9, 7.4, 6.2],
        [6.9, 7.4, 2],
        [6.5, 12, 2],
      ]),
      { cuts: [X(-4.4), X(4.4)], ...crisp },
    ),
  );
  // Tongue plate on the slope, square at the back and cut at the toes.
  put(
    'tongue',
    framed(
      [0, 10.2, 6.42],
      [0, 0.5, 0.866],
      [
        [-1.9, 2.5],
        [-1.9, -1.4],
        [-1, -2.3],
        [1, -2.3],
        [1.9, -1.4],
        [1.9, 2.5],
      ],
      { t: 0.35, width: 0.4 },
    ),
  );
  put(
    'cuff',
    plates(
      sym([
        [6.9, 9.2, 6],
        [6.6, 9.4, 9],
        [5.8, 7.4, 10.8],
        [7, 4, 6],
        [6.8, 3.4, 9.4],
        [6, 3.4, 10.8],
      ]),
      { cuts: [X(0)], gap: 0.45, bevel: 0.35 },
    ),
  );
  put(
    'sole',
    plates(
      loft([
        [0, -6.3, 6.3, -4.6, 9.4, 1.6],
        [4.8, -6.2, 6.2, -4.4, 9, 1.7],
        [7.4, -4.8, 4.8, -3.4, 6, 1.5],
      ]),
      { cuts: [at([0, 1.2, 0], [0, 1, 0.35])], ...crisp },
    ),
  );
  put(
    'heel',
    plates(
      sym([
        [4.8, -3, 0],
        [3.6, -9.6, 0],
        [3.4, -9.7, 2.8],
        [3.8, -6.4, 7.4],
        [4.8, -3, 8],
      ]),
      { cuts: [at([0, -7.6, 4], [0, 0.55, 1])], ...crisp },
    ),
  );
  for (const t of [1, -1])
    put(
      t > 0 ? 'heel-plate-right' : 'heel-plate-left',
      tile([t * 4.5, -5.4, 3.6], [t, -0.16, 0.1], 3.4, 3.8, 0.6, 0.5),
    );
}
