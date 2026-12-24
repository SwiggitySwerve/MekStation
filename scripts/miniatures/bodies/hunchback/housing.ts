import type { AddPart, Point2, Vec3 } from '../mesh';

import { plates, Z } from '../sculpt';
import { box, facePart, ring } from '../shapes';
import { drum } from '../solids';
import { octagon, panel, rim, shell, tunnel } from './forms';

/** Middle of the housing across, front of its rim, half its width. */
const X0 = 15.4;
const FRONT = 20.6;
const HALF = 7.9;
/** Middle of the mouth in height. */
const MIDDLE = 91.15;
const MOUTH: Point2 = [15.8, 15.5];

/** The mouth: a thick rim around a flat, closed plate for the main weapon. */
function mouth(part: AddPart): void {
  const face = (m: ReturnType<typeof rim>) =>
    facePart([X0, 0, MIDDLE], [0, 1, 0], m);
  const outline = octagon(...MOUTH, 3.1);
  part('rt-mouth', face(rim(outline, 1.75, FRONT - 3, FRONT, 0.4)));
  part(
    'rt-frame-mouth',
    plates(
      tunnel([
        [FRONT - 4, X0 - 7, X0 + 7, 84.3, 98, 3],
        [FRONT - 1.75, X0 - 7, X0 + 7, 84.3, 98, 3],
      ]),
      { bevel: 0.2 },
    ),
  );
  part(
    'rt-face',
    plates(
      tunnel([
        [FRONT - 4, X0 - 5.8, X0 + 5.8, 85.5, 96.8, 2],
        [FRONT - 1.2, X0 - 5.8, X0 + 5.8, 85.5, 96.8, 2],
      ]),
      { bevel: 0.24 },
    ),
  );
  for (const [i, [x, z]] of [
    [4.7, 4.3],
    [-4.7, 4.3],
    [4.7, -4.3],
    [-4.7, -4.3],
  ].entries())
    part(
      'rt-bolt-' + i,
      facePart(
        [X0 + x, FRONT - 1.5, MIDDLE + z],
        [0, 1, 0],
        drum(0.5, 0.6, 10),
      ),
    );
}

function chin(part: AddPart): void {
  part(
    'rt-chin',
    plates(
      tunnel([
        [6, X0 - 6, X0 + 6, 79.4, 85, 2],
        [17.4, X0 - 6, X0 + 6, 78.4, 85, 2.4],
        [FRONT - 0.5, X0 - 5.5, X0 + 5.5, 79, 85, 2.2],
      ]),
      { bevel: 0.34 },
    ),
  );
  const y = FRONT - 0.6;
  // Round port inboard, square port outboard.
  const port: Vec3 = [X0 - 2.1, y, 81.4];
  part(
    'rt-port-rim',
    facePart(port, [0, 1, 0], ring(1.05, 1.65, 0.8, 0.16, 16)),
  );
  part(
    'rt-frame-port',
    facePart([port[0], y - 0.4, port[2]], [0, 1, 0], drum(1.05, 0.7, 14)),
  );
  const well = (m: ReturnType<typeof rim>) =>
    facePart([X0 + 2.5, y, 81.6], [0, 1, 0], m);
  part('rt-well-rim', well(rim(octagon(2.9, 2.7, 0.3), 0.5, -0.4, 0.7, 0.14)));
  part('rt-frame-well', well(box(-0.95, 0.95, -0.4, 0.2, -0.85, 0.85, 0.1)));
}

/** The cannon housing on the unit's right shoulder. The cannon itself is a
 * separate weapon on the flat plate inside the rim. */
export function housing(part: AddPart): void {
  mouth(part);
  chin(part);
  // Stepped jackets, a seam along each flank.
  for (const [name, y0, y1, grow, top] of [
    ['front', 8.8, FRONT - 2, -0.4, 98.9],
    ['collar', 2.6, 9.2, 0.15, 99.6],
    ['mid', -4.4, 3, -0.3, 99.2],
    ['rear', -11.6, -4, 0.15, 100],
  ] as const) {
    const w = HALF + grow;
    part(
      'rt-jacket-' + name,
      plates(
        tunnel([
          [y0, X0 - w, X0 + w, 82.4, top, 3.5],
          [y1, X0 - w, X0 + w, 82.4, top, 3.5],
        ]),
        { bevel: 0.36, cuts: [Z(94.9)], gap: 0.32, depth: 0.5 },
      ),
    );
  }
  // Roof: ammunition door in front, open slot behind.
  part('rt-roof-door', panel([X0, 13.4, 98.9], [0, 0, 1], [7, 5], 0.45, 0.7));
  part('rt-roof-catch', box(X0 - 1.5, X0 + 1.5, 9.4, 10.6, 98.4, 99.95, 0.2));
  part(
    'rt-roof-slot',
    facePart(
      [X0, -0.9, 99.2],
      [0, 0, 1],
      rim(octagon(6.4, 3.6, 0.5), 0.7, -0.5, 0.55, 0.16),
    ),
  );
  part('rt-frame-slot', box(X0 - 2.45, X0 + 2.45, -2, 0.2, 98.7, 99.4, 0.1));
  tail(part);
  flank(part);
  // Inboard: a plain access plate beside the cab.
  part(
    'rt-inner-plate',
    panel([X0 - 7.4, 14.6, 90.6], [-1, 0, 0], [5.4, 7.4], 0.35, 0.6),
  );
  // Cradle and trunnion carry the housing on the shoulder.
  part(
    'rt-cradle',
    shell([
      [78, 9, 19, -11, 11, 2],
      [83.4, 8.4, 20.4, -12, 12, 2],
    ]),
  );
  part(
    'rt-trunnion',
    plates(
      tunnel([
        [8, X0 - 2.4, X0 + 2.4, 73.8, 80, 1.2],
        [14.8, X0 - 2.4, X0 + 2.4, 74.6, 80, 1.2],
      ]),
      { bevel: 0.3 },
    ),
  );
  part(
    'rt-frame-trunnion',
    facePart([X0, 14.4, 77], [0, 1, 0], drum(1.4, 0.9, 14)),
  );
}

/** Rear end: stepped back plates around a dark exhaust grille. */
function tail(part: AddPart): void {
  part(
    'rt-tail',
    plates(
      tunnel([
        [-14, X0 - 7, X0 + 7, 83.6, 98.8, 3.2],
        [-11, X0 - 7.4, X0 + 7.4, 83.2, 99.2, 3.4],
      ]),
      { bevel: 0.36 },
    ),
  );
  const back = (m: ReturnType<typeof rim>) =>
    facePart([X0, -14, 91.4], [0, -1, 0], m);
  part('rt-tail-step', back(rim(octagon(11.8, 12.8, 2.9), 1.7, -1, 1.5, 0.35)));
  part('rt-tail-plate', back(rim(octagon(8.6, 9.6, 2.2), 1.5, -1, 0.9, 0.3)));
  part(
    'rt-frame-grille',
    plates(
      tunnel([
        [-14.3, X0 - 2.9, X0 + 2.9, 87.9, 94.9, 1.2],
        [-12, X0 - 2.9, X0 + 2.9, 87.9, 94.9, 1.2],
      ]),
      { bevel: 0.1 },
    ),
  );
  for (let i = 0; i < 4; i++)
    part(
      'rt-grille-' + i,
      box(X0 - 3, X0 + 3, -14.75, -14, 88.4 + i * 1.7, 89.2 + i * 1.7, 0.12),
    );
}

/** Outboard armour: lug behind, recoil gear in the gap, cheek plate in front. */
function flank(part: AddPart): void {
  const side = X0 + HALF;
  const plate = (
    name: string,
    y: number,
    z: number,
    size: Point2,
    t: number,
    c: number,
  ) =>
    part(
      name,
      facePart(
        [side - 0.3, y, z],
        [1, 0, 0],
        plates(
          tunnel([
            [-1.4, -size[0] / 2, size[0] / 2, -size[1] / 2, size[1] / 2, c],
            [t * 0.55, -size[0] / 2, size[0] / 2, -size[1] / 2, size[1] / 2, c],
            [
              t,
              -size[0] / 2 + 0.7,
              size[0] / 2 - 0.7,
              -size[1] / 2 + 0.7,
              size[1] / 2 - 0.7,
              c,
            ],
          ]),
          { bevel: 0.32 },
        ),
      ),
    );
  plate('rt-lug', -6.6, 89, [8.2, 9.6], 2.4, 2.6);
  plate('rt-cheek', 11.4, 87.4, [12.4, 10], 2, 1.4);
  part(
    'rt-cheek-tile',
    panel([side + 1.7, 13.6, 87.4], [1, 0, 0], [5.6, 6], 0.3, 0.5),
  );
  part(
    'rt-frame-cheek',
    facePart([side + 1.4, 7.6, 85], [1, 0, 0], drum(0.8, 0.55, 12)),
  );
  part('rt-frame-recess', box(side - 1, side + 0.12, -2.2, 5, 90.6, 94, 0.2));
  for (const y of [-0.6, 3])
    part(
      'rt-clip-' + (y < 0 ? 0 : 1),
      box(side - 0.6, side + 0.9, y - 0.45, y + 0.45, 91.2, 93.4, 0.18),
    );
  part(
    'rt-frame-recoil',
    facePart([side + 0.1, -3, 87.6], [0, 1, 0], drum(1.45, 9.2, 14)),
  );
  part(
    'rt-recoil-sleeve',
    facePart([side + 0.1, -0.6, 87.6], [0, 1, 0], drum(1.8, 4, 14)),
  );
  part('rt-keel', box(side - 4, side + 0.5, 5.6, 17.4, 80.6, 82.9, 0.4));
}
