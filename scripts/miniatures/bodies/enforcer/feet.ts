import type { AddPart, Vec3 } from '../mesh';

import { at, X, Z } from '../sculpt';
import { eachSide, facePart, type Side } from '../shapes';
import { drum, place } from '../solids';
import { grille, pair, profile, shell, slotted, solid } from './forms';

const SIZE = 1.02;

/** Foot with a boxed ankle cuff, a lower strap, two segmented toes and two
 * broad spurs to the side and rear. */
export function foot(part: AddPart, ankle: Vec3, s: Side): void {
  const put: AddPart = (name, m) =>
    part(
      name,
      place(m, {
        at: [ankle[0], ankle[1], 0],
        rot: [0, 0, -s * 9],
        scale: SIZE,
      }),
    );
  put(
    'heel',
    shell([
      [0, -4.2, 4.2, -4.6, 4, 1.2],
      [5.6, -4, 4, -4.2, 4, 1.2],
      [8.4, -3.4, 3.4, -3.4, 4, 1],
    ]),
  );
  // Cuff in two halves; the one on the unit's left has the cut-out.
  const cuff = slotted(
    solid(
      [-5.8, 5.8, 0.2, 9.4, 9, 16.4],
      [
        at([0, 9.4, 13.4], [0, 0.5, 0.86]),
        at([0, 9.4, 11], [0, 0.42, -0.9]),
        ...pair([3.4, 9.4, 0], [0.66, 0.75, 0]),
        ...pair([5.8, 0, 14.6], [0.7, 0, 0.7]),
      ],
      { bevel: 0 },
    ).flat(),
    { x: [-3, -0.9], z: [11.6, 13], from: 5 },
    { cuts: [X(0)], depth: 0.7 },
  );
  put('cuff', cuff.armor);
  put('frame-cuff-bed', cuff.bed);
  // Strap over the instep, below the cuff.
  put(
    'strap',
    solid(
      [-6.2, 6.2, -0.4, 10.8, 4, 9.4],
      [
        at([0, 10.6, 5.4], [0, 0.72, 0.7]),
        ...pair([3.4, 10.6, 5.4], [0.62, 0.55, 0.56]),
      ],
      { bevel: 0.35 },
    ),
  );
  grille(put, 'strap-port', [0, 8.7, 7.4], [0, 0.72, 0.7], [2, 1.7]);
  put(
    'instep',
    solid(
      [-7, 7, -0.6, 13, 0, 7],
      [
        at([0, 12.6, 3.2], [0, 0.66, 0.75]),
        ...pair([4.4, 12.6, 3.2], [0.56, 0.5, 0.66]),
        ...pair([5, 12.6, 0], [0.7, 0.7, 0]),
        ...pair([7, 0, 3], [0.8, 0, 0.6]),
      ],
      { bevel: 0.35 },
    ),
  );
  eachSide((e, tag) => {
    put(
      'hub' + tag,
      facePart([5.5 * e, 0.4, 7], [e, 0, 0], drum(2.5, 1.7, 20)),
    );
    // Toe block on top of a low lip, with a gap between the two toes.
    const x = (a: number, b: number): [number, number] =>
      e > 0 ? [a, b] : [-b, -a];
    put(
      'toe' + tag,
      solid(
        [...x(1.1, 5.2), 7, 14, 0.6, 5.6],
        [
          at([0, 14, 3.4], [0, 0.6, 0.8]),
          at([4 * e, 14, 0], [0.7 * e, 0.7, 0]),
          at([5.2 * e, 0, 3.6], [0.7 * e, 0, 0.7]),
        ],
      ),
    );
    put(
      'lip' + tag,
      solid(
        [...x(0.55, 7.4), 5, 15.6, 0, 2],
        [
          at([5.4 * e, 15.6, 0], [0.62 * e, 0.78, 0]),
          at([0, 15.6, 1.3], [0, 0.6, 0.8]),
        ],
      ),
    );
    const spur = place(
      shell(
        [
          [0, -3.6, 3.6, -11, 1, 0.7],
          [2, -3.6, 3.6, -11, 1, 0.7],
          [4.6, -3, 3, -8.8, 1, 0.7],
          [7.2, -2.6, 2.6, -4.4, 1, 0.7],
        ],
        { cuts: [Z(2.1), at([0, -6.4, 0], [0, 1, 0])], gap: 0.3, bevel: 0.35 },
      ),
      { rot: [0, 0, e * 40], at: [1.6 * e, -1, 0] },
    );
    put('spur' + tag, spur);
  });
  put(
    'toe-bridge',
    profile(-0.75, 0.75, [
      [6, 1.4],
      [12.6, 1.4],
      [12.6, 3.4],
      [10.6, 5],
      [6, 5],
    ]),
  );
}
