import { hand } from '../hand';
import { type AddPart, type Vec3 } from '../mesh';
import { beam, extrude, pairs, slab, xdrum } from '../shapes';
import { place } from '../solids';
import { FLANK, SHOULDER, SPAN } from './layout';

/** Raised guards replace the IIC fins. The wide shoulder and gauntlet
 * faces both accept a launcher without putting a barrel through the fist. */
export function arms(part: AddPart): void {
  const pair = pairs(part);
  const inside = FLANK + 0.3;
  const outside = SPAN / 2;
  const arm = (inside + outside) / 2;
  const cap = SHOULDER + 12;
  pair(
    'pauldron',
    slab(
      [
        [SHOULDER - 9, inside + 1, outside - 3, -7, 8],
        [SHOULDER - 4, inside, outside - 1.2, -10, 10],
        [SHOULDER + 4, inside, outside - 1.2, -10, 10],
        [cap - 2, inside, outside - 5, -7, 7],
      ],
      2,
    ),
  );
  pair(
    'mantle',
    slab(
      [
        [cap - 7, inside - 0.2, outside - 0.6, -10, 10],
        [cap - 5, inside - 0.2, outside - 1, -10, 10],
        [cap, inside - 0.2, outside - 6, -8, 8],
      ],
      1.5,
    ),
  );
  pair(
    'shoulder-plate',
    extrude(
      [
        [inside, SHOULDER + 6],
        [outside - 3, SHOULDER + 6],
        [outside - 1, SHOULDER + 3],
        [outside - 1, SHOULDER - 4],
        [arm + 2, SHOULDER - 8],
        [inside + 1, SHOULDER - 6],
      ],
      6,
      12,
      0.85,
    ),
  );
  pair('shoulder-hub', xdrum([outside - 1, 0, SHOULDER], 5.2, 2, 1, 12));
  // The cap's sloping return sits over a recessed round pivot.
  pair(
    'shoulder-lip',
    extrude(
      [
        [inside, cap - 4],
        [outside - 3, cap - 4],
        [outside - 1, cap - 7],
        [inside, cap - 7],
      ],
      7,
      12.6,
      0.5,
    ),
  );
  const elbow: Vec3 = [arm, -1, 63];
  const wrist: Vec3 = [arm, 9, 46];
  pair('biceps', beam([arm, 0, SHOULDER - 5], elbow, [11, 12], [9, 10], 1.5));
  pair('elbow', xdrum(elbow, 5, 13, 1, 12));
  pair(
    'vambrace',
    slab(
      [
        [wrist[2], arm - 5, arm + 5, 2, 14],
        [wrist[2] + 5, arm - 7, arm + 7, -2, 15],
        [elbow[2] - 4, arm - 7, arm + 7, -7, 14],
        [elbow[2], arm - 5, arm + 5, -6, 8],
      ],
      2,
    ),
  );
  pair(
    'gauntlet',
    extrude(
      [
        [arm - 6.5, 62],
        [arm + 4.5, 62],
        [arm + 7, 59],
        [arm + 7, 50],
        [arm + 4, 47],
        [arm - 5, 47],
        [arm - 6.5, 50],
      ],
      8,
      17,
      0.9,
    ),
  );
  pair(
    'bracer',
    slab([
      [49, arm + 4, outside - 1, 3, 13],
      [54, arm + 4, outside, -2, 13],
      [61, arm + 4, outside, -5, 10],
    ]),
  );
  pair(
    'cuff',
    slab(
      [
        [wrist[2] - 1, arm - 5, arm + 5, 3, 14],
        [wrist[2] + 1, arm - 6, arm + 6, 2, 15],
      ],
      1.5,
    ),
  );
  // Scale all five curled digits and their wrist together for an assault fist.
  hand([0, 0, 0], 1, (name, mesh) =>
    pair(name, place(mesh, { at: wrist, scale: 1.55 })),
  );
}
