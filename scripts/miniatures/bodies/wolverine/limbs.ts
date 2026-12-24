import type { AddPart } from '../mesh';

import { box, extrude, pairs, slab, xdrum, zdrum } from '../shapes';
import { HIP } from './print';

export function legs(part: AddPart): void {
  const pair = pairs(part);
  const kneeFace = 15.5;
  const shinFace = 12;
  pair('hip', zdrum([10, 0, HIP], 5.3, 4, 12));
  pair('knee-hub', xdrum([16, 1, 32], 4.2, 5, 1, 12));
  pair(
    'greave',
    slab(
      [
        [11, 5, 15.5, 3, shinFace],
        [17, 4, 16.5, 3, shinFace],
        [24, 5, 15.5, 3, shinFace],
        [26, 7, 14, 3, 10],
      ],
      1.2,
    ),
  );
  pair(
    'knee-guard',
    extrude(
      [
        [4, 33],
        [5, 28],
        [7, 25],
        [13, 25],
        [15, 28],
        [16, 33],
        [14, 37],
        [6, 37],
      ],
      6,
      kneeFace,
      0.8,
    ),
  );
  pair(
    'shin-keel',
    slab(
      [
        [11, 7, 13, 9, shinFace + 1],
        [20, 8, 12, 9, shinFace + 1],
        [25, 8, 12, 7, 11],
      ],
      0.6,
    ),
  );
  pair('knee-ridge', box(6.5, 13.5, kneeFace - 1.5, kneeFace + 1, 33, 36, 0.5));
  pair('heel', box(4, 16, -12, -6, 1, 6, 0.9));
  for (const [i, x] of [6.6, 13.4].entries()) {
    pair(
      'toe-' + i,
      slab(
        [
          [0.1, x - 3.2, x + 3.2, 8, 18],
          [3.5, x - 3.2, x + 3.2, 8, 18],
          [6.5, x - 2.7, x + 2.7, 7, 13],
        ],
        0.8,
      ),
    );
  }
}

export function arms(part: AddPart): void {
  const pair = pairs(part);
  const wrist = 30;
  const elbow = 59;
  const halfWidth = 6;
  const receiverFace = 21;
  const palmBottom = elbow - 14.5;
  const shoulderFace = 6;
  // Extend the ridges of the old sleeves out over the shoulder bearings.
  pair(
    'mantle',
    slab(
      [
        [69, 27, 38, -12, 3],
        [80, 25, 36, -14, 4],
        [87, 24, 33, -12, 2],
      ],
      1.4,
    ),
  );
  pair(
    'shoulder-plate',
    extrude(
      [
        [23.7, 70],
        [27, 66],
        [36, 66],
        [37, 77],
        [34.5, 85],
        [25, 85],
      ],
      -2,
      shoulderFace,
      0.9,
    ),
  );
  pair('shoulder-cap', box(25.5, 34, -12, 4, 84, 88.5, 1.1));
  pair(
    'shoulder-rim',
    extrude(
      [
        [25, 70],
        [26, 68],
        [35.5, 68],
        [35.5, 79],
        [33.5, 83],
        [25, 83],
      ],
      shoulderFace - 2,
      shoulderFace + 1,
      0.5,
    ),
  );
  pair(
    'shoulder-vent',
    box(27.5, 33, shoulderFace, shoulderFace + 1.8, 76, 79, 0.4),
  );
  for (let i = 0; i < 3; i++) {
    const z = 70 + i * 4;
    const edge = 38.5 - i * 0.75;
    pair(
      'lamella-' + i,
      slab(
        [
          [z, edge - 5, edge, -11, 2],
          [z + 3, edge - 5, edge - 0.7, -11, 2],
        ],
        0.7,
      ),
    );
  }
  pair('upper-link', box(25, 34, -10, 1, elbow, 72, 1.3));
  pair('elbow', xdrum([wrist, -4, elbow], 5.7, 15, 1, 12));
  pair(
    'sleeve',
    box(
      wrist - halfWidth,
      wrist + halfWidth,
      -4,
      14,
      elbow - 5.5,
      elbow + 5.5,
      1.2,
    ),
  );
  pair(
    'cuff',
    box(
      wrist - halfWidth - 0.6,
      wrist + halfWidth + 0.6,
      9,
      13,
      elbow - 6,
      elbow + 6,
      0.9,
    ),
  );
  // The outside of each fist is a squared-off receiver. A full-size barrel
  // stands on its front plate while additional weapons can ride the sleeve.
  pair(
    'receiver',
    box(
      wrist - halfWidth,
      wrist + halfWidth,
      12,
      receiverFace,
      elbow - 5,
      elbow + 5,
      0.85,
    ),
  );
  pair(
    'breech',
    extrude(
      [
        [wrist - 5, elbow - 3],
        [wrist - 3, elbow - 4.6],
        [wrist + 3, elbow - 4.6],
        [wrist + 5, elbow - 3],
        [wrist + 5, elbow + 3],
        [wrist + 3, elbow + 4.6],
        [wrist - 3, elbow + 4.6],
        [wrist - 5, elbow + 3],
      ],
      receiverFace - 1,
      receiverFace + 1,
      0.45,
    ),
  );
  // A closed grip under the socket. The fingers curl across its front.
  pair(
    'grip',
    box(wrist - 3.6, wrist + 3.6, 11, 19, palmBottom, elbow - 3.5, 0.8),
  );
  for (let finger = 0; finger < 3; finger++) {
    const z = palmBottom + 0.5 + finger * 2.8;
    pair(
      'knuckle-' + finger,
      box(wrist - 4.2, wrist + 2.8, 15, 20, z, z + 2.4, 0.4),
    );
  }
  pair(
    'thumb',
    box(wrist + 1.6, wrist + 4.6, 13, 20.5, elbow - 10, elbow - 5.3, 0.6),
  );
}
