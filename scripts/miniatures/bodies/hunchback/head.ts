import type { AddPart, Point2, Vec3 } from '../mesh';

import { plates, tile } from '../sculpt';
import { box, extrude, facePart, ring, zdrum } from '../shapes';
import { drum } from '../solids';
import { facet, panel, rim, shell, shrink } from './forms';

const SILL: Vec3 = [5.1, 15.8, 86.4];
const BROW: Vec3 = [3.9, 13.7, 94.7];
/** Rear corners of a side pane. The cannon housing shortens the right one. */
const REAR: Record<'right' | 'left', [Vec3, Vec3]> = {
  right: [
    [6.6, 12, 86.8],
    [5.206, 10.6, 94.7],
  ],
  left: [
    [8.1, 8.2, 87.2],
    [6.638, 7.2, 94.7],
  ],
};
const flip = ([x, y, z]: Vec3): Vec3 => [-x, y, z];

/** Extent of a convex outline at one height. */
function across(outline: readonly Point2[], z: number): Point2 {
  const xs = outline.flatMap((p, i) => {
    const q = outline[(i + 1) % outline.length];
    if (p[1] - z > 0 === q[1] - z > 0) return [];
    return [p[0] + ((q[0] - p[0]) * (z - p[1])) / (q[1] - p[1])];
  });
  return [Math.min(...xs), Math.max(...xs)];
}

/** Three-sided cab: a front pane that leans back between two swept ones. */
export function head(part: AddPart): void {
  part(
    'ct-frame-neck',
    shell([
      [83, -5.8, 6.2, -6, 10.6, 2],
      [87.4, -5.8, 5.6, -6, 11, 2],
    ]),
  );
  const [lowRight, highRight] = REAR.right;
  const [lowLeft, highLeft] = REAR.left.map(flip);
  part(
    'hd-cab',
    plates(
      [
        SILL,
        BROW,
        flip(SILL),
        flip(BROW),
        lowRight,
        highRight,
        lowLeft,
        highLeft,
        [4.3, 14.4, 84.8],
        [-4.3, 14.4, 84.8],
        [6.2, 9, 85.2],
        [-7, 8, 85.2],
        [6.4, -8.4, 86],
        [-7.2, -8.4, 86],
        [5.6, -8, 93.4],
        [-6, -8, 93.4],
        [3.4, 9.2, 95.5],
        [-3.6, 9.2, 95.5],
        [3.6, -5.6, 95.5],
        [-4, -5.6, 95.5],
      ],
      { bevel: 0.3 },
    ),
  );
  const panes: [string, Vec3[], Vec3, number][] = [
    ['front', [flip(SILL), SILL, BROW, flip(BROW)], [0, 1, 0], 5],
    ['right', [SILL, lowRight, highRight, BROW], [1, 0.4, 0], 4],
    ['left', [flip(SILL), lowLeft, highLeft, flip(BROW)], [-1, 0.4, 0], 4],
  ];
  for (const [name, corners, outside, count] of panes) {
    const { outline, set } = facet(corners, outside);
    const edge = 1.02;
    part('hd-window-' + name, set(rim(shrink(outline, 0.05), edge, -0.7, 0.8)));
    // The glass stops short of its frame and lies behind the slats.
    const glass = shrink(outline, edge + 0.13);
    part('hd-glass-' + name, set(extrude(glass, -0.6, 0.08, 0.04)));
    const inner = shrink(outline, edge);
    const z0 = Math.max(...inner.slice(0, 2).map((p) => p[1]));
    const z1 = Math.min(...inner.slice(2).map((p) => p[1]));
    for (let i = 0; i < count; i++) {
      const z = z0 + ((z1 - z0) * (i + 0.8)) / (count + 0.6);
      const [x0, x1] = across(inner, z);
      part(
        `hd-slat-${name}-${i}`,
        set(box(x0 - 0.35, x1 + 0.35, 0.26, 0.66, z - 0.26, z + 0.26, 0.1)),
      );
    }
  }
  part('ct-cab-sill', box(-3.9, 3.9, 10, 15, 83.4, 85.5, 0.35));
  // Roof: escape hatch with its boss, and two rails toward the rear.
  part('hd-hatch', panel([0, 1.6, 95.5], [0, 0, 1], [5.4, 8.4], 0.6, 1.5));
  part('hd-hatch-boss', zdrum([0, 2.2, 96.2], 1.7, 1.1, 14));
  part('hd-frame-hatch', box(-1.5, 1.5, -2, -1.1, 95.6, 96.35, 0.15));
  for (const [i, x] of [4.6, -4.9].entries())
    part('hd-rail-' + i, box(x - 0.65, x + 0.65, -7.4, 3.6, 93.4, 96, 0.35));
  part('hd-rear', panel([0, -8.2, 89.6], [0, -1, 0.04], [8.4, 5.2], 0.6, 1.2));
  // The scope grows out of the left roof edge and is backed by an upright ear.
  part(
    'hd-scope',
    shell(
      [
        [89.8, -8.4, -4.6, -5.6, 1, 1],
        [93.6, -10.6, -4.6, -6.4, 4.4, 0.6],
        [98.9, -10.6, -4.6, -6.4, 4.4, 0.6],
        [99.7, -9.9, -5.3, -5.6, 3.7, 0.6],
      ],
      { bevel: 0.32 },
    ),
  );
  const eye: Vec3 = [-7.6, 4.4, 96.4];
  part(
    'hd-scope-rim',
    facePart(eye, [0, 1, 0], ring(1.25, 1.95, 0.75, 0.18, 16)),
  );
  part(
    'hd-frame-scope',
    facePart([eye[0], 4, eye[2]], [0, 1, 0], drum(1.25, 0.75, 16)),
  );
  part(
    'hd-scope-band',
    shell(
      [
        [93.2, -10.9, -4.4, -3.4, -1.2, 0.5],
        [99.2, -10.9, -4.4, -3.4, -1.2, 0.5],
        [99.95, -10.1, -5.1, -3.1, -1.5, 0.5],
      ],
      { bevel: 0.22 },
    ),
  );
  part(
    'hd-ear-plate',
    shell(
      [
        [90.6, -12, -10.1, -6.6, 0.6, 0.6],
        [92.6, -12.2, -10.1, -8, 2.6, 0.6],
        [98, -12, -10.1, -8, 2.2, 0.6],
        [99.6, -11.7, -10.2, -6.4, 0.6, 0.6],
      ],
      { bevel: 0.3 },
    ),
  );
  part('hd-ear-latch', tile([-12.1, -3, 95], [-1, 0, 0], 4.6, 3, 0.4, 0.3));
}
