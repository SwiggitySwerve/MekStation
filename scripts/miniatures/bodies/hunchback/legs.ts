import type { AddPart, Mesh, Vec3 } from '../mesh';

import { at, neg, plates, tile, X, Y, Z } from '../sculpt';
import {
  ball,
  box,
  extrude,
  facePart,
  ring,
  type Side,
  xdrum,
} from '../shapes';
import { drum } from '../solids';
import { foot } from './feet';
import { limb, octagon, panel, rim, shell } from './forms';

const LINK = 23.4;

/** Knee of two equal links that bends forward at the given width. */
function kneePoint(hip: Vec3, ankle: Vec3, x: number): Vec3 {
  const dy = hip[1] - ankle[1];
  const dz = hip[2] - ankle[2];
  const d = Math.hypot(dy, dz);
  const calf = LINK ** 2 - (ankle[0] - x) ** 2;
  const thigh = LINK ** 2 - (hip[0] - x) ** 2;
  const reach = (d * d + calf - thigh) / (2 * d);
  const offset = Math.sqrt(calf - reach * reach);
  return [
    x,
    ankle[1] + (dy * reach + dz * offset) / d,
    ankle[2] + (dz * reach - dy * offset) / d,
  ];
}

/** Joints of one leg. The right foot leads. */
export function stance(s: Side): Record<'hip' | 'knee' | 'ankle', Vec3> {
  const hip: Vec3 = [15.6 * s, s, 49.7];
  const ankle: Vec3 = s > 0 ? [15.4, 16, 9.8] : [-17.6, -20.5, 9.8];
  return { hip, knee: kneePoint(hip, ankle, s > 0 ? 15.7 : -16.9), ankle };
}

/** Hip block, front skirt and flank, made upright from the knee at z 0. */
function thigh(put: AddPart): void {
  put(
    'thigh',
    shell(
      [
        [3.2, -5.4, 5.6, -6.4, 4.6, 1.7],
        [7, -6.4, 6.6, -7.8, 5.8, 2],
        [17, -6.5, 6.8, -7.8, 7, 2],
        [24, -5.8, 6.2, -6.6, 6.6, 2],
        [28.4, -4, 4.4, -4, 4, 1.7],
      ],
      { cuts: [at([0, 0, 19.4], [0, -0.12, 1])], gap: 0.36, bevel: 0.36 },
    ),
  );
  // Round boss outboard, three vent slots inboard.
  put('hip-boss', facePart([3.5, 6, 23], [0.1, 1, 0.1], drum(2.05, 1.5, 18)));
  const slots = (m: Mesh): Mesh =>
    facePart([-2.3, 6.6, 22.4], [-0.05, 1, 0.1], m);
  put('slots', slots(rim(octagon(5.2, 5, 0.5), 0.6, -0.8, 0.75, 0.16)));
  put('frame-slots', slots(box(-2.05, 2.05, -0.7, 0.15, -1.95, 1.95, 0.1)));
  for (let i = 0; i < 3; i++)
    put(
      'slot-bar-' + i,
      slots(
        box(-1.75 + i * 1.3, -0.85 + i * 1.3, -0.4, 0.62, -1.95, 1.95, 0.14),
      ),
    );
  // A wedge lies in the band above the skirt.
  put(
    'band',
    plates(
      [
        [14.2, 6.6],
        [15, 8.2],
        [18.6, 7.9],
        [19.2, 6.6],
      ].flatMap(([z, y]): Vec3[] => [
        [-5.6, 3, z],
        [-5.6, y - 1.2, z],
        [-4.4, y, z],
        [4.6, y, z],
        [5.8, y - 1.2, z],
        [5.8, 3, z],
      ]),
      { bevel: 0.32 },
    ),
  );
  put(
    'wedge',
    facePart(
      [0.1, 8, 16.9],
      [0, 1, 0.08],
      extrude(
        [
          [-2.7, 1.4],
          [2.7, 1.4],
          [0, -1.4],
        ],
        -0.6,
        0.5,
        0.2,
      ),
    ),
  );
  // The skirt opens below, where the knee links come out.
  put(
    'skirt',
    shell(
      [
        [9.2, -5.9, 5.9, 2, 9.3, 1.4],
        [12.6, -5.9, 5.9, 2, 9.7, 1.4],
        [14.2, -5.2, 5.2, 2, 8.2, 1.2],
      ],
      { bevel: 0.32 },
    ),
  );
  for (const [i, x] of [4.75, -4.75].entries())
    put(
      'skirt-' + i,
      shell(
        [
          [3.6, x - 0.9, x + 0.9, 2, 7, 0.5],
          [5.4, x - 1.3, x + 1.3, 2, 8.9, 0.7],
          [9.6, x - 1.3, x + 1.3, 2, 9.4, 0.7],
        ],
        { bevel: 0.3 },
      ),
    );
  put(
    'flank',
    shell(
      [
        [5.6, 4.6, 7.2, -4.4, 1.8, 0.8],
        [8.4, 4.6, 8.2, -6.9, 3.6, 0.9],
        [18, 4.6, 8.2, -6.9, 3.6, 0.9],
        [21.4, 4.6, 7.2, -4.8, 2, 0.8],
      ],
      { bevel: 0.32 },
    ),
  );
  put('flank-tile', panel([8.1, -3.2, 13.6], [1, 0, 0], [4, 4.6], 0.5, 1.2));
  put(
    'links',
    plates(
      [
        [0.2, 6],
        [1.6, 7.2],
        [10, 8.3],
      ].flatMap(([z, y]): Vec3[] => [
        [-3.9, 1, z],
        [-3.9, y - 0.9, z],
        [-3, y, z],
        [3, y, z],
        [3.9, y - 0.9, z],
        [3.9, 1, z],
      ]),
      { cuts: [X(-0.8), X(0.8)], gap: 0.3, bevel: 0.26 },
    ),
  );
  put('rear-plate', panel([0, -7.7, 12.4], [0, -1, 0], [7.4, 8.4], 0.55, 1.4));
}

/** Calf, knee shield and ankle band, made upright from the ankle at z 0. */
function shin(put: AddPart): void {
  const hull = [
    [6.6, -7.2, 7.4, -7.4, 6.6, 2.6],
    [8.2, -8.2, 8.4, -8.8, 7.8, 3],
    [15, -8.6, 8.8, -9.4, 8.3, 3.1],
    [21, -8.5, 8.7, -9, 8, 3.1],
    [25.4, -7.4, 7.6, -7.4, 5.8, 2.8],
  ] as const;
  const open = at([0, 5, 21.4], [0, 0.42, 1]);
  put(
    'calf',
    shell(
      hull.map((l) => [...l]),
      { keep: [open, neg(Y(3.1))], bevel: 0.4 },
    ),
  );
  put(
    'calf-staves',
    shell(
      hull.map(([z, x0, x1, y0, y1, c]) => [
        z + (z < 8 ? 1.4 : 0),
        x0 - 0.35,
        x1 + 0.35,
        y0 - 0.35,
        y1,
        c,
      ]),
      {
        keep: [open, Y(2.6), Z(24.6)],
        cuts: [Y(-1.3), Y(-5.2), X(-2.9), X(2.9)],
        gap: 0.5,
        bevel: 0.36,
      },
    ),
  );
  put(
    'ankle-band',
    shell(
      [
        [0.6, -6, 6, -5.9, 5.4, 2.1],
        [2, -6.6, 6.6, -6.6, 6, 2.3],
        [8, -6.9, 6.9, -7, 6.4, 2.4],
      ],
      { cuts: [X(-2.3), X(2.3), Y(-0.6)], gap: 0.36, bevel: 0.3 },
    ),
  );
  put(
    'frame-band-pin',
    facePart([4.3, 5.6, 6.5], [0.3, 1, 0], drum(0.65, 0.7, 10)),
  );
  // Long knee shield: bends over the joint and lies on the calf.
  put(
    'knee',
    plates(
      [
        [13.6, 3.6, 9.2],
        [15, 4.8, 10.5],
        [22.2, 4.9, 10.9],
        [27, 4.3, 9.2],
        [28.8, 3.5, 6.8],
      ].flatMap(([z, w, y]): Vec3[] =>
        [-1, 1].flatMap((e): Vec3[] => [
          [e * w, 4, z],
          [e * w, y - 1.3, z],
          [e * (w - 1.3), y, z],
        ]),
      ),
      { bevel: 0.34 },
    ),
  );
  const face = (m: Mesh): Mesh => facePart([0, 10.68, 18.5], [0, 1, -0.055], m);
  put('knee-rim', face(rim(octagon(7.7, 7.2, 0.9), 1.05, -0.7, 0.62, 0.2)));
  put('knee-panel', face(extrude(octagon(5, 4.5, 0.3), -0.6, 0.18, 0.12)));
  put(
    'frame-knee-notch',
    tile([0, 10.05, 24.9], [0, 1, 0.36], 2, 1.9, 0.12, 0.1),
  );
}

export function leg(add: AddPart, s: Side): void {
  const part: AddPart = (name, m) => add((s > 0 ? 'rl-' : 'll-') + name, m);
  const { hip, knee, ankle } = stance(s);
  const up = limb(knee, hip, s);
  const down = limb(ankle, knee, s);
  thigh((name, m) => part(name, up(m)));
  shin((name, m) => part(name, down(m)));
  part('frame-knee', xdrum(knee, 4.8, 12, s, 16));
  for (const e of [1, -1] as const)
    part(
      'knee-hub-' + (e > 0 ? 0 : 1),
      facePart(
        [knee[0] + e * 5.7, knee[1], knee[2]],
        [e, 0, 0],
        ring(1.6, 3.5, 1, 0.22, 16),
      ),
    );
  part('frame-ankle', ball([ankle[0], ankle[1], 9.6], 5.2, 14));
  foot(part, s, ankle);
}
