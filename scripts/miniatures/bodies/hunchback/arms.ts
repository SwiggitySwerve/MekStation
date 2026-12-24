import type { AddPart, Vec3 } from '../mesh';

import { hand } from '../hand';
import { beam, box, collar, eachSide, gun, mirrorX, xdrum } from '../shapes';
import { hull } from '../solids';
import { across, ARM_EDGE, HALF_WIDTH, SEAM, SHOULDER } from './layout';

const ELBOW: Vec3 = [35.6, -0.6, 56];
const WRIST: Vec3 = [ELBOW[0], 2.5, 36.6];

/** The right shoulder slopes down from the cradle. Both keep a vertical
 * forward plate and an uninterrupted second mounting surface outboard. */
function pauldron(part: AddPart, right: boolean): void {
  const inner = ARM_EDGE + SEAM,
    high = right ? 92 : 79.6,
    rake = 75.4,
    end = right ? 78 : rake;
  const crest = right ? 28.6 : 32,
    front = 9,
    back = -8.4,
    low = 61.6;
  const y = (z: number) => front - Math.max(0, z - rake) * 0.3;
  const rise = (x: number) =>
    high - ((high - end) * (x - crest)) / (HALF_WIDTH - crest);
  const line = [
    [inner, low],
    [inner, high],
    [crest, high],
    [HALF_WIDTH, end],
    [HALF_WIDTH, low + 1],
    [HALF_WIDTH - 1, low],
  ];
  part(
    'pauldron',
    hull([
      ...line.flatMap(([x, z]): Vec3[] => [
        [x, back + 1, z],
        [x, y(z) - 1, z],
        [x, back, z + (z > SHOULDER ? -1 : 1)],
        [x, y(z) - 0.4, z + (z > SHOULDER ? -1 : 1)],
      ]),
      ...[inner, HALF_WIDTH].map((x): Vec3 => [x, y(rake) - 0.4, rake]),
    ]),
  );
  part(
    'pauldron-plate',
    box(
      inner + 0.7,
      HALF_WIDTH - 0.7,
      front - 2.4,
      front,
      low + 0.6,
      rake - 0.1,
      0.6,
    ),
  );
  const mid = (inner + HALF_WIDTH) / 2;
  part(
    'shoulder-intake',
    box(
      mid - 6,
      mid + 6,
      back - 1,
      back + 1,
      SHOULDER - 4.4,
      SHOULDER + 4.4,
      0.6,
    ),
  );
  for (const dz of [-2, 2])
    part(
      'intake-louvre-' + dz,
      box(
        mid - 5.6,
        mid + 5.6,
        back - 2,
        back - 0.3,
        SHOULDER + dz - 1,
        SHOULDER + dz + 1,
        0.36,
      ),
    );
  // A second slab wraps over the slanted top and stops shy of both edges.
  part(
    'shoulder-crest',
    hull(
      [crest + 0.6, HALF_WIDTH - 1.2].flatMap((x) => {
        const z = rise(x);
        return [back + 2, y(z) - 1.5].flatMap((depth): Vec3[] => [
          [x, depth, z - 1.3],
          [x, depth, z + 1.15],
        ]);
      }),
    ),
  );
  part('shoulder-pin', xdrum([ARM_EDGE + 2.1, 0, SHOULDER], 4.2, 4.2, 1, 12));
  part(
    'upper-arm',
    beam([34.4, -0.3, SHOULDER - 4], ELBOW, [8.4, 9], [8, 8.6], 1.1),
  );
  part('elbow', xdrum(ELBOW, 4.6, 11.4, 1, 12));
}

function gauntlet(part: AddPart): void {
  const [x, , wrist] = WRIST;
  const inside = x - 6.2,
    outside = x + 6.2,
    face = 10,
    top = ELBOW[2] + 1.4;
  part(
    'forearm',
    across(
      [
        [-4, wrist + 0.8],
        [face - 1.6, wrist - 1],
        [face - 0.4, wrist],
        [face - 0.4, top - 2.2],
        [face - 3, top],
        [-6, top],
        [-8, top - 3.4],
        [-8, wrist + 4.4],
      ],
      inside,
      outside,
      0.4,
    ),
  );
  part(
    'guard',
    across(
      [
        [-6.4, wrist + 4.8],
        [face - 0.7, wrist + 2],
        [face - 0.7, top - 3],
        [4, top + 1.6],
        [-6.4, top - 0.4],
      ],
      outside - 0.8,
      outside + 1.8,
    ),
  );
  const z = 49.5;
  for (const [name, lo, hi] of [
    ['upper', 45.5, top - 2.1],
    ['lower', wrist + 0.4, 45],
  ] as const)
    part(
      'gauntlet-' + name,
      box(inside + 0.2, outside - 0.2, face - 2, face, lo, hi, 0.4),
    );
  part('laser-socket', collar(x, face, z, 3.9, 2.82, 1));
  part(
    'WEAPON-laser',
    gun(x, face, z, [
      [0, -0.6],
      [2.45, -0.6],
      [2.45, 3],
      [1.7, 3.7],
      [1.65, 9.2],
      [2, 9.6],
      [2, 11.7],
      [1.4, 11.7],
      [1.4, 10.6],
      [0, 10.6],
    ]),
  );
}

export function arms(part: AddPart): void {
  eachSide((s, tag) => {
    const add: AddPart = (name, mesh) =>
      part(name + tag, s > 0 ? mesh : mirrorX(mesh));
    pauldron(add, s > 0);
    gauntlet(add);
    hand(WRIST, s, (name, mesh) => part(name + tag, mesh));
  });
}
