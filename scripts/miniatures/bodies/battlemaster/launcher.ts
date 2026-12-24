import type { AddPart, Point2, Vec3 } from '../mesh';

import { plates, tile, vent, Y, Z } from '../sculpt';
import { facePart, ring } from '../shapes';
import { framed, oct, panel, plate, rim } from './trim';

const MID: Vec3 = [-10.4, 0, 87.8];

/** The box over the LEFT shoulder. Its mouth is a hatch in a deep frame; the
 * middle leaf is flat and takes a launcher. */
export function launcher(part: AddPart): void {
  const outline = (w: number, h: number, c: number): Point2[] =>
    oct(w, h, c).map(([x, z]): Point2 => [x + MID[0], z + MID[2]]);
  const shell = (w: number, h: number, y0: number, y1: number): Vec3[] =>
    outline(w, h, 2.2).flatMap(([x, z]): Vec3[] => [
      [x, y0, z],
      [x, y1, z],
    ]);
  part(
    'lt-rack',
    plates(shell(9.4, 13, -9.6, 5.4), {
      cuts: [Y(-5.4)],
      gap: 0.3,
      bevel: 0.4,
    }),
  );
  part('lt-rack-rim', rim(outline(10, 13.2, 2.3), 4.4, 7.8, 0.95, 0.25));
  const leaf = (h: number, z: number, t: number, c: number) =>
    facePart([MID[0], 6.3, z], [0, 1, 0], plate(oct(7.7, h, c), -1.4, t));
  part('lt-hatch-upper', leaf(2.9, 91.85, 0.3, 0.9));
  part('lt-hatch-middle', leaf(4.7, 87.8, 0.5, 0.3));
  part('lt-hatch-lower', leaf(2.9, 83.75, 0.3, 0.9));
  for (const [i, x] of [-13, -7.8].entries()) {
    part(
      `lt-hatch-hinge-${i + 1}`,
      tile([x, 6.6, 91.8], [0, 1, 0], 1, 1.7, 0.3, 0.2),
    );
    part(
      `lt-hatch-hinge-${i + 3}`,
      tile([x, 6.6, 83.8], [0, 1, 0], 1, 1.7, 0.3, 0.2),
    );
  }
  // Outer wall: a stepped door, and cooling slits behind it.
  const outer: Vec3 = [-15.1, 0, 87.6];
  part(
    'lt-rack-door',
    panel([outer[0], 0.2, 87.4], [-1, 0, 0], oct(7, 6, 1), { t: 0.45 }),
  );
  part(
    'lt-rack-latch',
    tile([outer[0], 2.7, 87.6], [-1, 0, 0], 1.6, 1.8, 0.9, 0.3),
  );
  part(
    'lt-frame-slits',
    tile([outer[0], -7.5, 89.4], [-1, 0, 0], 3, 4.4, 0.06, 0.15),
  );
  part(
    'lt-slits',
    vent([outer[0], -7.5, 89.4], [-1, 0, 0], 4.2, 2.8, 4, [0, 1, 0]),
  );
  part(
    'lt-rack-lid',
    panel([MID[0], -1, 94.3], [0, 0, 1], oct(4, 8, 0.8), { t: 0.3 }),
  );
  // Rear wall: three blast ports under a panel.
  part(
    'lt-rack-back',
    framed([MID[0], -9.6, 90.4], [0, -1, 0], oct(5.6, 4.6, 0.8), {
      width: 0.45,
    }),
  );
  for (const [i, [dx, dz]] of [
    [-2.2, 84.6],
    [0, 86],
    [2.2, 84.6],
  ].entries()) {
    part(
      `lt-port-${i + 1}`,
      facePart(
        [MID[0] + dx, -9.3, dz],
        [0, -1, 0],
        ring(0.7, 1.15, 0.9, 0.15, 16),
      ),
    );
    part(
      `lt-frame-port-${i + 1}`,
      tile([MID[0] + dx, -9.6, dz], [0, -1, 0], 1.2, 1.2, 0.05, 0.3),
    );
  }
  part(
    'lt-rack-foot',
    plates(
      [
        [-6.8, 2.6, 82],
        [-14, 2.6, 82],
        [-6.8, -8, 82],
        [-14, -8, 82],
        [-6.4, 2.8, 79],
        [-14.4, 2.8, 79],
        [-6.4, -9, 79],
        [-14.4, -9, 79],
      ],
      { cuts: [Z(80.9)], gap: 0.25, bevel: 0.3 },
    ),
  );
}
