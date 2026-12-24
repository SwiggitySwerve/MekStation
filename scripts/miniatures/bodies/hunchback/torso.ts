import type { AddPart, Vec3 } from '../mesh';

import { beam, box, extrude, pairs, slab, xdrum } from '../shapes';
import { hull } from '../solids';
import {
  across,
  ARM_EDGE,
  CENTRE_EDGE,
  DECK,
  MID,
  SEAM,
  SHOULDER,
  WALL,
} from './layout';

const { front, rear, low, high, roof } = WALL;
const inner = CENTRE_EDGE + SEAM,
  outer = ARM_EDGE - SEAM;

export function torso(part: AddPart): void {
  const half = CENTRE_EDGE - SEAM;
  const face = 13,
    chin = 52.4,
    brow = 68,
    width = 8.8;
  const ring = (
    z: number,
    w: number,
    edge: number,
    y: number,
    back: number,
  ): Vec3[] =>
    [-1, 1].flatMap((s): Vec3[] => [
      [w * s, y, z],
      [edge * s, y - 4, z],
      [edge * s, back + 1.5, z],
      [(edge - 2) * s, back, z],
    ]);
  part(
    'chest',
    hull([
      ...ring(49.4, 6.5, 10, 9, -7),
      ...ring(chin, width, half, face - 0.4, rear),
      ...ring(brow, width, half, face - 0.4, rear),
      ...ring(DECK, 6.5, half - 1, 8, -8),
    ]),
  );
  for (const [name, a, b] of [
    ['upper', 60, brow],
    ['lower', chin, 59.5],
  ] as const)
    part('breastplate-' + name, box(-width, width, face - 2, face, a, b, 0.38));
  part('back-plate', box(-9, 9, rear - 1.6, rear + 0.6, chin, brow + 1.4, 0.7));
  const both = pairs(part);
  both('spine-rail', box(9.45, 11.45, rear - 1, rear + 2, chin + 1, brow, 0.5));
  // The short right collar is a closed bulkhead when the gun is lost.
  const rim = 10.9;
  part(
    'left-collar',
    across(
      [
        [-8, 69],
        [7, 69],
        [4, 77.5],
        [-7, 77.5],
      ],
      -half,
      -rim,
    ),
  );
  part(
    'hump-root',
    across(
      [
        [rear, 69],
        [6, 69],
        [5.4, 78],
        [-3, 84],
        [rear, 84],
      ],
      rim,
      half - 0.55,
    ),
  );
  part(
    'bulkhead',
    across(
      [
        [-7, 70],
        [4, 70],
        [3.6, 77],
        [-3.6, 82],
        [-7, 82],
      ],
      half - 1.5,
      half,
      0.4,
    ),
  );
  // Narrow mechanical joints run to the cut planes. Each half ends exactly
  // at the plane, so the wall detaches without a strip of the adjacent plate.
  both('thorax-joint', xdrum([CENTRE_EDGE - 0.8, 0, 61], 6, 1.6, 1, 12));
  both('wall-joint', xdrum([CENTRE_EDGE + 1, 0, 61], 5.4, 2, 1, 12));
  const flank = outer - 0.85;
  both(
    'wall',
    slab(
      [
        [49, inner, outer - 4.5, -6, 6.4],
        [low, inner, flank, rear + 0.6, front - 0.4],
        [high, inner, flank, rear, front - 0.4],
        [roof, inner, flank, -7, 6.5],
      ],
      0.72,
    ),
  );
  const step = 9.3,
    middle = (low + high) / 2;
  for (const i of [-1, 0, 1]) {
    const z = middle + i * step;
    both(
      'wall-plate-' + i,
      box(
        inner + 0.1,
        outer - 0.1,
        front - 2.3,
        front,
        z - step / 2 + 0.18,
        z + step / 2 - 0.18,
        0.35,
      ),
    );
  }
  both(
    'shoulder-socket',
    xdrum([ARM_EDGE - 1.3, 0, SHOULDER], 5.6, 2.6, 1, 12),
  );
  // Two deep slots between three armour bars on the left heat exchanger.
  const radiator = rear - 3.4;
  part(
    'radiator',
    box(-outer + 1.2, -inner - 1.2, radiator, rear + 0.8, 68, 80.4, 0.85),
  );
  for (const z of [69.7, 74.2, 78.7])
    part(
      'radiator-fin-' + z,
      box(
        -outer + 1.5,
        -inner - 1.5,
        radiator - 1.2,
        radiator + 1,
        z - 1.12,
        z + 1.12,
        0.32,
      ),
    );
}

export function howitzer(part: AddPart): void {
  const face = 17,
    back = 6,
    bottom = 82.6,
    top = 99.4,
    corner = 1.6;
  part(
    'cradle',
    across(
      [
        [-10, 80],
        [8, 80],
        [8, 97.4],
        [4, 98],
        [-10, 95.6],
      ],
      inner + 0.8,
      outer - 0.8,
    ),
  );
  part(
    'mantlet',
    extrude(
      [
        [inner, bottom + corner],
        [inner + corner, bottom],
        [outer - corner, bottom],
        [outer, bottom + corner],
        [outer, top - corner],
        [outer - corner, top],
        [inner + corner, top],
        [inner, top - corner],
      ],
      back,
      face - 0.4,
      0.22,
    ),
  );
  // Flat, flush shutter over the seat. A shallow reveal outlines the port.
  const gunZ = 89.3,
    halfHeight = 4.55,
    shutter = gunZ + halfHeight;
  part(
    'mantlet-door',
    box(
      MID - 5.4,
      MID + 5.4,
      face - 1.4,
      face,
      gunZ - halfHeight,
      shutter,
      0.36,
    ),
  );
  part(
    'mantlet-brow',
    box(
      inner + 0.7,
      outer - 0.7,
      face - 1.5,
      face,
      shutter + 0.42,
      top - 0.55,
      0.42,
    ),
  );
  part(
    'corbel',
    across(
      [
        [4, high + 0.2],
        [front - 0.4, high + 0.2],
        [face - 0.6, bottom + 1.2],
        [face - 0.6, bottom + 2.4],
        [4, bottom + 2.4],
      ],
      inner + 1.8,
      outer - 1.8,
    ),
  );
  part(
    'roof',
    across(
      [
        [-13.5, 93],
        [-13.5, 95],
        [-9, 97.6],
        [2, 100],
        [12.4, 100],
        [14, 99],
        [14, 98.6],
        [-8, 95],
      ],
      inner + 1.8,
      outer - 1.8,
    ),
  );
  const end = -20;
  part(
    'breech',
    across(
      [
        [-8, 81.5],
        [-17, 84],
        [end, 87],
        [end, 92],
        [-17.5, 94.4],
        [-8, 95.4],
      ],
      inner + 1,
      outer - 1,
      0.8,
    ),
  );
  part(
    'breech-door',
    box(inner + 3, outer - 3, end - 1.4, end + 0.9, 86.6, 92.4, 0.5),
  );
  part('feed-chute', beam([MID, -11, 74], [MID, -13.4, 85], [6, 4.4]));
  part(
    'magazine',
    box(inner + 1.2, outer - 1.2, rear - 5, rear + 0.6, 68, 77.6, 0.9),
  );
  part(
    'magazine-latch',
    box(MID - 2.8, MID + 2.8, rear - 6, rear - 4.1, 71, 74, 0.5),
  );
}
