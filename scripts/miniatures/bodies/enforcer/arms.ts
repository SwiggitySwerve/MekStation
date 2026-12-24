import type { AddPart, Vec3 } from '../mesh';

import { at, tile, Z } from '../sculpt';
import { beam, type Side, xdrum } from '../shapes';
import { lathe, place } from '../solids';
import { grille, limb, shell, slab, tunnel } from './forms';
import { HUB, shoulder } from './shoulder';

export function arm(add: AddPart, s: Side): void {
  const part: AddPart = (name, m) => add((s > 0 ? 'ra-' : 'la-') + name, m);
  shoulder(part, s);
  const top: Vec3 = [23.8 * s, HUB[0], 78.4];
  const elbow: Vec3 = s > 0 ? [25.6, -2, 68] : [-25.6, -2, 64.6];
  const upper = limb(elbow, top, s);
  part('frame-upper', beam(elbow, top, [4.6, 5]));
  part(
    'upper',
    upper(
      shell(
        [
          [3, -3.4, 3.4, -4, 3.8, 1],
          [4.6, -4.2, 4.2, -4.8, 4.6, 1.3],
          [10.6, -4.2, 4.2, -4.8, 4.6, 1.3],
        ],
        { cuts: [Z(7.6)], gap: 0.3, bevel: 0.35 },
      ),
    ),
  );
  part(
    'upper-plate',
    upper(tile([0, 4.6, 5.4], [0, 1, 0], 4.4, 2.6, 0.6, 0.3)),
  );
  const [ex, ey, ez] = elbow;
  part('frame-elbow', xdrum(elbow, 3.3, 7.8, s, 20));
  // Pointed guard over the outside of the elbow, with its pivot hole.
  part(
    'elbow-guard',
    slab((Math.abs(ex) + 3.2) * s, (Math.abs(ex) + 5.6) * s, [
      [ey + 3.6, ez - 3.6],
      [ey + 4.4, ez + 2],
      [ey + 1, ez + 5.4],
      [ey - 4.8, ez + 6],
      [ey - 7.2, ez + 1],
      [ey - 4, ez - 4.6],
    ]),
  );
  part(
    'frame-elbow-pin',
    xdrum([ex + 5.3 * s, ey - 1, ez + 1.2], 1.25, 0.8, s, 14),
  );
  (s > 0 ? cannonArm : laserArm)(part, [ex, ez - 1]);
}

/** Squared cannon arm, clamped twice and stepped down to an open flat end. */
function cannonArm(part: AddPart, [x, z]: readonly [number, number]): void {
  part(
    'cuff',
    tunnel([
      [-6.4, x - 3.8, x + 3.8, z - 3.8, z + 4.2, 1.4],
      [-3.4, x - 5, x + 5, z - 6, z + 5.8, 2],
      [2.8, x - 5, x + 5, z - 6, z + 5.8, 2],
    ]),
  );
  part(
    'sleeve',
    tunnel(
      [
        [2.2, x - 5.6, x + 5.6, z - 6.8, z + 6.4, 2.2],
        [12, x - 5.6, x + 5.6, z - 6.8, z + 6.4, 2.2],
        [12.8, x - 5.1, x + 5.1, z - 6.3, z + 5.9, 2],
      ],
      { cuts: [Z(z + 1.8)], gap: 0.3, bevel: 0.35 },
    ),
  );
  part(
    'clamp',
    tunnel([
      [8.2, x - 6, x + 6, z - 7.2, z + 6.8, 2.4],
      [10.2, x - 6, x + 6, z - 7.2, z + 6.8, 2.4],
    ]),
  );
  part(
    'front-sleeve',
    tunnel(
      [
        [11, x - 5, x + 5, z - 5.8, z + 5.4, 2],
        [18.2, x - 4.8, x + 4.8, z - 5.6, z + 5, 1.9],
        [19.2, x - 4.3, x + 4.3, z - 5, z + 4.5, 1.7],
      ],
      { cuts: [at([0, 16, 0], [0, 1, 0])], gap: 0.3, bevel: 0.35 },
    ),
  );
  part(
    'frame-end',
    tunnel(
      [
        [17, x - 3.7, x + 3.7, z - 4.2, z + 3.7, 1.4],
        [19.7, x - 3.7, x + 3.7, z - 4.2, z + 3.7, 1.4],
      ],
      { bevel: 0.2 },
    ),
  );
  part(
    'tray',
    tunnel(
      [
        [0.6, x - 3.2, x + 3.2, z - 8.8, z - 4, 1],
        [17.2, x - 3.2, x + 3.2, z - 8.8, z - 4, 1],
        [18.6, x - 2.6, x + 2.6, z - 8.2, z - 4, 0.8],
      ],
      {
        cuts: [at([0, 6.8, 0], [0, 1, 0]), at([0, 12.6, 0], [0, 1, 0])],
        gap: 0.3,
      },
    ),
  );
  grille(part, 'vent', [x + 5.6, 5.3, z - 1.6], [1, 0, 0], [3.8, 4.4], 4);
  grille(part, 'port', [x + 4.9, 14, z - 0.4], [1, 0, 0], [2.2, 2.2]);
  part('hatch', tile([x, 13.6, z + 5.25], [0, 0.056, 1], 4.4, 3, 0.45, 0.2));
}

/** Eight-sided laser arm that narrows to an open round end. */
function laserArm(part: AddPart, [x, z]: readonly [number, number]): void {
  part(
    'cuff',
    tunnel([
      [-6.4, x - 3.8, x + 3.8, z - 3.8, z + 4.2, 1.6],
      [-3.4, x - 4.9, x + 4.9, z - 5.4, z + 5.4, 2.4],
      [2.8, x - 4.9, x + 4.9, z - 5.4, z + 5.4, 2.4],
    ]),
  );
  part(
    'sleeve',
    tunnel(
      [
        [2.2, x - 5.5, x + 5.5, z - 6, z + 6, 2.8],
        [10.8, x - 5.5, x + 5.5, z - 6, z + 6, 2.8],
      ],
      { cuts: [at([0, 8.4, 0], [0, 1, 0])], gap: 0.3, bevel: 0.35 },
    ),
  );
  part(
    'front-sleeve',
    tunnel(
      [
        [9.6, x - 5.3, x + 5.3, z - 5.8, z + 5.8, 2.7],
        [12.4, x - 5.3, x + 5.3, z - 5.8, z + 5.8, 2.7],
        [17, x - 4.9, x + 4.9, z - 5.2, z + 5.2, 2.4],
      ],
      { cuts: [X0(x)], gap: 0.3, bevel: 0.35 },
    ),
  );
  part(
    'end-ring',
    place(
      lathe(
        [
          [0, 0],
          [4.5, 0],
          [4.5, 1.9],
          [4.2, 2.2],
          [0, 2.2],
        ],
        24,
      ),
      { at: [x, 16, z] },
    ),
  );
  part(
    'frame-end',
    place(
      lathe(
        [
          [0, 0.6],
          [3.8, 0.6],
          [3.8, 2.7],
          [3.65, 2.85],
          [0, 2.85],
        ],
        24,
      ),
      { at: [x, 16, z] },
    ),
  );
  grille(part, 'vent', [x - 5.5, 5.2, z], [-1, 0, 0], [3.8, 4.4], 4);
  grille(part, 'port-top', [x, 11, z + 5.8], [0, 0, 1], [2.2, 2.2]);
  for (const e of [-1, 1])
    grille(
      part,
      `port-${e < 0 ? 'out' : 'in'}`,
      [x + 3.6 * e, 14, z + 3.9],
      [e * 0.7, 0.18, 0.7],
      [1.8, 1.8],
    );
}

/** Upright seam through the middle of the arm. */
const X0 = (x: number) => at([x, 0, 0], [1, 0, 0]);
