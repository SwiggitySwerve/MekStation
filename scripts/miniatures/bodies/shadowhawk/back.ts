/**
 * The autocannon on its braced mount over the left shoulder, the swept
 * radiator stack over the right and the jump pack.
 */
import { along, lerp, type AddPart, type Vec3 } from '../mesh';
import {
  beam,
  box,
  collar,
  eachSide,
  extrude,
  gun,
  side,
  slab,
  sx,
  turned,
  vents,
  zdrum,
} from '../shapes';
import { hull } from '../solids';
import { CHEST_TOP, TORSO_TOP } from './layout';

/** The cannon's axis. */
const GX = -13.6;
const GZ = 93;

function cannon(part: AddPart): void {
  part('cannon-turret-ring', zdrum([GX, -2.4, 86.4], 3.4, 1.8, 8));
  part(
    'cannon-yoke',
    hull([
      [GX - 3, -5, 85.6],
      [GX + 3, -5, 85.6],
      [GX - 3, 1.6, 85.6],
      [GX + 3, 1.6, 85.6],
      [GX - 2.8, -4, 91],
      [GX + 2.8, -4, 91],
      [GX - 2.8, -0.4, 91],
      [GX + 2.8, -0.4, 91],
    ]),
  );
  // The breech's widest section has upright walls; the ribs wrap round it.
  const [left, right] = [GX - 3.8, GX + 3.4];
  const [low, high] = [90.8, 95.6];
  const wall = (y: number): Vec3[] =>
    [low, high].flatMap((z): Vec3[] => [
      [left, y, z],
      [right, y, z],
    ]);
  part(
    'cannon-breech',
    hull([
      [GX - 2.8, -11.4, 89],
      [GX + 2.4, -11.4, 89],
      ...wall(-10),
      [GX - 2.2, -11, 98],
      [GX + 1.8, -11, 98],
      [GX - 2.8, 3.4, 89],
      [GX + 2.4, 3.4, 89],
      ...wall(2.2),
      [GX - 2.2, 2.8, 98],
      [GX + 1.8, 2.8, 98],
    ]),
  );
  eachSide((s, tag) =>
    part(
      'cannon-cheek' + tag,
      extrude(
        [
          [GX + 3.5 * s, 89.6],
          [GX + 3.5 * s, 96.8],
          [GX + 1.9 * s, 96.8],
          [GX + 1.9 * s, 89.6],
        ],
        -8,
        4.8,
        0.3,
      ),
    ),
  );
  part('cannon-hatch', zdrum([GX, -5, 98.3], 2.2, 1.4, 8));
  // The sight is the highest point: it holds the overall height at 100.
  part('cannon-sight', box(GX - 4, GX - 1.8, -6, 0.6, 96.4, 100, 0.6));
  for (const [i, y] of [-9, -6.2, -3.4].entries())
    part(
      'cannon-rib' + i,
      box(left - 0.5, right, y - 0.8, y + 0.8, low - 0.6, high + 0.6, 0.4),
    );
  part('cannon-collar', collar(GX, 4.6, GZ, 3.6, 2.35, 1.5));
  part(
    'WEAPON-ac5',
    gun(GX, 3.4, GZ, [
      [0, 0],
      [3.05, 0],
      [3.05, 7.4],
      [2.6, 8],
      [2.15, 8.6],
      [2.15, 18.4],
      [3.25, 19.2],
      [3.25, 24.6],
      [2.75, 25.2],
      [1.45, 25.2],
      [1.45, 22.2],
      [0, 22.2],
    ]),
  );
}

/** An ammunition box low on the back, a feed chute up into the breech and a
 * strut beside it. */
function brace(part: AddPart): void {
  part(
    'feed-box',
    hull([
      [-17.4, -12.8, 72],
      [-10.4, -12.8, 72],
      [-17.4, -7, 72],
      [-10.4, -7, 72],
      [-17.8, -14.2, 76],
      [-10.2, -14.2, 76],
      [-17.8, -6.4, 76],
      [-10.2, -6.4, 76],
      [-17, -13.2, 83],
      [-10.6, -13.2, 83],
      [-17, -6.4, 83],
      [-10.6, -6.4, 83],
    ]),
  );
  // The bands and the chute's foot are centred on this y.
  const bandY = -10.4;
  eachSide((s, tag) => {
    const y = bandY + 2.6 * s;
    part(
      'feed-box-band' + tag,
      box(-18, -10.2, y - 0.6, y + 0.6, 74.4, 81.4, 0.3),
    );
  });
  const from: Vec3 = [-15.2, bandY, 81.6];
  const to: Vec3 = [-14.4, -8.4, 90];
  part('feed-chute', beam(from, to, [3.8, 4.2], [3.6, 4], 0.9));
  for (const [i, t] of [0.25, 0.55, 0.85].entries())
    part(
      'feed-link' + i,
      beam(
        lerp(from, to, t - 0.08),
        lerp(from, to, t + 0.08),
        [4.8, 5.2],
        [4.8, 5.2],
        0.9,
      ),
    );
  // The strut stands on the middle of its foot.
  const [fx, fy] = [-11.6, -5.4];
  part(
    'brace-strut',
    beam([fx, fy, 82.4], [fx, -10, 91.4], [2.4, 2.6], [2.2, 2.4], 0.6),
  );
  part('brace-foot', box(fx - 1.4, fx + 1.4, fy - 2, fy + 2, 81.6, 84.4, 0.5));
}

function stack(part: AddPart): void {
  part(
    'stack-base',
    hull([
      [10.2, -9.4, 83],
      [17.4, -9.4, 83],
      [10.2, 2.6, 83],
      [17.4, 2.6, 83],
      [10.6, -10.6, 89],
      [16.6, -10.6, 89],
      [10.6, 1.4, 87.4],
      [16.6, 1.4, 87.4],
    ]),
  );
  // The blade's sloped rear face, [y, z] at its foot and tip; the slats follow it.
  const foot = [-10.4, 87] as const;
  const tip = [-13.6, 98.8] as const;
  part(
    'stack-blade',
    hull([
      [11, ...foot],
      [16.8, ...foot],
      [11, -0.6, foot[1]],
      [16.8, -0.6, foot[1]],
      [12.4, ...tip],
      [15.8, ...tip],
      [12.4, -8.6, 94.6],
      [15.8, -8.6, 94.6],
    ]),
  );
  for (const [i, z] of [89.4, 92, 94.6].entries()) {
    const [, y] = along([0, ...foot], [0, ...tip], z);
    part('stack-slat' + i, box(10.6, 17.2, y - 1.1, y + 1.8, z, z + 1.3, 0.3));
  }
}

/** Pack with two large and two small eight-sided nozzles. */
function jumpPack(part: AddPart): void {
  part(
    'jet-pack',
    hull(
      [-1, 1].flatMap((s): Vec3[] => {
        // The pack's upright walls, rear and front.
        const wall = (y: number): Vec3[] =>
          [71, 79].map((z): Vec3 => [8.8 * s, y, z]);
        return [
          [5.6 * s, -6, 64.6],
          [6.4 * s, -10.4, 66],
          ...wall(-12.6),
          [6.4 * s, -11, CHEST_TOP],
          ...wall(-6.4),
          [6.4 * s, -5.6, CHEST_TOP],
        ];
      }),
    ),
  );
  part(
    'pack-spine',
    hull([
      [-1.6, -12, 68],
      [1.6, -12, 68],
      ...[71, 80].flatMap((z): Vec3[] => [
        [-1.6, -14.4, z],
        [1.6, -14.4, z],
      ]),
      [-1.6, -11.6, TORSO_TOP],
      [1.6, -11.6, TORSO_TOP],
    ]),
  );
  /** The side-jet housings' top, which the rear sink stands on. */
  const housingTop = 72.6;
  eachSide((s, tag) => {
    part(
      'pack-panel' + tag,
      side(s, [
        [2.6, -12, 70.6],
        [7.4, -12, 70.6],
        ...[72, 79].flatMap((z): Vec3[] => [
          [2.6, -13.4, z],
          [6.8, -13.4, z],
        ]),
        [2.6, -11.6, 81],
        [7.4, -11.6, 81],
      ]),
    );
    for (const [name, z] of [
      ['pack-fin', 73.4],
      ['pack-fin-high', 76.6],
    ] as const)
      part(name + tag, box(...sx(s, 3.4, 6.4), -14, -13, z, z + 1.4, 0.2));
    // The stem and its nozzle share an axis and a radius.
    const [jx, jy, stem] = [4 * s, -9, 1.9];
    part('jet-stem' + tag, zdrum([jx, jy, 65], stem, 3.4, 8));
    part(
      'jet-nozzle' + tag,
      turned(
        [jx, jy, 63.6],
        [
          [0, 0.4],
          [stem, 0.4],
          [2.9, -3.2],
          [2.05, -3.2],
          [1.4, -1.6],
          [0, -1.6],
        ],
        8,
      ),
    );
    // The side nozzle hangs from the housing's underside.
    const under = 68.4;
    part(
      'side-jet-housing' + tag,
      slab(
        [
          [under, ...sx(s, 10.4, 15.6), -9.6, -4.8],
          [housingTop, ...sx(s, 10.2, 16.4), -9, -4.8],
        ],
        0.9,
      ),
    );
    part(
      'side-jet-nozzle' + tag,
      turned(
        [13.2 * s, -7.6, under],
        [
          [0, 0.4],
          [1.6, 0.4],
          [2.4, -2.8],
          [1.7, -2.8],
          [1.2, -1.4],
          [0, -1.4],
        ],
        8,
      ),
    );
  });
  // The rear sink's louvres sit on the middle of its box, just proud of it.
  const [x0, x1] = [10.2, 16.8];
  const [z0, z1] = [housingTop, 82.6];
  const rear = -8;
  part('rear-sink-back', box(x0, x1, rear, -5.4, z0, z1, 0.5));
  part(
    'rear-sink',
    vents([(x0 + x1) / 2, rear - 0.1, (z0 + z1) / 2], 5.8, 9, 5, true),
  );
}

export function back(part: AddPart): void {
  cannon(part);
  brace(part);
  stack(part);
  jumpPack(part);
}
