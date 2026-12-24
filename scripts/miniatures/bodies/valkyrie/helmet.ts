import { type AddPart, type Vec3, add, mul, lerp } from '../mesh';
import { at, loft, plates, sym } from '../sculpt';
import { eachSide, facePart, mx } from '../shapes';
import { lathe, place } from '../solids';
import { armour } from './hardware';

/** Make a continuous rim from four overlapping rails with the pane set behind it. */
function windshield(
  part: AddPart,
  tag: string,
  corners: Vec3[],
  dir: Vec3,
): void {
  const centre = mul(corners.reduce(add), 0.25);
  const offset = (p: Vec3, k: number, d: number) =>
    add(lerp(centre, p, k), mul(dir, d));
  const face = (loop: Vec3[], height: number) =>
    plates(
      loop.flatMap((p) => [p, add(p, mul(dir, -height))]),
      { bevel: 0.075 },
    );
  part('glass' + tag, face(corners, 1.2));
  corners.forEach((a, i) => {
    const b = corners[(i + 1) % 4];
    part(
      'seal' + tag + '-' + i,
      face(
        [
          offset(a, 1.14, 0.18),
          offset(b, 1.14, 0.18),
          offset(b, 0.92, 0.18),
          offset(a, 0.92, 0.18),
        ],
        0.75,
      ),
    );
  });
}

export function helmet(put: AddPart): void {
  const part: AddPart = (name, m) =>
    put('hd-' + name, place(m, { at: [0, 3.8, 0], rot: [0, 0, -14.5] }));
  part(
    'shell',
    armour(
      [
        [86, -5, 5, -4, 4, 1.5],
        [90, -6.6, 6.6, -6.5, 6.2, 2.8],
        [94, -6.5, 6.5, -6, 6.7, 3],
        [96.7, -5.65, 5.65, -4.6, 5.85, 2.3],
        [98.3, -4, 4, -3, 3.3, 1.6],
      ],
      [at([0, -1, 95], [0, 1, -0.43])],
    ),
  );
  part(
    'crown',
    plates(
      sym([
        [3.25, 7.62, 94.82],
        [4.5, 6.22, 96.95],
        [3.45, 4.12, 98.5],
        [3, -2, 98.45],
        [3.1, -3, 97.6],
        [3.1, 6, 94.4],
      ]),
      { bevel: 0.17 },
    ),
  );
  const eye: Vec3 = [0.4, 6.52, 96.35];
  part(
    'frame-sensor',
    facePart(
      eye,
      [0, 1, 0.74],
      lathe(
        [
          [0, -0.8],
          [0.71, -0.8],
          [0.65, 0.22],
          [0.54, 0.33],
          [0.41, 0.33],
          [0.41, 0.21],
          [0, 0.21],
        ],
        16,
      ),
    ),
  );
  part(
    'jaw',
    plates(
      sym([
        [5.3, 3.5, 92],
        [3.65, 6.2, 92],
        [2.1, 8.8, 91.2],
        [1.63, 11.35, 88.42],
        [2.42, 11.45, 86.3],
        [2.2, 4, 86.3],
        [3.95, 3.5, 89],
      ]),
      {
        bevel: 0.19,
        cuts: [at([0, 10.7, 88], [0, 1, -0.72])],
        gap: 0.21,
        depth: 0.38,
      },
    ),
  );
  part(
    'bridge',
    plates(
      sym([
        [2.45, 8.65, 90.8],
        [3.38, 7.65, 94.65],
        [3.5, 6, 95.2],
        [3.8, 5, 91],
      ]),
      { bevel: 0.15 },
    ),
  );
  windshield(
    part,
    '',
    [
      [1.9, 8.96, 91.15],
      [2.93, 8.04, 94.26],
      [-2.93, 8.04, 94.26],
      [-1.9, 8.96, 91.15],
    ],
    [0, 1, 0.29],
  );
  eachSide((s, tag) => {
    const mirror = mx(s);
    windshield(
      part,
      tag,
      (
        [
          [4.02, 6.83, 91.94],
          [3.74, 7.12, 93.86],
          [6.03, 5.1, 94.65],
          [6.19, 4.91, 92.52],
        ] as Vec3[]
      ).map(mirror),
      [0.65 * s, 0.76, 0.04],
    );
    part(
      'frame-sight' + tag,
      plates(
        (
          [
            [3, 8.15, 93.45],
            [3.86, 7.48, 92.25],
            [3.32, 7.93, 90.62],
            [2.68, 8.47, 91.38],
            [2.9, 6, 91.5],
            [3.1, 6.3, 92.2],
          ] as Vec3[]
        ).map(mirror),
        { bevel: 0.13 },
      ),
    );
    part(
      'cheek' + tag,
      plates(
        (
          [
            [3.76, 7.11, 91.65],
            [6.25, 4.7, 92.1],
            [6.22, 3.15, 90.91],
            [2.8, 7.7, 87.3],
            [2.5, 8.23, 88.35],
            [4.4, 4.3, 89],
          ] as Vec3[]
        ).map(mirror),
        { bevel: 0.17 },
      ),
    );
    part(
      'frame-hinge' + tag,
      facePart(
        [s * 5.45, 0, 92.2],
        [s, 0, 0],
        lathe(
          [
            [0, 0],
            [4, 0],
            [4, 1.38],
            [3.7, 1.6],
            [0, 1.6],
          ],
          20,
        ),
      ),
    );
    part(
      'ear' + tag,
      facePart(
        [s * 6.64, 0, 92.2],
        [s, 0, 0],
        lathe(
          [
            [0, 0],
            [3.72, 0],
            [3.83, 0.43],
            [3.83, 0.85],
            [3.49, 1.32],
            [2.86, 1.32],
            [2.58, 1.18],
            [2.43, 1.36],
            [0, 1.38],
          ],
          24,
        ),
      ),
    );
    part(
      'fin' + tag,
      plates(
        loft([
          [92, 5.6, 6.8, -3, 0, 0.19],
          [98.5, 5.6, 6.8, -10.3, -5.9, 0.19],
          [100, 5.6, 6.8, -9.2, -7.9, 0.17],
        ]).map(mirror),
        {
          bevel: 0.14,
          cuts: [at([0, -4.7, 95], [0, -1, 1])],
          gap: 0.2,
          depth: 0.28,
        },
      ),
    );
  });
}
