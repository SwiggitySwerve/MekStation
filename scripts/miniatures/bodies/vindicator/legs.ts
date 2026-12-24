import type { AddPart, Mesh, Point2, Vec3 } from '../mesh';

import { at, plates, X, Y, Z } from '../sculpt';
import {
  ball,
  box,
  extrude,
  facePart,
  mirrorX,
  ring,
  type Side,
  xdrum,
} from '../shapes';
import { place } from '../solids';
import { foot } from './feet';
import { bolt, limb, octagon, on, panel, pitch, rim, shell } from './forms';
import { hip } from './hips';

// The shin is clearly longer than the thigh.
const THIGH = 21;
const SHIN = 29.3;

/** Joint centers of one leg before the hips turn. */
export function stance(s: Side): { hip: Vec3; knee: Vec3; ankle: Vec3 } {
  const lead = s > 0;
  const hip: Vec3 = [11.6 * s, 0, 53.6];
  const ankle: Vec3 = lead ? [12.4, 17, 9] : [-15.4, -15.5, 9];
  const x = lead ? 12.3 : -14.4;
  const dy = hip[1] - ankle[1];
  const dz = hip[2] - ankle[2];
  const d = Math.hypot(dy, dz);
  const calf = SHIN ** 2 - (ankle[0] - x) ** 2;
  const thigh = THIGH ** 2 - (hip[0] - x) ** 2;
  const reach = (d * d + calf - thigh) / (2 * d);
  const bend = Math.sqrt(calf - reach * reach);
  const knee: Vec3 = [
    x,
    ankle[1] + (dy * reach + dz * bend) / d,
    ankle[2] + (dz * reach - dy * bend) / d,
  ];
  return { hip, knee, ankle };
}

/** [z, half width, front y] rows of a plate with cut front corners. */
const plate = (
  rows: readonly [number, number, number][],
  back: number,
  c: number,
): Vec3[] =>
  rows.flatMap(([z, w, y]): Vec3[] =>
    [-1, 1].flatMap((e): Vec3[] => [
      [e * w, back, z],
      [e * w, y - c, z],
      [e * (w - c), y, z],
    ]),
  );

/** Made upright on the knee, +X outboard. */
function thigh(put: AddPart): void {
  put(
    'frame-thigh',
    shell([
      [0.6, -3.5, 3.5, -3.8, 3.2, 1.2],
      [20, -3.9, 3.9, -4.4, 4, 1.4],
    ]),
  );
  const shaft = shell(
    [
      [2.6, -4.1, 4.1, -4.8, 3.4, 1.3],
      [5, -4.8, 4.8, -5.8, 4.2, 1.5],
      [13, -5.1, 5.1, -6.1, 4.6, 1.6],
      [18.4, -4.3, 4.3, -5, 4.2, 1.4],
    ],
    { cuts: [Z(10.4), Y(-1.6)], gap: 0.36, bevel: 0.34 },
  );
  put('thigh', shaft);
  // Two steps in front; the upper one leans, so it faces ahead on a raised leg.
  put(
    'thigh-step',
    plates(
      plate(
        [
          [3.4, 3.4, 4.9],
          [4.6, 4.2, 5.5],
          [17, 4.2, 6],
        ],
        2.6,
        0.9,
      ),
      { bevel: 0.32 },
    ),
  );
  put(
    'thigh-front',
    plates(
      plate(
        [
          [5.4, 2.7, 5.7],
          [6.4, 3.3, 6.3],
          [15.4, 3.3, 8.3],
          [16.8, 2.7, 7.9],
        ],
        4,
        0.6,
      ),
      { bevel: 0.3 },
    ),
  );
  for (const [n, e, w, h, t] of [
    ['thigh-plate', 1, 7.6, 12.2, 1.2],
    ['thigh-inner', -1, 6.6, 10.6, 0.7],
  ] as const) {
    const side = (m: Mesh, y = 0, z = 0): Mesh =>
      facePart([e * 4.7, -0.7 + y, 9.8 + z], [e, 0, 0], m);
    put(n, side(extrude(octagon(w, h, 1.9), -0.6, t, 0.32)));
    for (const [i, [y, z]] of [
      [w / 2 - 1.9, h / 2 - 1.2],
      [1.9 - w / 2, h / 2 - 1.2],
      [1.9 - w / 2, 1.2 - h / 2],
      [w / 2 - 1.9, 1.2 - h / 2],
    ].entries())
      put(`${n}-bolt-${i}`, side(bolt(0.36, t + 0.28), y, z));
  }
  put('thigh-rear', facePart([0, -5.7, 8], [0, -1, 0], panel(5, 5.6, 0.5, 1)));
}

/** Made upright on the ankle, +X outboard. */
function shin(put: AddPart, shield: number): void {
  put(
    'frame-shin',
    shell([
      [2, -3.7, 3.7, -3.9, 3.4, 1.2],
      [16, -4.2, 4.2, -5.4, 3.8, 1.4],
      [27.4, -4.2, 4.2, -5.4, 3, 1.4],
    ]),
  );
  // Three flat faces: a middle strip with a seam and two sides turned back,
  // their lower corners cut away above the ankle.
  put(
    'shin',
    plates(
      plate(
        [
          [7.8, 3.7, 6.3],
          [10.4, 5.9, 7.2],
          [18.8, 5.9, 5.6],
          [19.4, 5.5, 5.2],
        ],
        0.4,
        2.7,
      ),
      { cuts: [X(0)], gap: 0.34, depth: 0.5, bevel: 0.34 },
    ),
  );
  put(
    'shin-bar',
    facePart([0, 6.3, 8.9], [0, 1, 0.1], panel(3.4, 0.9, 0.3, 0.2)),
  );
  const calf = shell(
    [
      [8.4, -4.7, 4.9, -5.2, 3, 1.4],
      [11, -5.5, 5.7, -6.8, 3, 1.8],
      [19, -5.9, 6.1, -8.9, 3, 2.1],
      [24.6, -5.7, 5.9, -8.4, 3, 2.1],
      [27.2, -4.7, 4.9, -6.2, 3, 1.8],
    ],
    {
      keep: [Y(0.1), at([0, 0, 25.4], [0, 0.4, 1])],
      cuts: [at([0, -8, 17.4], [0, 0.45, 1])],
      gap: 0.36,
      depth: 0.5,
      bevel: 0.36,
    },
  );
  put('calf', calf);
  for (const [i, e] of [1, -1].entries()) {
    put(
      'calf-panel-' + i,
      facePart([e * 5.75, -3.6, 21.4], [e, 0, 0], panel(4.4, 4.6, 0.45, 1)),
    );
    // Cheeks beside the notch below the knee.
    put(
      'cheek-' + i,
      plates(
        [
          [20, 5.5],
          [25.4, 4.9],
          [27, 2.6],
        ].flatMap(([z, y]): Vec3[] => [
          [e * 2.4, 0.4, z],
          [e * 2.4, y, z],
          [e * 4.5, y, z],
          [e * 5.6, y - 1.2, z],
          [e * 5.6, 0.4, z],
        ]),
        { bevel: 0.32 },
      ),
    );
  }
  // Tapered plate in the notch, under the knee shield.
  put(
    'notch-plate',
    plates(
      [
        [18.8, 2.1],
        [26, 1.3],
      ].flatMap(([z, w]): Vec3[] => [
        [-w, 1, z],
        [w, 1, z],
        [-w, 4.6, z],
        [w, 4.6, z],
      ]),
      { cuts: [X(0)], gap: 0.3, depth: 0.45, bevel: 0.24 },
    ),
  );
  // Jet port in the back of the calf.
  const port = on(calf, [0, -1, -0.25]);
  put('jet-rim', port.put(rim(octagon(4, 4.6, 0.8), 0.65, -0.4, 0.8, 0.18)));
  put('frame-jet', port.put(panel(2.8, 3.4, 0.15, 0.3)));
  put(
    'ankle-sleeve',
    shell(
      [
        [2.4, -4.3, 4.3, -4.3, 4.1, 1.4],
        [3.8, -4.9, 4.9, -5, 4.8, 1.6],
        [8.6, -4.8, 4.8, -5.2, 4.8, 1.6],
      ],
      { cuts: [X(-1.9), X(1.9), Y(-0.4)], gap: 0.34, bevel: 0.3 },
    ),
  );
  knee(put, shield);
}

/** Tall shield, widest near the top, that lies close on the shin. */
function knee(put: AddPart, z: number): void {
  const outline: Point2[] = [
    [-4.2, 6.6],
    [4.2, 6.6],
    [5.8, 3.8],
    [3.5, -6.4],
    [-3.5, -6.4],
    [-5.8, 3.8],
  ];
  const lay = (m: Mesh): Mesh => facePart([0, 5.5, z], [0, 1, 0.02], m);
  put('frame-knee-mount', box(-2.4, 2.4, 1, 5.2, z - 5.8, z + 3.6, 0.4));
  put('knee', lay(extrude(outline, -1, 1.7, 0.85)));
  for (const [i, x] of [-2, 0, 2].entries())
    put(
      'knee-bolt-' + i,
      lay(box(x - 0.42, x + 0.42, 1, 2.05, 4.5, 5.3, 0.14)),
    );
  put('frame-knee-notch', lay(box(-1.5, 1.5, 1, 1.85, -5.4, -4, 0.12)));
}

export function leg(add: AddPart, s: Side): void {
  const part: AddPart = (name, m) => add((s > 0 ? 'rl-' : 'll-') + name, m);
  const joint = stance(s);
  const { knee: k, ankle } = joint;
  part('frame-hip', xdrum([9.4 * s, 0, 53.6], 4.4, 9, s, 16));
  hip((name, m) => {
    // Below the level at which the chest turns.
    const leaned = place(pitch(m, 0, 53.6, s > 0 ? 9 : -3), {
      at: [0, 0, -1.4],
    });
    part(name, s > 0 ? leaned : mirrorX(leaned));
  });
  const up = limb(k, joint.hip, s);
  const down = limb(ankle, k, s);
  thigh((name, m) => part(name, up(m)));
  // The straight leg carries its shield higher.
  shin((name, m) => part(name, down(m)), s > 0 ? 29.7 : 27.2);
  part('frame-knee', xdrum(k, 4.3, 11, s, 18));
  for (const [i, e] of [1, -1].entries())
    part(
      'knee-hub-' + i,
      facePart(
        [k[0] + e * 5.2, k[1], k[2]],
        [e, 0, 0],
        ring(1.1, 3.2, 1, 0.24, 18),
      ),
    );
  part('frame-ankle', ball(ankle, 4.6, 14));
  foot(part, s, ankle);
}
