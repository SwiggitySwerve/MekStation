import type { AddPart, Vec3 } from '../mesh';

import { at, loft, tile, Y } from '../sculpt';
import { armour, facing, grille } from './form';

/** Axis of the drum above the elbow. */
const rise = 1.7;

/** A long drum ending in a flat launcher face. The hand and the gun rail sit
 * under its forward end. Local frame: the elbow at the origin, +X outboard. */
export function gauntlet(fore: AddPart): void {
  const arch = (y: number, r: number, low = 0): Vec3[] =>
    Array.from({ length: 11 }, (_, i): Vec3 => {
      const a = -0.35 + (i * (Math.PI + 0.7)) / 10;
      return [r * Math.cos(a), y, rise - low + r * Math.sin(a)];
    });
  // The fork grips the pivot. The hub stays clear on both flanks.
  fore(
    'frame-fork',
    facing([
      [-3.2, -4.2, 4.2, -3.6, 3.8, 1.2],
      [6.2, -4.6, 4.6, -5, 6, 1.4],
    ]),
  );
  fore(
    'drum',
    armour(
      [
        ...arch(4.9, 5.7),
        ...arch(8, 6.8),
        ...arch(14.5, 7.5),
        ...arch(24, 7.5),
        [-6.6, 4.9, -4.2],
        [6.6, 4.9, -4.2],
        [-6.9, 8, -4.8],
        [6.9, 8, -4.8],
        [-7.4, 24, -2.9],
        [7.4, 24, -2.9],
      ],
      [Y(9.8), Y(18.4)],
    ),
  );
  // A stepped collar frames the launcher face.
  fore(
    'muzzle',
    armour(
      [
        ...arch(19.4, 7.9),
        ...arch(25.2, 7.9),
        ...arch(26.3, 7),
        [-7.4, 19.4, -2.6],
        [7.75, 19.4, -3.6],
        [-7.4, 25.2, -2.6],
        [7.75, 25.2, -3.6],
        [-6.4, 26.3, -2.1],
        [6.7, 26.3, -2.9],
      ],
      [Y(22.4)],
    ),
  );
  fore(
    'belly',
    armour(
      loft([
        [-8.2, -5.4, 5.6, 5.6, 14.6, 1.2],
        [-5.6, -6.8, 7, 4.8, 15.6, 1.4],
        [-3, -7, 7.3, 4.8, 15.6, 1.4],
      ]),
      [Y(10.2)],
    ),
  );
  // One rail carries the gun outboard of the hand, the other the small gun below.
  fore(
    'rail',
    facing(
      [
        [4.8, 1.8, 7.2, -8.2, -3.6, 0.9],
        [8, 1.7, 8.1, -9.4, -3.2, 1],
        [23.6, 1.7, 8.1, -9.4, -3.2, 1],
        [24.3, 2.1, 7.7, -9, -3.4, 0.8],
      ],
      [Y(14)],
    ),
  );
  fore(
    'keel',
    facing(
      [
        [5.8, -1, 3.4, -11.4, -7, 0.7],
        [8.6, -2, 4.3, -13.5, -7.4, 0.9],
        [19.4, -2, 4.3, -13.5, -7.4, 0.9],
        [20.6, -1.4, 3.7, -12.9, -7.8, 0.7],
      ],
      [at([0, 13.4, 0], [0, 1, 0.2])],
    ),
  );
  grille(fore, 'port', [7.4, 14.2, 0.6], [1, 0, 0], [5.6, 2.2], {
    slats: 3,
    share: 0.4,
  });
  fore('port-lower', tile([8.05, 14, -6.3], [1, 0, 0], 5.4, 1.9, 0.35, 0.25));
  fore('inner-door', tile([-7.4, 12.8, 0.6], [-1, 0, 0], 4.8, 3.4, 0.4, 0.4));
  fore(
    'roof-panel',
    tile([0, 14.2, rise + 7.42], [0, 0.02, 1], 3.2, 4.6, 0.4, 0.35, [0, 1, 0]),
  );
  // The launcher bay is shut by a door until a launcher is fitted.
  fore(
    'frame-bay',
    tile([0, 26.3, rise + 0.9], [0, 1, 0], 10.4, 7.4, 0.1, 0.05),
  );
  fore('bay-door', tile([0, 26.3, rise + 0.9], [0, 1, 0], 9.7, 6.7, 0.35, 1));
  for (const x of [-1, 1])
    fore(
      'muzzle-clip-' + (x > 0 ? 'outer' : 'inner'),
      tile(
        [x * 4.5, 22.2, rise + 6.4],
        [x * 0.7, 0, 1],
        1.5,
        2.3,
        0.4,
        0.2,
        [0, 1, 0],
      ),
    );
}
