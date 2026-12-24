import type { AddPart, Vec3 } from '../mesh';

import { at, neg, plates, round, sym, X, Y, Z } from '../sculpt';
import { beam, box, eachSide, facePart, ring } from '../shapes';
import { lathe, place } from '../solids';
import { grille, profile, solid } from './forms';

/** Domed helmet with a slanted rim, three-pane visor and jaw guard. */
export function head(add: AddPart): void {
  const part: AddPart = (name, m) => add('hd-' + name, m);
  /** Slanted lower edge of the helmet, raised by `up`. */
  const rim = (up: number) => at([0, 12.4, 87.4 + up], [0, 0.42, -1]);
  part(
    'dome',
    plates(round([0, 2.6, 86], [8.5, 9.4, 8]).dome(-36, 20, 14), {
      keep: [rim(0.3)],
      cuts: [X(5.6), neg(X(-5.6)), at([0, 3.4, 0], [0, 1, -0.12])],
      gap: 0.3,
      depth: 0.5,
      bevel: 0.25,
    }),
  );
  // Raised center band from the rim over the crown to the neck.
  part(
    'band',
    plates(round([0, 2.6, 86], [9.1, 10, 8.5]).dome(4, 36, 11), {
      keep: [X(2.3), neg(X(-2.3)), neg(Z(86.6)), rim(1)],
      cuts: [at([0, 7.6, 0], [0, 1, 0.1]), at([0, -1, 0], [0, 1, 0])],
      gap: 0.3,
      depth: 0.4,
      bevel: 0.3,
    }),
  );
  part(
    'rim',
    plates(round([0, 2.6, 86], [9.2, 10.4, 8.5]).dome(-36, 32, 9), {
      keep: [rim(0), neg(rim(1.7))],
      bevel: 0.35,
    }),
  );
  grille(part, 'band-port', [0, 10.9, 90.7], [0, 0.8, 0.62], [1.9, 1.9]);
  grille(part, 'dome-port', [5.1, 7.8, 90.4], [0.62, 0.66, 0.6], [1.9, 1.9]);

  // The glass stops under the rim and behind the bars.
  const pane = (k: number, z: number): Vec3[] =>
    sym([
      [7.7 * k, 3, z],
      [6.5 * k, 8.6, z],
      [2.2 * k, 11.2, z],
    ]);
  part(
    'glass-visor',
    plates([...pane(1, 88.4), ...pane(0.66, 80.6)], {
      keep: [neg(rim(-0.06))],
      bevel: 0.15,
    }),
  );
  eachSide((s, tag) => {
    part(
      'bar' + tag,
      beam(
        [2.2 * s, 11.9, 88],
        [1.4 * s, 11.9, 81.2],
        [1, 0.9],
        [1, 0.9],
        0.15,
      ),
    );
    const jaw: Vec3[] = [
      [1.2, 12.9, 81.6],
      [6.5, 9.9, 83.4],
      [8.5, 3.6, 85.2],
      [0.8, 8, 81.4],
      [5.6, 5, 82.6],
      [1.2, 12.3, 78.8],
      [5.9, 9.3, 79.6],
      [7.8, 3.4, 80.8],
      [0.8, 4, 78.8],
    ];
    part(
      'jaw' + tag,
      plates(
        jaw.map(([x, y, z]): Vec3 => [x * s, y, z]),
        { bevel: 0.35 },
      ),
    );
  });
  part(
    'chin',
    profile(-1.9, 1.9, [
      [10, 82.4],
      [12.9, 82.5],
      [13.9, 81.2],
      [13.4, 79],
      [10, 78.6],
    ]),
  );
  part('frame-neck', box(-6, 6, -4, 7, 78, 84, 1.5));
  part(
    'nape',
    plates(
      sym([
        [7, -9.6, 81],
        [7.6, -3, 81],
        [6.4, -9.2, 85],
        [7, -3, 85.8],
      ]),
      { keep: [Y(-3)] },
    ),
  );
  lamp(part);
}

/** Lamp and aerial on the unit's left, in one housing that grows out of the
 * dome: lamp in the front wall, aerial socket on the rear shoulder. */
function lamp(part: AddPart): void {
  part(
    'lamp-housing',
    solid(
      [-8.3, -3.4, -3, 9.8, 85, 94],
      [
        at([-8.2, 0, 89], [-1, 0, 0.1]),
        at([-5, 9.8, 92.6], [0, 0.7, 0.72]),
        at([-7.4, 9.8, 0], [-0.7, 0.7, 0]),
        at([-7.7, 0, 93.4], [-0.72, 0, 0.7]),
        at([-6, 9.8, 87.9], [0, 0.5, -0.86]),
        at([-8.2, 4, 86.6], [-0.3, 0.12, -0.94]),
        at([-6, -1.4, 93.8], [0, -0.7, 0.7]),
      ],
      { cuts: [Y(3.4)], bevel: 0.35 },
    ),
  );
  part(
    'lamp-bezel',
    place(ring(1.05, 1.6, 0.9, 0.2, 18), { at: [-6, 9.5, 90.8] }),
  );
  part(
    'glass-lamp',
    place(
      lathe(
        [
          [0, -0.4],
          [1.15, -0.4],
          [1.15, 0.35],
          [0.7, 0.6],
          [0, 0.7],
        ],
        16,
      ),
      { at: [-6, 9.6, 90.8] },
    ),
  );
  const root: Vec3 = [-7.4, 0, 91.6];
  const tip: Vec3 = [-9.1, -1.4, 98.7];
  const lean: Vec3 = [tip[0] - root[0], tip[1] - root[1], tip[2] - root[2]];
  part(
    'aerial-socket',
    facePart(
      root,
      lean,
      lathe(
        [
          [0, -2.4],
          [1.5, -2.4],
          [1.5, 1.4],
          [1.2, 1.9],
          [0, 1.9],
        ],
        12,
      ),
    ),
  );
  part('aerial', beam(root, tip, [1.5, 1.5], [1.2, 1.2], 0.4));
  part(
    'aerial-tip',
    facePart(
      tip,
      lean,
      lathe(
        [
          [0, -1.6],
          [0.8, -1.6],
          [0.8, 0.9],
          [0.5, 1.2],
          [0, 1.2],
        ],
        12,
      ),
    ),
  );
}
