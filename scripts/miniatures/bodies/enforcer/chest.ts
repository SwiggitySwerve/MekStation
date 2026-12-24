import type { AddPart, Mesh, Point2, Vec3 } from '../mesh';

import { bevelled, inset } from '../plates';
import { at, neg, plates, sym, X, Y, Z } from '../sculpt';
import { box, eachSide, facePart, type Side } from '../shapes';
import { lathe, place } from '../solids';
import { boss, grille, pair, profile, solid } from './forms';

export const span = (s: Side, a: number, b: number): Point2 =>
  s > 0 ? [a, b] : [-b, -a];

export function chest(add: AddPart): void {
  add(
    'ct-chest',
    solid(
      [-13, 13, -8.4, 13.2, 68.8, 86],
      [
        at([0, 13.2, 79.6], [0, 0.52, 0.85]),
        at([0, 13.2, 71], [0, 0.6, -0.8]),
        ...pair([11.4, 13.2, 0], [0.7, 0.7, 0.1]),
        at([0, 0, 85], [0, -0.3, 0.95]),
      ],
      { cuts: [X(0)], bevel: 0.35 },
    ),
  );
  // Raised block quartered by a cross seam, with a round boss in the middle.
  const block = [
    [5.9, 15.4, 0],
    [8.2, 14.6, 1],
  ].flatMap(([x, y, i]) =>
    sym([
      [x, y, i ? 71.4 : 69.4],
      [x, y, i ? 76 : 78.4],
      [x + 0.4, 9, i ? 70.8 : 68.8],
      [x + 0.4, 9, i ? 76.8 : 79],
    ]),
  );
  add(
    'ct-block',
    plates(block, { cuts: [X(0), Z(73.8)], gap: 0.34, bevel: 0.35 }),
  );
  add('ct-boss', place(boss(2, 0.8, 24), { at: [0, 15.4, 73.8] }));
  eachSide((s) => pad(add, s));
}

/** Wide side plate in four steps like the chest beside it: a sloped top, an
 * upright belt, a dark recess and a lower plate, all falling away outward. */
function pad(add: AddPart, s: Side): void {
  const name = s > 0 ? 'rt-' : 'lt-';
  const bounds = [...span(s, 10.3, 19.4), -10, 14.4, 68.6, 89] as const;
  const form = [
    at([10.3 * s, 13.4, 0], [0.2 * s, 1, 0]),
    at([17.2 * s, 12.2, 0], [0.72 * s, 0.7, 0]),
    at([10.3 * s, 13.4, 80.2], [0.2 * s, 0.62, 0.78]),
    at([10.3 * s, 0, 87], [0.36 * s, 0, 0.93]),
    at([18 * s, 0, 83], [0.76 * s, 0, 0.65]),
    at([10.3 * s, 13.4, 70.8], [0, 0.62, -0.78]),
    at([10.3 * s, 0, 69], [0.2 * s, 0, -1]),
    at([10.3 * s, -9.6, 83.2], [0.1 * s, -0.75, 0.66]),
    at([10.3 * s, -9.8, 0], [0.18 * s, -1, 0]),
  ];
  const seam = (z: number) => at([10.3 * s, 0, z], [0.07 * s, 0, 1]);
  add(
    name + 'pad',
    solid(bounds, form, { cuts: [seam(80.4), Y(1)], bevel: 0.35 }),
  );
  // Belt and lower plate stand proud, so the strip between them is recessed.
  const proud = (above: number, below: number, by: number): Mesh =>
    bevelled(
      [
        ...inset(form, -by),
        neg(Y(2)),
        X(19.7),
        neg(X(-19.7)),
        neg(X(s > 0 ? 10.4 : -30)),
        X(s > 0 ? 30 : -10.4),
        neg(seam(above)),
        seam(below),
      ],
      0.4,
    );
  add(name + 'belt', proud(76.2, 80.9, 0.9));
  add(name + 'skirt', proud(68.4, 74.4, 0.75));
  add(
    name + 'frame-shoulder',
    box(...span(s, 14, 21), -3.6, 5.6, 76.4, 82.6, 1.4),
  );
}

export function back(add: AddPart): void {
  const pack: Vec3[] = sym([
    [6.6, -17, 72.6],
    [6.6, -17, 81],
    [8.8, -15, 74],
    [8.8, -15, 82.2],
    [8.2, -12.4, 84.4],
    [9.4, -7, 84.4],
    [9.4, -7, 67],
    [6.4, -11.6, 66.2],
    [8.6, -10.6, 67.4],
  ]);
  add('ct-pack', plates(pack, { cuts: [X(0), Z(72)], gap: 0.3, bevel: 0.35 }));
  const rear = (m: Mesh, z: number): Mesh =>
    facePart([0, -17, z], [0, -1, 0], m);
  add('ct-pack-plate', rear(box(-4.6, 4.6, -0.8, 0.6, -4, 3.6, 0.3), 77.4));
  add('ct-pack-boss', rear(boss(2.9, 1.7, 24), 77.4));
  add(
    'ct-yoke',
    profile(
      -8.2,
      8.2,
      [
        [-13.8, 83.4],
        [-13.2, 86],
        [-8.4, 87],
        [-6, 83],
      ],
      { cuts: [X(4.4), neg(X(-4.4))], gap: 0.3 },
    ),
  );
  eachSide((s, tag) => {
    // Jump jets in the lower slope of the pack, blowing down and back.
    const p: Vec3 = [4 * s, -14.4, 69];
    const dir: Vec3 = [0, -0.72, -0.7];
    add(
      'ct-jet-rim' + tag,
      facePart(p, dir, box(-2.9, 2.9, -1.4, 0.5, -2.5, 2.5, 0.5)),
    );
    add(
      'ct-frame-jet' + tag,
      facePart(
        p,
        dir,
        lathe(
          [
            [0, -1.6],
            [2, -1.6],
            [2.2, 1.4],
            [1.8, 1.6],
            [1.4, 0.7],
            [0, 0.7],
          ],
          18,
        ),
      ),
    );
    const side: AddPart = (name, m) => add((s > 0 ? 'rt-' : 'lt-') + name, m);
    grille(
      side,
      'ribs',
      [12.4 * s, -9.7, 73.4],
      [0.24 * s, -1, -0.06],
      [4.4, 7.4],
      5,
    );
  });
}
