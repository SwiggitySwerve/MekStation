import type { AddPart, Vec3 } from '../mesh';

import { at, plates, sym, tile, vent, X, Y, Z } from '../sculpt';
import { beam, box, extrude, facePart, ring, xdrum } from '../shapes';
import { lathe, place } from '../solids';
import { bolt, octagon, on, panel, rim, shell, tunnel, wing } from './forms';

/** Upright seams that fan out from the middle of the helmet. */
const fan = (angles: readonly number[]) =>
  angles.map((deg) => {
    const a = (deg * Math.PI) / 180;
    return at([0, -3.6, 0], [Math.cos(a), -Math.sin(a), 0]);
  });

/** Low helmet over a recessed visor and a jutting muzzle, set high enough
 * above the collar that the chin clears the chest. */
export function helmet(add: AddPart): void {
  const part: AddPart = (name, m) => add(name, place(m, { at: [0, 0, 1.2] }));
  part(
    'hd-frame-neck',
    shell([
      [81.8, -6.2, 6.2, -7.6, 5.4, 2],
      [85.4, -7.4, 7.4, -9, 5.8, 2],
    ]),
  );
  part(
    'hd-frame-face',
    shell([
      [81.4, -5, 5, -4, 6.4, 1.6],
      [91.8, -6.4, 6.4, -4, 6.6, 1.6],
    ]),
  );
  part(
    'hd-helmet',
    plates(
      sym([
        [3.4, 10.8, 90.7],
        [6.2, 9.4, 90.7],
        [8.8, 5.4, 88.6],
        [9.6, 1, 88.2],
        [9.5, -6.8, 88.2],
        [6.7, -11.2, 88.2],
        [3.4, 10.9, 92.4],
        [5.9, 9.5, 92.4],
        [9.1, 4.6, 91.6],
        [9.4, -6.4, 90.4],
        [6, -10.7, 90.2],
        [3.2, 7.2, 94.6],
        [5.8, 5.9, 94.2],
        [8, 1, 93.8],
        [4.9, 3, 95.7],
        [5.1, -4.2, 95.7],
        [7.7, -5.2, 93.4],
        [4.8, -8.8, 93.4],
      ]),
      {
        cuts: [X(0), at([0, 6.9, 94], [0, 1, 0.3]), Y(-1.6)],
        gap: 0.32,
        depth: 0.5,
        bevel: 0.36,
      },
    ),
  );
  part('hd-crown-hatch', tile([2.1, 0.6, 95.7], [0, 0, 1], 2.2, 1.9, 0.3, 0.2));
  band(part);
  for (const s of [1, -1] as const) {
    const tag = s > 0 ? '-right' : '-left';
    // Cheek guard, one piece with the brow.
    part(
      'hd-guard' + tag,
      wing(
        s,
        [
          // One flat plate turned out and a little down, over the dome's edge.
          [5.6, 10.99, 91.9],
          [9.46, 6.13, 90.15],
          [10, 4.73, 85.3],
          [8, 7.11, 85.3],
          [6.3, 9.48, 87.6],
          [4.4, 9.6, 91.5],
          [5.4, 7, 87.6],
          [6.6, 5, 85.6],
          [10.2, 1.4, 86],
          [9.85, 1.6, 89.9],
        ],
        0.4,
      ),
    );
    part(
      'hd-clip' + tag,
      facePart(
        [s * 3.75, 10.75, 91.9],
        [s * 0.1, 1, 0],
        box(-0.42, 0.42, -0.4, 0.55, -0.75, 0.75, 0.16),
      ),
    );
    part(
      'hd-jaw' + tag,
      wing(s, [
        [4.6, 7.6, 82],
        [7, 5.4, 82.4],
        [7.4, 1, 82.6],
        [4.8, 7.2, 86],
        [7, 5, 86.2],
        [7.4, 1, 86],
      ]),
    );
  }
  face(part);
  pod(part);
  for (const [n, x] of [
    ['right', 4.4],
    ['left', -2.6],
  ] as const) {
    part(
      'hd-aerial-base-' + n,
      beam([x, -5, 93], [x, -5.6, 96.4], [1.7, 1.7], [1.4, 1.4], 0.4),
    );
    part(
      'hd-frame-aerial-' + n,
      beam(
        [x, -5.5, 95.8],
        [x - 0.5, -7.8, 98.7224],
        [0.75, 0.75],
        [0.6, 0.6],
        0.2,
      ),
    );
  }
}

/** Two lips and a row of small panels round the sides and the back. */
function band(part: AddPart): void {
  const rows = (z0: number, z1: number, grow: number): Vec3[] =>
    [z0, z1].flatMap((z) =>
      sym([
        [9.2 + grow, 2.4, z],
        [9.4 + grow, -6.8, z],
        [6.5 + grow * 0.7, -11.2 - grow, z],
      ]),
    );
  part(
    'hd-band',
    plates([...rows(84.4, 84.8, -0.3), ...rows(85.1, 88.5, 0.05)], {
      bevel: 0.3,
    }),
  );
  part(
    'hd-band-panels',
    plates(rows(85.6, 88, 0.5), {
      cuts: fan([0, 24, -24, 47, -47, 72, -72]),
      gap: 0.5,
      depth: 0.4,
      bevel: 0.2,
    }),
  );
}

/** Visor, muzzle, grille and the two ports on its bridge. */
function face(part: AddPart): void {
  part(
    'hd-glass-visor',
    plates(
      sym([
        [3.5, 8.6, 87.2],
        [5.6, 6.6, 87.2],
        [5.6, 4, 87.2],
        [3.5, 8.6, 90.5],
        [5.6, 6.6, 90.5],
        [5.6, 4, 90.5],
      ]),
      { bevel: 0.12 },
    ),
  );
  const muzzle = plates(
    sym([
      [2.5, 8.9, 88.1],
      [3.6, 6, 88],
      [2.9, 11, 85.5],
      [3.4, 11.4, 81.8],
      [4.6, 7.8, 85.5],
      [5.2, 8, 81.8],
      [4.8, 4, 85.5],
      [5.4, 4, 81.8],
    ]),
    { bevel: 0.34 },
  );
  part('hd-muzzle', muzzle);
  const front = on(muzzle, [0, 1, 0.1]);
  part(
    'hd-grille-rim',
    front.put(rim(octagon(5.6, 3.3, 0.7), 0.4, -0.4, 0.42, 0.14)),
  );
  part('hd-frame-grille', front.put(panel(4.9, 2.6, 0.12, 0.4)));
  part('hd-grille', front.put(vent([0, 0, 0], [0, 1, 0], 4.3, 2.3, 4)));
  const bridge = on(muzzle, [0, 1, 1]);
  for (const s of [1, -1])
    part(
      'hd-frame-port' + (s > 0 ? '-right' : '-left'),
      bridge.put(
        extrude(octagon(1.5, 0.6, 0.12), -0.25, 0.16, 0.08),
        s * 1.25,
        0.45,
      ),
    );
}

/** Lens housing on the left of the crown, carried by a bracket that grows out
 * of the helmet beside the brow. */
function pod(part: AddPart): void {
  part(
    'hd-pod-bracket',
    plates(
      [
        [-10, 3, 91.6],
        [-10, -6, 91.2],
        [-4.2, 4.2, 92.4],
        [-4.2, -6, 92.4],
        [-10.2, 1.6, 87.6],
        [-10.2, -6, 87.6],
        [-6, 3.4, 89],
        [-6, -6, 87],
      ] as Vec3[],
      { cuts: [Y(-1.4)], gap: 0.3, bevel: 0.3 },
    ),
  );
  const body = tunnel(
    [
      [-9.8, -10.2, -5.4, 90.8, 95.2, 1.5],
      [-7.8, -10.9, -4.7, 90.2, 96.8, 1.9],
      [1.4, -10.9, -4.7, 90.6, 97.2, 1.9],
      [2.4, -10.5, -5.1, 91, 96.8, 1.9],
    ],
    0.32,
    [Y(-6), Y(-1.4)],
  );
  part('hd-pod', body);
  part('hd-pod-cap', tile([-7.8, -3.6, 97], [0, 0.04, 1], 2.8, 3, 0.35, 0.3));
  part('hd-pod-hatch', tile([-10.9, 0, 94], [-1, 0, 0], 2.4, 2.6, 0.3, 0.3));
  part(
    'hd-frame-pod-end',
    facePart([-7.8, -9.7, 93], [0, -1, 0], bolt(1.6, 0.3)),
  );
  // The housing turns about the line of fire; a gun covers the lens.
  part(
    'hd-lens-housing',
    place(
      lathe(
        [
          [0, 0],
          [3.05, 0],
          [3.05, 3],
          [2.85, 3.2],
          [2.85, 3.5],
          [3.15, 3.7],
          [3.15, 6],
          [2.9, 6.3],
          [2.05, 6.3],
          [1.95, 5.6],
          [0, 5.6],
        ],
        20,
      ),
      { at: [-7.8, 1.6, 93.9] },
    ),
  );
  part('hd-frame-lens', facePart([-7.8, 7.2, 93.9], [0, 1, 0], bolt(1.9, 0.3)));
  part(
    'hd-frame-lens-core',
    facePart([-7.8, 7.4, 93.9], [0, 1, 0], ring(0.5, 1.2, 0.35, 0.12, 16)),
  );
  part('hd-frame-pod-pin', xdrum([-10.6, 1.9, 90.2], 0.9, 1, -1, 10));
}
