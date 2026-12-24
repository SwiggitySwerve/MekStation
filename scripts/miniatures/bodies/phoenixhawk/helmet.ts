import type { AddPart, Vec3 } from '../mesh';

import { loft, sym, X, Z } from '../sculpt';
import { beam, facePart, mx, zdrum } from '../shapes';
import { lathe } from '../solids';
import { armour } from './armour';

// The crown section runs front to back. The middle band stays flat across X.
// [Y, half breadth, height at the canopy, height at the crest]
const profile = [
  [-1.96, 2.36, 83.25, 85.3],
  [-0.58, 4.52, 83.25, 88.1],
  [1.96, 5.51, 83.64, 89.75],
  [4.35, 5.65, 83.91, 90.4],
  [6.84, 5.58, 84.01, 90.23],
  [9.53, 5.14, 84.27, 89.18],
  [11.69, 4.36, 83.95, 87.58],
  [13.25, 3.13, 83.69, 85.76],
  [14.23, 1.93, 83.53, 84.08],
];

function crown(): Vec3[] {
  return sym(
    profile.flatMap(([y, w, base, top]) => {
      const strip = Math.min(w * 0.76, 1.35);
      return Array.from({ length: 7 }, (_, i): Vec3 => {
        const a = (i * Math.PI) / 12;
        return [
          strip + (w - strip) * Math.cos(a),
          y,
          base + (top - base) * Math.sin(a),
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
        [1.9, 14.15, 79.55],
        [5.15, 10.2, 80.53],
        [5, 2, 82.5],
      ]),
      { bevel: 0.17 },
    ),
  );
  part(
    'hd-glass-canopy',
    armour(
      sym([
        [1.82, 13.88, 79.27],
        [4.83, 10.4, 80.15],
        [4.9, 5.2, 80],
        [1.78, 14.05, 83.6],
        [5.2, 10.6, 84.55],
        [5, 4.2, 85.3],
      ]),
      { bevel: 0.11 },
    ),
  );
  part(
    'hd-forelight',
    facePart(
      [0, 13.52, 84.99],
      [0, 0.89, 0.45],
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
  const dome = crown();
  part(
    'hd-crown',
    armour(dome, {
      cuts: [X(-1.48), X(1.48)],
      gap: 0.2,
      depth: 0.28,
      bevel: 0.12,
    }),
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
    bar('post', [1.83, 13.89, 79.37], [1.8, 14.02, 83.94], 0.46, 0.64);
    bar('brace', [2.02, 13.72, 83.6], [4.95, 10.29, 80.59], 0.48, 0.61);
    bar('sill', [1.72, 13.96, 79.5], [5.04, 10.28, 80.55], 0.38, 0.47);
    bar('jamb', [4.93, 10.27, 80.35], [5.18, 10.33, 84.82], 0.54, 0.68);
    bar('visor-edge', [1.65, 14.19, 83.5], [5.38, 10.67, 84.4], 0.45, 0.58);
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
