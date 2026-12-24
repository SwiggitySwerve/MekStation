/** Armoured bastions, hanging gauntlet and a separate rifle in the right fist. */
import type { AddPart, Vec3 } from '../mesh';

import { beam, box, extrude, pairs, slab, xdrum, zdrum } from '../shapes';
import { hull } from '../solids';
import { ARM, HALF_WIDTH } from './layout';

function shoulders(part: AddPart): void {
  const pair = pairs(part);
  const top = 88.4;
  const outer = HALF_WIDTH - 0.6;
  const shoulder: Vec3 = [35, -0.5, 77];
  pair('trunnion', xdrum(shoulder, 6, 2 * (shoulder[0] - ARM), 1, 12));
  pair(
    'bastion',
    slab(
      [
        [70.8, ARM, outer, -9.4, 9.4],
        [71.6, ARM, outer, -10, 10],
        [86, ARM, outer, -10, 10],
        [top, ARM + 0.4, outer - 1.8, -8, 8],
      ],
      0.45,
    ),
  );
  pair(
    'shoulder-skirt',
    slab(
      [
        [67.6, 44.2, outer, -5.8, 5.8],
        [72, 44.2, outer, -7.4, 7.4],
        [83, 45.2, outer, -7, 7],
      ],
      0.65,
    ),
  );
  pair('bastion-base', box(33, 45, -8, 8, 69, 72, 0.65));
  pair('rear-hatch', box(34, 44.8, -11.4, -9.4, 74, 84, 1.1));
  pair(
    'shoulder-hub',
    xdrum([HALF_WIDTH - 0.7, 0, shoulder[2]], 5.4, 1.4, 1, 12),
  );
  for (const x of [35, 42])
    pair('hatch-hinge-' + x, box(x, x + 1.8, -12.1, -10.6, 75, 79.6, 0.4));
  // Flat front for the high inboard gun. The rest of the roof stays open.
  part('bastion-locker', box(ARM + 0.4, 42.4, -8, -3, top - 0.8, 96.8, 0.65));
  part('locker-cap', box(33.8, 41.6, -7.2, -3.8, 96, 97.8, 0.55));
  part('service-hatch', box(-44, -34, -6, 5, top - 0.8, top + 1.3, 0.5));
}

function gauntlet(part: AddPart): void {
  const x = -39.5;
  const elbow: Vec3 = [-38.6, -1.4, 67];
  const face = 8.8;
  part('elbow-left', xdrum(elbow, 5, 12, -1, 12));
  part('elbow-guard', box(x - 4.8, x + 4.8, -10, -4.4, 59.5, 70.6, 1.25));
  part(
    'forearm-left',
    slab(
      [
        [47, x - 6.7, x + 6.7, -7.4, face],
        [69.2, x - 6.7, x + 6.7, -7.4, face],
        [70.6, x - 5.8, x + 5.8, -6, 5.4],
      ],
      0.75,
    ),
  );
  part(
    'shield',
    slab(
      [
        [51, -46.4, -44, -5, 5],
        [54, -HALF_WIDTH + 0.75, -44, -7, 7],
        [64, -HALF_WIDTH + 0.75, -44, -7, 7],
        [67, -46.6, -44, -4, 4],
      ],
      0.75,
    ),
  );
  part('shield-boss', xdrum([-46, 0, 59], 4.6, 2, -1, 12));
  const wrist = 42.2;
  part('cuff', box(-HALF_WIDTH + 0.25, -ARM, -8, face + 1, wrist, 49.9, 0.55));
  part('wrist-left', zdrum([x, 0.6, wrist], 4.3, 3.4, 12));
  part('fist-left', box(x - 4.5, x + 4.5, -3.6, 4.6, 34, 41.6, 1.25));
  part('thumb-left', box(x + 1, x + 5.2, 1, 5.8, 35.8, 40.6, 0.9));
  for (const z of [34.4, 37.8])
    part('knuckles-left-' + z, box(x - 3.8, x + 1.8, 3.4, 5.6, z, z + 3, 0.55));
}

function rifle(part: AddPart): void {
  const x = 39.6;
  const elbow: Vec3 = [37, -5, 57.6];
  part(
    'upper-arm',
    beam([elbow[0], -2, 72], elbow, [8.2, 10.4], [8.4, 11], 1.6),
  );
  part('elbow-right', xdrum(elbow, 5, 8, 1, 12));
  part(
    'forearm-right',
    beam([37.4, -5.4, 55.6], [x, 8, 50], [8.6, 9.4], [8, 8.4], 1.6),
  );
  part('wrist-right', box(x - 4.8, x + 4.8, 3.6, 7.8, 46, 54, 0.85));
  part('grip', box(x - 2.2, x + 2.2, 8, 13, 44, 58, 0.65));
  part('fist-right', box(x - 4.5, x + 4.5, 6.6, 13.2, 45, 53.6, 1.25));
  part('thumb-right', box(x - 5.2, x - 1, 10, 15, 49, 54.4, 0.85));
  for (const z of [45.4, 48.2, 51])
    part(
      'knuckles-right-' + z,
      box(x - 1.8, x + 4.2, 12, 14.8, z, z + 2.4, 0.48),
    );
  part('receiver', box(x - 4.2, x + 4.2, -7, 9, 56.8, 65, 1.25));
  part('cell', box(x + 1.4, x + 5.4, -4.4, 4.6, 55, 62, 1));
  part(
    'stock',
    slab(
      [
        [51.8, x - 2.8, x + 2.8, -18, -14],
        [58.4, x - 2.8, x + 2.8, -18, -6],
        [63, x - 2.8, x + 2.8, -18, -6],
      ],
      0.6,
    ),
  );
  part('butt', box(x - 3.6, x + 3.6, -20.2, -17.4, 51, 63, 0.65));
  const nose = 20;
  const width = 5.8;
  part('shroud', box(x - width, x + width, 6, nose, 55.8, 66.2, 0.45));
  part(
    'muzzle-plate',
    extrude(
      [
        [x - 5.6, 57.8],
        [x - 3.7, 56],
        [x + 3.7, 56],
        [x + 5.6, 57.8],
        [x + 5.6, 64.2],
        [x + 3.7, 66],
        [x - 3.7, 66],
        [x - 5.6, 64.2],
      ],
      nose - 0.6,
      nose + 1.6,
      0.35,
    ),
  );
  part(
    'trigger-guard',
    hull(
      [x - 1.4, x + 1.4].flatMap((a): Vec3[] => [
        [a, 12, 50],
        [a, 17, 51],
        [a, 18.6, 56.6],
        [a, 16.8, 56.6],
        [a, 12, 52],
      ]),
    ),
  );
}

export function arms(part: AddPart): void {
  shoulders(part);
  gauntlet(part);
  rifle(part);
}
