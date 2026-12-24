import type { AddPart, Vec3 } from '../mesh';

import { at, loft, sym, tile, X, Z } from '../sculpt';
import { beam, facePart, mx, zdrum } from '../shapes';
import { lathe } from '../solids';
import { armour } from './armour';

/** Height of the brow edge, dropping from the ears to the peak. */
const rim = (y: number): number => 83.55 + (16.4 - y) * 0.235;

// The crown section runs front to back. The middle band stays flat across X.
// [Y, half breadth, height at the edge, height at the crest]
type Row = readonly [number, number, number, number];
const SPLIT = 6.1;
const rear: readonly Row[] = [
  [-1.96, 2.36, 83.25, 85.3],
  [-0.58, 4.52, 83.25, 88.1],
  [1.96, 5.51, 83.64, 89.75],
  [4.35, 5.65, 83.91, 90.4],
  [SPLIT, 5.63, 84.01, 90.34],
];
const front: readonly Row[] = [
  [SPLIT, 5.63, rim(SPLIT), 90.34],
  [8.4, 5.42, rim(8.4), 89.74],
  [10.6, 4.8, rim(10.6), 88.68],
  [12.6, 3.72, rim(12.6), 87.36],
  [14.4, 2.36, rim(14.4), 85.96],
  [15.7, 1.22, rim(15.7), 84.8],
  [16.4, 0.5, rim(16.4), 84.02],
];

/** Points over some of the sections, standing `by` proud of them. */
function crown(rows: readonly Row[], by = 0): Vec3[] {
  return sym(
    rows.flatMap(([y, w, base, top]) => {
      const strip = Math.min(w * 0.76, 1.35);
      return Array.from({ length: 7 }, (_, i): Vec3 => {
        const a = (i * Math.PI) / 12;
        return [
          strip + (w + by - strip) * Math.cos(a),
          y,
          base + (top + by - base) * Math.sin(a),
        ];
      });
    }),
  );
}

export function helmet(part: AddPart): void {
  part('hd-frame-neck', zdrum([0, 5.4, 78.6], 4.25, 7.2, 16));
  part(
    'hd-jaw',
    armour(
      sym([
        [1.65, 13.24, 76.8],
        [4.5, 8, 77.4],
        [4, 1.2, 78.8],
        [1.45, 14.3, 79.2],
        [2.95, 13.24, 79.42],
        [5.15, 9.7, 80.2],
        [5, 2, 82.5],
      ]),
      { bevel: 0.17 },
    ),
  );
  // A socket under the jaw, where a head gun clears the windscreen.
  part(
    'hd-frame-chin',
    armour(
      sym([
        [2.3, 12.35, 74.9],
        [2.3, 9.4, 75.3],
        [2.55, 13.1, 76.9],
        [2.55, 9.4, 77.3],
      ]),
      { bevel: 0.2 },
    ),
  );
  part(
    'hd-glass-canopy',
    armour(
      sym([
        [1.3, 14.12, 79.3],
        [2.72, 13.1, 79.55],
        [4.95, 9.6, 80.2],
        [4.95, 5.2, 80.1],
        [1.15, 13.1, 84.6],
        [2.6, 12.1, 84.85],
        [4.92, 9.5, 85.35],
        [4.55, 8.6, 85.3],
        [4.3, 5.2, 84.9],
      ]),
      { bevel: 0.11 },
    ),
  );
  // One sill wraps the foot of the glass, from ear to ear.
  part(
    'hd-sill',
    armour(
      sym(
        [0, 0.42].flatMap((up): Vec3[] => [
          [1.4, 14.3, 79.28 + up],
          [2.88, 13.24, 79.5 + up],
          [5.12, 9.6, 80.22 + up],
          [5.05, 5.4, 80.3 + up],
        ]),
      ),
      { bevel: 0.1 },
    ),
  );
  part(
    'hd-forelight',
    facePart(
      [0, 15.62, 85.0],
      [0, 0.97, 0.24],
      lathe(
        [
          [0, -0.6],
          [0.57, -0.6],
          [0.57, 0.57],
          [0.48, 0.67],
          [0.37, 0.67],
          [0.34, 0.56],
          [0, 0.56],
        ],
        16,
      ),
    ),
  );
  const seams = {
    cuts: [X(-1.48), X(1.48)],
    gap: 0.2,
    depth: 0.28,
    bevel: 0.12,
  };
  part('hd-crown', armour(crown(rear), seams));
  part('hd-brow', armour(crown(front), seams));
  // The folded edge runs under the whole brow, ending in the peak.
  part(
    'hd-brow-edge',
    armour(
      sym(
        front.flatMap(([y, w, base]): Vec3[] => [
          [w + 0.16, y + 0.1, base - 0.22],
          [w + 0.16, y + 0.1, base + 0.3],
        ]),
      ),
      { bevel: 0.1 },
    ),
  );
  // Raised forehead plate, rounded off behind and narrowing to the peak.
  part(
    'hd-forehead',
    armour(crown(front.slice(3), 0.2), {
      keep: [
        at([0, 15.9, 84.1], [0, -1.1, -3.4]),
        ...[1, -1].flatMap((s) => [
          at([1.95 * s, 0, 0], [s, 0, 0]),
          at([1.95 * s, 13.6, 0], [0.8 * s, -0.6, 0]),
          at([1.95 * s, 14.3, 0], [0.92 * s, 0.4, 0]),
        ]),
      ],
      bevel: 0.14,
    }),
  );
  part(
    'hd-hatch',
    tile([0, 9.4, 89.24], [0, 0.42, 0.91], 1.7, 1.5, 0.22, 0.16),
  );
  part(
    'hd-nape',
    armour(
      loft([
        [78.3, -4.3, 4.3, 0.9, 8.5, 1.6],
        [83.8, -5, 5, -1.72, 8.8, 2.15],
        [87.7, -4, 4, -0.9, 8, 1.8],
      ]),
      { cuts: [Z(82.1)] },
    ),
  );
  for (const s of [1, -1] as const) {
    const side = mx(s);
    const name = s > 0 ? '-right' : '-left';
    const bar = (tag: string, a: Vec3, b: Vec3, width: number, depth = width) =>
      part(
        'hd-' + tag + name,
        beam(side(a), side(b), [width, depth], [width, depth], 0.09),
      );
    bar('post', [2.74, 13.06, 79.5], [2.62, 12.18, 84.7], 0.34, 0.46);
    bar('brace', [2.92, 12.28, 84.3], [5.06, 9.8, 80.6], 0.34, 0.5);
    const center = side([3.56, 5.93, 83.31]);
    const axis = side([1, 0, 0]);
    part(
      'hd-frame-bearing' + name,
      facePart(
        center,
        axis,
        lathe(
          [
            [0, 0],
            [4.41, 0],
            [4.54, 0.31],
            [4.54, 1.64],
            [4.32, 1.84],
            [0, 1.84],
          ],
          28,
        ),
      ),
    );
    const cup = lathe(
      [
        [0, 1.5],
        [4.09, 1.5],
        [4.28, 1.87],
        [4.28, 2.42],
        [3.97, 2.86],
        [3.58, 3.12],
        [2.54, 3.3],
        [0, 3.3],
      ],
      24,
    );
    part('hd-ear' + name, facePart(center, axis, cup));
    bar('ear-ridge', [6.76, 9.12, 84.53], [6.75, 2.97, 82.14], 0.49, 0.59);
    part(
      'hd-hinge' + name,
      facePart(
        side([5.54, 5.54, 87.31]),
        axis,
        lathe(
          [
            [0, 0],
            [0.96, 0],
            [0.96, 1.05],
            [0.82, 1.27],
            [0.58, 1.27],
            [0.53, 1.14],
            [0, 1.14],
          ],
          14,
        ),
      ),
    );
    for (const i of [0, 1]) {
      const y = 7.71 - 3.14 * i;
      const start = side([5.85, y, 86.04]);
      const axis = side([0, -0.65, 0.76]);
      part(
        'hd-aerial' + name + i,
        facePart(
          start,
          axis,
          lathe(
            [
              [0, -0.55],
              [1.03, -0.55],
              [1.03, 1.72],
              [0.88, 1.99],
              [0.76, 2],
              [0.73, 6.07 - i],
              [0.62, 6.23 - i],
              [0.52, 6.23 - i],
              [0.53, 7.66 - i],
              [0.57, 8.41 - i],
              [0.41, 8.64 - i],
              [0, 8.64 - i],
            ],
            12,
          ),
        ),
      );
    }
  }
}
