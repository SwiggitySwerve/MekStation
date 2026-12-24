import type { AddPart, Vec3 } from '../mesh';

import { at, plates, sym, tile, vent, X } from '../sculpt';
import { box, extrude, facePart, type Side, zdrum } from '../shapes';
import { bolt, octagon, on, panel, rim, shell, wing } from './forms';

/** Broad flat-faced chest that tapers to the waist. */
export function torso(part: AddPart): void {
  part(
    'ct-frame-core',
    shell([
      [61.15, -6.4, 6.4, -4.2, 5.4, 2],
      [66, -10.4, 10.4, -7, 8, 2],
      [82, -11.4, 11.4, -7.4, 5, 2],
    ]),
  );
  // The chest narrows to this short dark neck and turns on it.
  part('ct-frame-waist', zdrum([0, 0.4, 59.4], 5, 7, 20));
  part('ct-frame-waist-ring', zdrum([0, 0.4, 60.2], 5.7, 1.5, 20));
  const chest = plates(
    sym([
      [5.4, 6.8, 84],
      [5.6, 2, 84],
      [5.9, 11.4, 81.4],
      [6, 2, 81],
      [6.7, 12.1, 68.2],
      [6.5, 11, 66.4],
      [6.6, 2, 66.6],
    ]),
    {
      cuts: [X(0), at([0, 11, 80.9], [0, -0.35, 1])],
      gap: 0.32,
      depth: 0.5,
      bevel: 0.36,
    },
  );
  part('ct-chest', chest);
  // Tall panel beside the middle seam, on the right.
  part(
    'ct-chest-panel',
    facePart(
      [2.05, 11.93, 71.4],
      [0, 1, 0.053],
      extrude(
        [
          [-1.55, -3],
          [1.55, -3],
          [1.55, 3.4],
          [0.9, 4.2],
          [-0.9, 4.2],
          [-1.55, 3.4],
        ],
        -0.5,
        0.42,
        0.2,
      ),
    ),
  );
  part(
    'ct-belly',
    plates(
      sym([
        [6.2, 10.6, 66.8],
        [6.3, 3, 66.8],
        [6.2, 10.9, 65],
        [5.6, 10, 60.7],
        [4.5, 8.2, 58.4],
        [5, 2, 58.4],
      ]),
      { cuts: [X(0)], gap: 0.32, depth: 0.5, bevel: 0.34 },
    ),
  );
  part(
    'ct-belly-panel',
    facePart([-2.9, 10.44, 62.8], [0, 1, -0.21], panel(2, 2.8, 0.35, 0.3)),
  );
  part(
    'ct-collar',
    plates(
      sym([
        [6.4, 8.8, 82.4],
        [6, 5, 84.4],
        [10.8, 2, 84.4],
        [11.6, -7, 84.2],
        [12, 2.6, 82.2],
        [12, -7.4, 81.6],
        [6, -8.4, 84.2],
      ]),
      { bevel: 0.36 },
    ),
  );
  for (const s of [1, -1] as const) flank(part, s);
  right(part);
  left(part);
}

/** Undercut with cooling slats, and the block beside the neck. */
function flank(part: AddPart, s: Side): void {
  const n = s > 0 ? 'rt-' : 'lt-';
  const slope = wing(
    s,
    [
      // The first five lie in one plane that carries the slats.
      [6, 9.8, 66.9],
      [11.6, 7.08, 66.9],
      [9.8, 5.62, 63.4],
      [6.8, 5.6, 61.2],
      [5, 6.47, 61.2],
      [12.3, 5.2, 66.9],
      [12.3, -5.8, 66.9],
      [10.4, 4, 63.4],
      [10.4, -5, 63.4],
      [7, -4.2, 61.2],
      [5, -4.6, 61.2],
      [5, -6.4, 66.8],
    ],
    0.34,
  );
  part(n + 'flank', slope);
  const face = on(slope, [s * 0.4, 1, -0.3]);
  part(n + 'frame-vent', face.put(panel(4.3, 3, 0.14, 0.5), s * 0.3, 0.9));
  part(
    n + 'vent',
    face.put(vent([0, 0, 0], [0, 1, 0], 3.7, 2.5, 4), s * 0.3, 0.9),
  );
  part(
    n + 'flank-lug',
    wing(s, [
      [10.4, 1.6, 66.2],
      [13, 1.6, 66.2],
      [10.4, -2.4, 66.2],
      [13, -2.4, 66.2],
      [8.6, 1.2, 62.3],
      [10.6, 1.2, 62.7],
      [8.6, -2, 62.3],
      [10.6, -2, 62.7],
    ]),
  );
  const [a, b] = s > 0 ? [9.4, 14.2] : [-14.2, -9.4];
  part(
    n + 'collar-block',
    shell(
      [
        [83, a, b, -5, 2.4, 0.9],
        [85.7, a + 0.4, b - 0.4, -4.4, 1.4, 0.9],
      ],
      { cuts: [X(s * 11.8)], gap: 0.3, bevel: 0.32 },
    ),
  );
}

/** Right breast: one large flat panel turned outward. */
function right(part: AddPart): void {
  const chest = wing(
    1,
    [
      [6.1, 7.2, 83.8],
      [12.2, 4, 83.6],
      [13, -7.4, 83.2],
      [6.1, 11.2, 81.5],
      [13.4, 7.5, 81.3],
      [14.5, 5.2, 81],
      [14.6, -7.4, 81],
      [6.8, 11.4, 68],
      [13.6, 7.9, 68.6],
      [14.7, 5.4, 69.4],
      [14.6, -7.2, 69.4],
      [6.8, 9.8, 66.3],
      [12.7, 6.4, 66.4],
      [13.2, -6.4, 66.4],
      [6, -7.4, 83.4],
      [6, -7.4, 66.6],
    ],
    0.36,
    [at([10, 9, 80.9], [0, -0.35, 1]), at([0, 3.4, 0], [0, 1, 0])],
  );
  part('rt-chest', chest);
  part(
    'rt-chest-catch',
    on(chest, [0.2, 0.75, 1]).put(panel(1.6, 1, 0.4, 0.2), -0.6),
  );
}

/** Left breast: a framed hatch that a launcher can take, its door open. */
function left(part: AddPart): void {
  const chest = wing(
    -1,
    [
      [6.1, 7.2, 83.8],
      [12.2, 5.2, 83.6],
      [13, -7.4, 83.2],
      [6.2, 11.2, 81.6],
      [13.5, 10, 81.4],
      [14.6, 7, 81],
      [14.6, -7.4, 81],
      [6.8, 11.5, 68],
      [13.7, 10.3, 68.4],
      [14.8, 7.2, 69],
      [14.6, -7.2, 69.4],
      [6.8, 9.8, 66.3],
      [12.7, 7.4, 66.4],
      [13.2, -6.4, 66.4],
      [6, -7.4, 83.4],
      [6, -7.4, 66.6],
    ],
    0.36,
    [at([10, 9, 80.9], [0, -0.35, 1]), at([0, 3.4, 0], [0, 1, 0])],
  );
  part('lt-chest', chest);
  const hatch = on(chest, [-0.15, 1, 0]);
  const outline = octagon(6.9, 10.8, 1.7);
  part('lt-hatch-rim', hatch.put(rim(outline, 0.62, -0.5, 0.45, 0.16)));
  part('lt-hatch', hatch.put(extrude(octagon(5.3, 9.2, 1.3), -0.5, 0.2, 0.12)));
  for (const [i, [x, z]] of [
    [-2, 3.6],
    [2, 3.6],
    [2, -3.6],
    [-2, -3.6],
  ].entries())
    part('lt-hatch-bolt-' + i, hatch.put(bolt(0.42, 0.42), x, z));
  // Catches on the inner edge, hinge lugs on the outer one.
  for (const [i, z] of [2.2, -1.6].entries()) {
    part(
      'lt-catch-' + i,
      hatch.put(box(-0.8, 0.8, -0.4, 0.75, -0.55, 0.55, 0.18), 3.7, z),
    );
    part(
      'lt-hinge-' + i,
      hatch.put(box(-0.9, 0.9, -1.2, 0.7, -0.65, 0.65, 0.18), -3.7, z),
    );
  }
  const door = plates(
    (
      [
        [80.8, 0.7],
        [79.7, 0],
        [69.8, 0],
        [68.7, 0.7],
      ] as const
    ).flatMap(([z, k]): Vec3[] => [
      [-13.9 - k * 0.6, 10.7 - k * 0.8, z],
      [-13 - k * 0.6, 9.2 - k * 0.8, z],
      [-18 + k * 0.6, 6.8 + k * 0.4, z],
      [-17.2 + k * 0.6, 5.2 + k * 0.4, z],
    ]),
    { bevel: 0.3 },
  );
  part('lt-door', door);
  const skin = on(door, [-0.6, 0.8, 0]);
  part(
    'lt-door-rim',
    skin.put(rim(octagon(2.9, 4, 0.6), 0.45, -0.3, 0.4, 0.14), 0, 1.9),
  );
  part('lt-door-plate', skin.put(panel(2.6, 2.6, 0.3, 0.4), 0, -2.8));
  part('lt-frame-door-stay', box(-14.8, -12.6, 5.4, 9.4, 73.4, 76, 0.3));
}
