/** A broad yoke above two square columns, with separate toe and heel plates. */
import type { AddPart, Vec3 } from '../mesh';

import { beam, box, extrude, pairs, slab, xdrum, zdrum } from '../shapes';
import { WAIST } from './layout';

const HIP: Vec3 = [13, 0, 43.4];
const KNEE: Vec3 = [17.8, 2.6, 27];
const ANKLE: Vec3 = [19.8, -0.5, 9];

function pelvis(part: AddPart): void {
  part(
    'pelvis',
    slab(
      [
        [38.8, -6.4, 6.4, -6, 6.6],
        [43.2, -8.6, 8.6, -8, 8.4],
        [WAIST - 1.6, -8.6, 8.6, -8, 8.4],
      ],
      1.6,
    ),
  );
  part(
    'hip-yoke',
    slab(
      [
        [45.4, -14.4, 14.4, -6.6, 7],
        [47, -16, 16, -8, 8.2],
        [WAIST - 1.8, -14, 14, -7, 7.4],
      ],
      1.5,
    ),
  );
  part('waist-rim', zdrum([0, 0, WAIST - 1.4], 13.6, 2.8, 12));
  part(
    'tabard',
    slab(
      [
        [37.4, -4.4, 4.4, 6, 9],
        [43.4, -7, 7, 6, 11],
        [49.4, -7.4, 7.4, 6.4, 10.8],
      ],
      0.75,
    ),
  );
  part(
    'rear-apron',
    slab(
      [
        [38, -4.4, 4.4, -8.4, -5.6],
        [48.8, -7.4, 7.4, -10.4, -6],
      ],
      0.8,
    ),
  );
}

function upper(pair: AddPart): void {
  pair('hip', xdrum(HIP, 4.8, 10, 1, 12));
  // Keep the strut and the deep back of the thigh below the hip
  // selector by centre, so both leave with the leg.
  pair('femur', beam([HIP[0], HIP[1], HIP[2] - 2.2], KNEE, [7, 8]));
  pair(
    'thigh',
    slab(
      [
        [26.8, 11.8, 24.4, -5, 6],
        [30, 9.2, 27.4, -8.8, 9.8],
        [41, 9.2, 27.4, -8.8, 9.8],
        [HIP[2] - 0.1, 10, 25.6, -7.4, 8.2],
      ],
      1.6,
    ),
  );
  pair(
    'thigh-plate',
    extrude(
      [
        [11.6, 31.6],
        [24.2, 31.6],
        [25.4, 41.4],
        [10.4, 41.4],
      ],
      7,
      11.6,
      0.55,
    ),
  );
  pair('knee', xdrum(KNEE, 5.6, 19, 1, 12));
  pair(
    'knee-guard',
    extrude(
      [
        [10.8, 25.4],
        [13.6, 22.8],
        [22.4, 22.8],
        [25.2, 25.4],
        [25.2, 30.8],
        [10.8, 30.8],
      ],
      6,
      14.2,
      1.1,
    ),
  );
}

function lower(pair: AddPart): void {
  const x = ANKLE[0];
  const outside = x + 10.8;
  pair(
    'greave',
    slab(
      [
        [10, x - 9, x + 9, -9, 9.4],
        [12, x - 10.4, outside, -10.8, 11],
        [24.6, x - 10.4, outside, -10.8, 11],
        [27.6, x - 8, x + 8, -7.4, 8],
      ],
      1.75,
    ),
  );
  pair(
    'knee-wing',
    slab(
      [
        [17.6, outside - 2, outside + 1, -4, 6],
        [21, outside - 2, outside + 1.4, -7, 8],
        [29, outside - 4, outside + 1.4, -7, 7],
        [31.6, outside - 4, outside + 0.6, -4, 4],
      ],
      0.8,
    ),
  );
  pair(
    'shin-plate',
    extrude(
      [
        [x - 7.2, 11],
        [x + 7.2, 11],
        [x + 8.2, 22.2],
        [x - 8.2, 22.2],
      ],
      8.4,
      13,
      0.8,
    ),
  );
  pair(
    'calf-pack',
    slab(
      [
        [13, x - 6.6, x + 6.6, -9.6, -8],
        [15.4, x - 6.6, x + 6.6, -13.4, -8],
        [23, x - 6.6, x + 6.6, -13.4, -8],
        [25.4, x - 6.6, x + 6.6, -9.6, -8],
      ],
      0.6,
    ),
  );
  for (const z of [16, 20])
    pair(
      'calf-vent-' + z,
      box(x - 4.8, x + 4.8, -14.4, -12.6, z, z + 2.2, 0.4),
    );
  pair('ankle', xdrum(ANKLE, 4.4, 16, 1, 12));
  pair(
    'foot',
    slab(
      [
        [0, x - 11.4, x + 11.4, -12, 10],
        [3.4, x - 11.4, x + 11.4, -12, 10],
        [8, x - 8.4, x + 8.4, -7.4, 7],
      ],
      2.4,
    ),
  );
  for (const offset of [-6.5, 6.5]) {
    const mid = x + offset;
    pair(
      'toe-' + offset,
      slab(
        [
          [0, mid - 5.8, mid + 5.8, 6, 19.6],
          [3, mid - 5.8, mid + 5.8, 6, 19.6],
          [7, mid - 5.4, mid + 5.4, 6, 13],
        ],
        0.9,
      ),
    );
  }
  pair(
    'heel',
    slab(
      [
        [0, x - 7.6, x + 7.6, -16.6, -9],
        [2.8, x - 7.6, x + 7.6, -16.6, -9],
        [6.6, x - 7, x + 7, -12, -9],
      ],
      1,
    ),
  );
}

export function legs(part: AddPart): void {
  pelvis(part);
  const pair = pairs(part);
  upper(pair);
  lower(pair);
}
