import type { AddPart, Vec3 } from '../mesh';

import { at, plates, sym, tile, vent, X } from '../sculpt';
import { box, extrude, facePart, type Side, zdrum } from '../shapes';
import { bolt, octagon, on, panel, rim, shell, wing } from './forms';

/** Broad flat-faced chest that tapers to the waist. */
export function torso(part: AddPart): void {
  part(
    'ct-frame-core',
    shell([
      [58.6, -8, 8, -5, 6, 2],
      [66, -10.4, 10.4, -7, 8, 2],
      [80.5, -11.4, 11.4, -7.4, 5, 2],
    ]),
  );
  part('ct-frame-waist', zdrum([0, 0.6, 57.6], 6.4, 6, 20));
  part('ct-frame-waist-ring', zdrum([0, 0.6, 58], 7, 1.1, 20));
  const chest = plates(
    sym([
      [5.4, 7.2, 82.6],
      [5.6, 2, 82.6],
      [5.9, 11.4, 79.4],
      [6, 2, 79],
      [6.7, 12.1, 68.2],
      [6.5, 11, 66.4],
      [6.6, 2, 66.6],
    ]),
    {
      cuts: [X(0), at([0, 11, 78.9], [0, -0.35, 1])],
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
      [2.05, 11.96, 71.1],
      [0, 1, 0.062],
      extrude(
        [
          [-1.55, -3],
          [1.55, -3],
          [1.55, 2.3],
          [0.9, 3.1],
          [-0.9, 3.1],
          [-1.55, 2.3],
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
        [6.1, 10.9, 64.6],
        [5.5, 9.4, 59.6],
        [4.9, 8, 58.2],
        [5.4, 2, 58.4],
      ]),
      { cuts: [X(0)], gap: 0.32, depth: 0.5, bevel: 0.34 },
    ),
  );
  part(
    'ct-belly-panel',
    facePart([-2.9, 10.15, 62.3], [0, 1, -0.3], panel(2, 2.7, 0.35, 0.3)),
  );
  part(
    'ct-collar',
    plates(
      sym([
        [6.4, 9.2, 80.8],
        [6, 5, 82.8],
        [10.8, 2, 82.8],
        [11.6, -7, 82.6],
        [12, 2.6, 80.6],
        [12, -7.4, 80],
        [6, -8.4, 82.6],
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
      [6, 9.6, 66.9],
      [12.8, 6.4, 66.9],
      [13.4, -5.8, 66.9],
      [5, 6.2, 58.8],
      [8.4, 4.6, 58.8],
      [8.8, -4.6, 58.8],
      [5, -5, 58.8],
      [5, -6.4, 66.8],
    ],
    0.34,
  );
  part(n + 'flank', slope);
  const face = on(slope, [s * 0.4, 1, -0.3]);
  part(n + 'frame-vent', face.put(panel(4.3, 4, 0.14, 0.5), s * 0.5, 0.7));
  part(
    n + 'vent',
    face.put(vent([0, 0, 0], [0, 1, 0], 3.7, 3.5, 4), s * 0.5, 0.7),
  );
  part(
    n + 'flank-lug',
    wing(s, [
      [10.4, 1.6, 65.8],
      [13.7, 1.6, 65.8],
      [10.4, -2.4, 65.8],
      [13.7, -2.4, 65.8],
      [8.6, 1.2, 60.4],
      [11.2, 1.2, 60.9],
      [8.6, -2, 60.4],
      [11.2, -2, 60.9],
    ]),
  );
  const [a, b] = s > 0 ? [9.4, 14.2] : [-14.2, -9.4];
  part(
    n + 'collar-block',
    shell(
      [
        [81.4, a, b, -5, 2.4, 0.9],
        [84.6, a + 0.5, b - 0.5, -4.4, 1.4, 0.9],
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
      [6.1, 7.6, 82.4],
      [12.2, 4.2, 82.2],
      [13, -7.4, 81.8],
      [6.1, 11.2, 79.5],
      [13.4, 7.5, 79.3],
      [14.5, 5.2, 79],
      [14.6, -7.4, 79],
      [6.8, 11.4, 68],
      [13.6, 7.9, 68.6],
      [14.7, 5.4, 69.4],
      [14.6, -7.2, 69.4],
      [6.8, 9.8, 66.3],
      [12.7, 6.4, 66.4],
      [13.2, -6.4, 66.4],
      [6, -7.4, 82],
      [6, -7.4, 66.6],
    ],
    0.36,
    [at([10, 9, 78.9], [0, -0.35, 1]), at([0, 3.4, 0], [0, 1, 0])],
  );
  part('rt-chest', chest);
  part(
    'rt-chest-catch',
    tile([9.4, 7.6, 81.2], [0.25, 0.9, 0.8], 1.6, 1, 0.4, 0.2),
  );
}

/** Left breast: a framed hatch that a launcher can take, its door open. */
function left(part: AddPart): void {
  const chest = wing(
    -1,
    [
      [6.1, 7.6, 82.4],
      [12.2, 5.4, 82.2],
      [13, -7.4, 81.8],
      [6.2, 11.2, 79.6],
      [13.5, 10, 79.4],
      [14.6, 7, 79],
      [14.6, -7.4, 79],
      [6.8, 11.5, 68],
      [13.7, 10.3, 68.4],
      [14.8, 7.2, 69],
      [14.6, -7.2, 69.4],
      [6.8, 9.8, 66.3],
      [12.7, 7.4, 66.4],
      [13.2, -6.4, 66.4],
      [6, -7.4, 82],
      [6, -7.4, 66.6],
    ],
    0.36,
    [at([10, 9, 78.9], [0, -0.35, 1]), at([0, 3.4, 0], [0, 1, 0])],
  );
  part('lt-chest', chest);
  const hatch = on(chest, [-0.15, 1, 0]);
  const outline = octagon(6.9, 9.7, 1.7);
  part('lt-hatch-rim', hatch.put(rim(outline, 0.62, -0.5, 0.45, 0.16)));
  part('lt-hatch', hatch.put(extrude(octagon(5.3, 8.1, 1.3), -0.5, 0.2, 0.12)));
  for (const [i, [x, z]] of [
    [-2, 3.1],
    [2, 3.1],
    [2, -3.1],
    [-2, -3.1],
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
        [79.4, 0.7],
        [78.3, 0],
        [69.6, 0],
        [68.5, 0.7],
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
    skin.put(rim(octagon(2.9, 3.6, 0.6), 0.45, -0.3, 0.4, 0.14), 0, 1.5),
  );
  part('lt-door-plate', skin.put(panel(2.6, 2.4, 0.3, 0.4), 0, -2.7));
  part('lt-frame-door-stay', box(-14.8, -12.6, 5.4, 9.4, 72.6, 75.2, 0.3));
}
