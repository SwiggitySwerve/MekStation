import type { AddPart, Mesh, Point2, Vec3 } from '../mesh';

import { plates, Y } from '../sculpt';
import { box, extrude, facePart } from '../shapes';
import { octagon, on, panel, pitch, rim, shell } from './forms';

/** Front shield outline: its lower edge drops from outside to inside. */
const SHIELD: readonly Point2[] = [
  [4.6, 4.9],
  [-3.4, 4.9],
  [-5.6, 1.8],
  [-5.6, -4.8],
  [-4.2, -6.6],
  [-2, -6.6],
  [5.6, -2.6],
  [6.2, -1.6],
  [6.2, 3.2],
];

/** Plate with a wide chamfer whose flat front is sunk behind a thin lip. */
function dished(
  put: AddPart,
  name: string,
  outline: readonly Point2[],
  t: number,
  set: (m: Mesh) => Mesh,
): void {
  const grow = (k: number, y: number): Vec3[] =>
    outline.map(([x, z]): Vec3 => [x * k, y, z * k]);
  put(
    name,
    set(
      plates([...grow(1, -0.6), ...grow(1, t - 1.1), ...grow(0.84, t)], {
        bevel: 0.22,
      }),
    ),
  );
  put(
    name + '-lip',
    set(
      rim(
        outline.map(([x, z]): Point2 => [x * 0.8, z * 0.8]),
        0.5,
        t - 0.4,
        t + 0.45,
        0.16,
      ),
    ),
  );
}

/** Hip box made for the right side, upright. */
export function hip(put: AddPart): void {
  const block = shell(
    [
      [52.4, 7.8, 17.6, -6.4, 6, 1],
      [58.4, 8.2, 17.6, -7.2, 6, 1],
      [61.2, 8.6, 17, -5.2, 5.4, 1],
    ],
    { cuts: [Y(-1)], gap: 0.34, bevel: 0.36 },
  );
  put('hip-block', block);
  for (const [i, x] of [10.8, 13.8].entries())
    put(
      'hip-tile-' + i,
      facePart([x, 2.6, 61], [0, 0.02, 1], panel(2.2, 2.4, 0.4, 0.3)),
    );
  const front = (m: Mesh): Mesh =>
    pitch(facePart([12.7, 5, 56.4], [0, 1, 0], m), 5, 59, -9);
  dished(put, 'hip-shield', SHIELD, 3.6, front);
  for (const [i, x] of [-2.4, 1.6].entries())
    put('hip-catch-' + i, front(box(x - 0.6, x + 0.6, 0.6, 3.5, 4, 5.2, 0.18)));
  const outer: Point2[] = [
    [-3.4, 5],
    [3.4, 5],
    [6, 1.2],
    [5, -5.6],
    [3.4, -7],
    [-3.4, -7],
    [-5, -5.6],
    [-6, 1.2],
  ];
  dished(put, 'hip-plate', outer, 2, (m) =>
    facePart([17.2, -0.4, 55.4], [1, 0, 0.06], m),
  );
  const rear = on(block, [0, -1, -0.1]);
  put('hip-rear', rear.put(rim(octagon(7.4, 5.2, 1.1), 0.6, -0.4, 0.5, 0.18)));
  put('hip-rear-panel', rear.put(panel(5, 3, 0.2, 0.5)));
}
