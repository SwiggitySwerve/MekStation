import type { AddPart, Vec3 } from '../mesh';

import { at, neg, plates, Y } from '../sculpt';
import { box, type Side } from '../shapes';
import { place } from '../solids';
import { sole } from './forms';

/** Seam planes that fan out from an upright axis, degrees from the front. */
const fan = (y: number, angles: readonly number[]) =>
  angles.map((deg) => {
    const a = (deg * Math.PI) / 180;
    return at([0, y, 0], [Math.cos(a), -Math.sin(a), 0]);
  });

/** Clog: a ring of tread blocks, a closed deck and one long toe strip. */
export function foot(part: AddPart, s: Side, ankle: Vec3): void {
  const put: AddPart = (name, m) =>
    part(
      name,
      place(m, {
        at: [ankle[0], ankle[1], 0],
        rot: [0, 0, -s * (s > 0 ? 2 : 16)],
      }),
    );
  put(
    'sole',
    plates(
      sole([
        [0, 8.9, -9.9, 14.9],
        [1.7, 9.1, -10.1, 15.1],
      ]),
      { bevel: 0.2 },
    ),
  );
  const ringOf = sole([
    [0.9, 9.5, -10.5, 15.5],
    [2, 9.8, -10.8, 15.8],
    [5.4, 9.3, -10.3, 14.8],
    [7.5, 7.7, -8.7, 12],
  ]);
  const block = { gap: 0.5, depth: 0.8, bevel: 0.34 };
  put(
    'toe-blocks',
    plates(ringOf, {
      ...block,
      keep: [neg(Y(5.2))],
      cuts: fan(3.6, [-64, -36, 36, 64]),
    }),
  );
  put(
    'side-blocks',
    plates(ringOf, {
      ...block,
      keep: [Y(4.8), neg(Y(-3.6))],
      cuts: [Y(0.6), at([0, 0, 0], [1, 0, 0])],
    }),
  );
  put(
    'heel-blocks',
    plates(ringOf, {
      ...block,
      keep: [Y(-4)],
      cuts: fan(-2.6, [-58, -24, 24, 58]),
    }),
  );
  put(
    'deck',
    plates(
      sole([
        [5, 7.9, -8.9, 12],
        [8.3, 7.4, -8.3, 10.8],
        [9.5, 6.4, -7.3, 8.8],
      ]),
      { bevel: 0.34 },
    ),
  );
  put(
    'collar',
    plates(
      sole([
        [8.6, 6.5, -7.1, 6.8],
        [10.4, 6.4, -7, 6.6],
        [11.4, 5.8, -6.4, 5.6],
      ]),
      { bevel: 0.32 },
    ),
  );
  put(
    'toe-strip',
    plates(
      [
        [16.7, 0.3],
        [16.7, 2.2],
        [16.1, 5.5],
        [12.6, 9.1],
        [10.4, 7],
        [9, 0.3],
      ].flatMap(([y, z]): Vec3[] => [
        [-2.1, y, z],
        [2.1, y, z],
      ]),
      { bevel: 0.34 },
    ),
  );
  put(
    'instep',
    plates(
      [
        [12.7, 8.4],
        [12, 9.9],
        [6.2, 11.3],
        [5, 8],
      ].flatMap(([y, z]): Vec3[] => [
        [-2.6, y, z],
        [2.6, y, z],
      ]),
      { bevel: 0.34 },
    ),
  );
  // Upright guards close the deck beside the ankle.
  for (const e of [1, -1])
    put(
      'guard-' + (e > 0 ? 0 : 1),
      plates(
        [
          [5, -5.6, 3.4, 8.7],
          [8.2, -5.4, 3, 8.2],
          [11.6, -3.8, 1, 7],
        ].flatMap(([z, y0, y1, x]): Vec3[] => [
          [e * 5, y0, z],
          [e * 5, y1, z],
          [e * (x - 1), y1, z],
          [e * x, y1 - 1.4, z],
          [e * x, y0 + 1.4, z],
          [e * (x - 1), y0, z],
        ]),
        { bevel: 0.34 },
      ),
    );
  for (const e of [1, -1])
    put(
      'instep-catch-' + (e > 0 ? 0 : 1),
      box(e * 3.1 - 0.65, e * 3.1 + 0.65, 7.2, 9.6, 8.4, 10.1, 0.2),
    );
}
