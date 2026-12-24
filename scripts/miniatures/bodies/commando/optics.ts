import type { AddPart, Vec3 } from '../mesh';

import { loft, plates } from '../sculpt';
import { lathe, place } from '../solids';
import { around, rad } from './helmet';

const lampBody = (r: number, len: number) =>
  lathe(
    [
      [0, 0],
      [r * 0.72, 0],
      [r * 0.86, 0.6],
      [r * 0.86, len * 0.5],
      [r, len * 0.54],
      [r, len - 0.35],
      [r - 0.3, len],
      [r * 0.7, len],
      [r * 0.66, len - 0.7],
      [0, len - 0.7],
    ],
    18,
  );
const lens = (r: number) =>
  lathe(
    [
      [0, 0],
      [r, 0],
      [r * 0.8, 0.4],
      [r * 0.45, 0.62],
      [0, 0.7],
    ],
    18,
  );

// The left temple replaces the outer pane. A tapered socket wraps around
// the ear end of the barrel, leaving the inner jamb clear.
function goggle(part: AddPart): void {
  const x = -6.72;
  const z = 87.64;
  const seat = (y: number): Vec3 => [x, y, z];
  const socket = (cx: number, y: number, rx: number, rz: number): Vec3[] =>
    around(12).map((a) => [
      cx + rx * Math.cos(a * rad),
      y,
      z + rz * Math.sin(a * rad),
    ]);
  part(
    'hd-goggle-housing',
    plates(
      [
        ...socket(-7.28, 0.4, 1.15, 0.95),
        ...socket(-7.12, 1.7, 1.43, 1.18),
        ...socket(-6.95, 3.25, 1.57, 1.46),
        ...socket(x, 4.88, 1.51, 1.56),
      ],
      { bevel: 0.18 },
    ),
  );
  part(
    'hd-frame-goggle',
    place(
      lathe(
        [
          [0, 0],
          [1.38, 0],
          [1.38, 3.08],
          [1.52, 3.16],
          [1.52, 3.5],
          [1.38, 3.66],
          [1.13, 3.66],
          [1.04, 3.57],
          [1.04, 3.1],
          [0, 3.1],
        ],
        24,
      ),
      { at: seat(3.94) },
    ),
  );
  part(
    'hd-goggle-ring',
    place(
      lathe(
        [
          [0, 0],
          [1.48, 0],
          [1.62, 0.1],
          [1.62, 0.32],
          [1.48, 0.45],
          [0, 0.45],
        ],
        24,
      ),
      { at: seat(4.65) },
    ),
  );
  part('hd-glass-goggle', place(lens(1.01), { at: seat(6.87) }));
}

export function optics(part: AddPart): void {
  goggle(part);
  // Camera on the front RIGHT corner of the forehead (+X).
  part(
    'hd-camera',
    plates(
      loft([
        [91.1, 6, 8.9, -0.8, 5.7, 0.4],
        [95.2, 5.9, 8.7, 0.2, 5.9, 0.4],
      ]),
      { bevel: 0.4 },
    ),
  );
  part('hd-frame-camera', place(lampBody(1.3, 2.6), { at: [7.4, 4.8, 93.6] }));
  part('hd-glass-camera', place(lens(0.88), { at: [7.4, 6.62, 93.6] }));
}
