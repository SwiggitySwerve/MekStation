import type { AddPart, Vec3 } from '../mesh';

import { round, sym, Y } from '../sculpt';
import { eachSide, facePart, mirrorX, ring, zdrum } from '../shapes';
import { lathe } from '../solids';
import { armour, facing, shell } from './form';

/** A low round helmet, its window deep between the cheeks and under the crest plate. */
export function helmet(part: AddPart): void {
  part('hd-frame-neck', zdrum([0, 4, 83.4], 4.75, 5, 16));
  const skull = round([0, 4.35, 87.75], [6.3, 7.35, 5.75]).dome(-37, 20, 13);
  part(
    'hd-casque',
    armour(
      [
        ...skull,
        ...sym([
          [3.7, 11.95, 84.3],
          [3.7, 11.95, 90.6],
          [2.9, 11.1, 83.6],
        ]),
      ],
      [Y(1.1)],
      0.24,
    ),
  );
  part(
    'hd-glass',
    facing(
      [
        [10.6, -2.55, 2.55, 85.1, 90.2, 0.35],
        [12.35, -2.45, 2.45, 85.15, 90.1, 0.3],
        [12.72, -1.7, 1.7, 85.6, 89.6, 0.3],
      ],
      [],
      0.12,
    ),
  );
  // The crest plate reaches over the window as its top edge.
  part(
    'hd-crest-plate',
    armour(
      sym([
        [3.55, 13.35, 89.9],
        [3.5, 13.25, 90.65],
        [4.4, 9.6, 90],
        [3.9, 9.4, 91.9],
        [1.7, 4.4, 93.85],
        [1.6, 4.8, 92.3],
      ]),
      [],
      0.2,
    ),
  );
  part(
    'hd-crest',
    armour(
      sym([
        [1.6, 6.9, 92.8],
        [1.7, 12.2, 91],
        [1.05, 9.3, 94.4],
        [1, 11.15, 93.9],
        [0.43, 12.1, 100.83],
        [0.39, 13.12, 100.5],
        [0.5, 12.86, 99.2],
      ]),
      [],
      0.18,
    ),
  );
  part(
    'hd-chin',
    armour(
      sym([
        [2.95, 13.15, 85.25],
        [2.8, 13.1, 84.65],
        [2.4, 12, 83.2],
        [3.4, 9.5, 85.3],
        [3, 9.5, 83.1],
      ]),
      [],
      0.18,
    ),
  );
  eachSide((s) => {
    const side: AddPart = (tag, m) =>
      part('hd-' + tag + (s > 0 ? '-right' : '-left'), s > 0 ? m : mirrorX(m));
    side(
      'cheek',
      armour(
        [
          [2.5, 13.1, 85],
          [2.5, 13.2, 90.1],
          [3.55, 13.05, 84.75],
          [3.6, 13.15, 90.15],
          [2.5, 11, 84.4],
          [2.5, 11, 90.4],
          [5.55, 9.9, 84.2],
          [5.35, 9.9, 89.2],
          [6.45, 6.6, 84.2],
          [6.4, 6.6, 87.9],
          [4, 6, 83.4],
        ],
        [],
        0.2,
      ),
    );
    // A scoop behind the cheek with the hearing drum inside it.
    const ear: Vec3 = [6.05, 2.9, 87.1];
    side(
      'frame-ear',
      facePart(
        ear,
        [1, 0, 0],
        lathe(
          [
            [0, -1],
            [1.7, -1],
            [1.7, 0.35],
            [1.35, 0.6],
            [0, 0.6],
          ],
          14,
        ),
      ),
    );
    side('ear-rim', facePart(ear, [1, 0, 0], ring(1.72, 2.5, 0.75, 0.16, 16)));
    side(
      'jaw',
      shell(
        [
          [82.6, 3, 6.3, 0.4, 7.6, 0.9],
          [84.6, 3.4, 7, -0.4, 7.4, 1],
          [85.3, 3.6, 6.7, 0, 6.6, 0.9],
        ],
        [],
        0.2,
      ),
    );
  });
}
