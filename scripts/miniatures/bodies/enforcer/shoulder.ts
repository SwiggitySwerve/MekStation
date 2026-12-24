import type { AddPart, Point2 } from '../mesh';

import { box, facePart, ring, type Side, xdrum } from '../shapes';
import { drum } from '../solids';
import { span } from './chest';
import { band } from './forms';

/** Middle of the shoulder joint in the side view. */
export const HUB: Point2 = [1, 80.4];

/** Point around the joint; 0 degrees is ahead, 90 is up. */
const around = (r: number, deg: number): Point2 => [
  HUB[0] + r * Math.cos((deg * Math.PI) / 180),
  HUB[1] + r * Math.sin((deg * Math.PI) / 180),
];

/** Rounded guard of bent plates over a round joint, open below. */
export function shoulder(part: AddPart, s: Side): void {
  part('shoulder', xdrum([23.8 * s, ...HUB], 6.6, 7.6, s, 24));
  const bends: [number, number][][] = [
    [
      [-44, 9.2],
      [-16, 9.5],
      [13, 9.7],
    ],
    [
      [15, 9.7],
      [44, 9.8],
    ],
    [
      [46, 9.8],
      [72, 9.6],
      [98, 9.4],
    ],
    [
      [100, 9.4],
      [128, 9.4],
    ],
    [
      [130, 9.4],
      [158, 9.2],
      [186, 8.9],
    ],
    [
      [188, 8.9],
      [218, 8.4],
    ],
  ];
  bends.forEach((plate, i) =>
    part(
      `guard-${i}`,
      band(
        ...span(s, 19.6, 29),
        plate.map(([deg, r]) => around(r, deg)),
        HUB,
        { thick: 3.6, crown: 1.7, edge: 2.4 },
      ),
    ),
  );
  // Ribs across the top plate.
  const ribs = [54, 64, 80, 90].flatMap((deg) => {
    const [y, z] = around(9.55, deg);
    const rad = (deg * Math.PI) / 180;
    return facePart(
      [24.3 * s, y, z],
      [0, Math.cos(rad), Math.sin(rad)],
      box(-2.3, 2.3, -0.8, 0.45, -0.45, 0.45, 0.15),
    );
  });
  part('guard-ribs', ribs);
  // Outer face of the joint: dark disc, armour ring and cap.
  const out = (m: ReturnType<typeof ring>, x: number) =>
    facePart([x * s, ...HUB], [s, 0, 0], m);
  part('frame-disc', out(drum(5.7, 2.2, 28), 26.4));
  part('disc-ring', out(ring(3.7, 5, 0.9, 0.25, 28), 28));
  part('hub', out(drum(2.1, 1.7, 20), 28));
}
