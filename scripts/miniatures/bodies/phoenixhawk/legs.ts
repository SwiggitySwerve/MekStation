import { sub, type AddPart, type Vec3 } from '../mesh';
import { alongLine } from '../plates';
import { at, loft, neg, tile, X, Z } from '../sculpt';
import { facePart, mx, xdrum, type Side } from '../shapes';
import { lathe, place } from '../solids';
import { armour } from './armour';

const thigh = 20.7;
const shin = 25.6;

// Project both links into the sagittal plane and take the forward intersection.
export function stance(s: Side): { hip: Vec3; knee: Vec3; ankle: Vec3 } {
  const hip: Vec3 = [10.2 * s, -1.7 * s, 50.6];
  const ankle: Vec3 = s > 0 ? [16.25, -21.55, 13.2] : [-17.55, 7.1, 7.1];
  const x = s > 0 ? 14.15 : -15.45;
  const [, dy, dz] = sub(hip, ankle);
  const distance = Math.hypot(dy, dz);
  const a = shin ** 2 - (x - ankle[0]) ** 2;
  const b = thigh ** 2 - (x - hip[0]) ** 2;
  const reach = (a - b + distance ** 2) / (2 * distance);
  const bend = Math.sqrt(a - reach ** 2);
  const knee: Vec3 = [
    x,
    ankle[1] + (dy * reach + dz * bend) / distance,
    ankle[2] + (dz * reach - dy * bend) / distance,
  ];
  return { hip, knee, ankle };
}

export function leg(add: AddPart, s: Side): void {
  const part: AddPart = (name, m) => add((s > 0 ? 'rl-' : 'll-') + name, m);
  const side = mx(s);
  const { hip, knee, ankle } = stance(s);
  part('frame-hip', xdrum([8 * s, hip[1], hip[2]], 4.08, 9.1));
  const forward: Vec3 = s > 0 ? [0.04, 1, 0] : [-0.38, 1, 0];
  const upper = alongLine(knee, hip, forward);
  part(
    'thigh',
    upper(
      armour(
        loft([
          [2.2, -4.55, 4.55, -4.35, 5.36, 1.35],
          [5.8, -4.88, 4.88, -5, 5.48, 1.43],
          [13.1, -4.8, 4.8, -5.45, 5.4, 1.4],
          [19, -4.04, 4.7, -5.15, 5.35, 1.6],
          [23.6, -2.75, 4.3, -4.45, 4.9, 1.36],
        ]).map(side),
        { cuts: [Z(6.43), Z(14.07), X(0.28 * s)] },
      ),
    ),
  );
  // Continuous saddle rolling over the ball, narrowing to the outer lug.
  const hood = loft([
    [13.88, 0.92, 5.09, -4.84, 4.31, 0.86],
    [18.5, -0.66, 5.66, -5.45, 5.12, 1.13],
  ]);
  for (let i = 0; i <= 8; i++) {
    const a = (i * Math.PI) / 17;
    const d = 5.44 * Math.cos(a);
    hood.push(
      ...loft([
        [
          thigh + 0.28 + 7.36 * Math.sin(a),
          -1.62 + 1.94 * Math.sin(a),
          5.51 - 1.16 * Math.sin(a),
          -d,
          d,
          Math.min(0.86, d / 2),
        ],
      ]),
    );
  }
  part(
    'hip-guard',
    upper(armour(hood.map(side), { cuts: [at([0, 0, 23.5], [0, -0.27, 1])] })),
  );
  part(
    'frame-hip-vent',
    upper(
      tile(side([2.55, 4.52, 25.15]), [0, 1, 0.68], 2.77, 3.19, 0.31, 0.19),
    ),
  );
  part(
    'hip-slat',
    upper(
      tile(side([2.55, 4.88, 25.15]), [0, 1, 0.68], 2.94, 0.41, 0.18, 0.08),
    ),
  );
  part(
    'hip-latch',
    upper(
      armour(
        loft([
          [16.65, 0.73, 4.31, 4, 5.36, 0.36],
          [19.72, 0.84, 4.42, 4.05, 5.71, 0.45],
          [21.38, 1.19, 4.11, 4.01, 5.61, 0.41],
        ]).map(side),
        { cuts: [X(2.54 * s)] },
      ),
    ),
  );
  part(
    'thigh-pivot',
    upper(
      facePart(
        side([5.22, 0, 20.28]),
        side([1, 0, 0]),
        lathe(
          [
            [0, -0.65],
            [3.47, -0.65],
            [3.47, 0.39],
            [3.22, 0.74],
            [2.56, 0.74],
            [2.45, 0.49],
            [1.66, 0.49],
            [1.53, 0.89],
            [0, 0.89],
          ],
          20,
        ),
      ),
    ),
  );
  part('frame-knee', xdrum(knee, 4.06, 7.84));
  const lower = alongLine(ankle, knee, forward);
  part(
    'greave',
    lower(
      armour(
        loft([
          [4.15, -5.07, 5.07, -5.65, 4.95, 1.01],
          [8.25, -6.07, 6.07, -7.26, 6.22, 1.16],
          [16.23, -6.62, 6.62, -8.55, 6.55, 1.52],
          [21.9, -6.38, 6.38, -6.9, 5.54, 1.32],
          [25.25, -5.25, 5.25, -5.12, 2.8, 1.62],
        ]),
        {
          cuts: [
            Z(15.15),
            at([0, 0, 22.74], [0, -0.24, 1]),
            X(3.81 * s),
            X(-3.81 * s),
          ],
        },
      ),
    ),
  );
  part(
    'knee',
    lower(
      armour(
        loft([
          [19.2, -2.74, 2.74, 2.65, 5.9, 1.1],
          [23.5, -3.33, 3.33, 2.64, 7.05, 1.26],
          [26.6, -3.13, 3.13, 2.64, 6.48, 1.32],
          [28, -2.41, 2.41, 2.9, 5.25, 0.91],
        ]),
        { cuts: [Z(22.3)] },
      ),
    ),
  );
  part(
    'knee-cheek',
    lower(
      armour(
        loft([
          [22.75, 1.43, 3.44, 4.66, 6.95, 0.46],
          [25.93, 1.33, 3.25, 4.51, 6.78, 0.47],
          [27.12, 1.78, 2.91, 4.16, 6.26, 0.36],
        ]).map(side),
      ),
    ),
  );
  part(
    'shin-lip',
    lower(
      armour(
        loft([
          [14.79, -3.42, 3.42, 4.92, 6.74, 0.54],
          [18.91, -3.87, 3.87, 4.58, 6.51, 0.59],
          [20.63, -3.56, 3.56, 4.61, 5.98, 0.45],
        ]),
      ),
    ),
  );
  for (const edge of [1, -1]) {
    part(
      'knee-wing-' + (edge === 1 ? 'right' : 'left'),
      lower(
        armour(
          loft([
            [19.22, 2.83, 5.31, 1.24, 6.37, 0.76],
            [22.48, 3.16, 5.48, 0.83, 6.16, 0.73],
            [26.42, 3.61, 5.07, 0.64, 4.31, 0.54],
          ]).map(([x, y, z]): Vec3 => [x * edge, y, z]),
        ),
      ),
    );
  }
  part(
    'frame-gaiter',
    lower(
      armour(
        loft([
          [2.68, -4.21, 4.21, -4.45, 4.35, 1.15],
          [5.24, -4.82, 4.82, -5.36, 5.28, 1.26],
          [6.36, -4.62, 4.62, -4.93, 5, 1.04],
        ]),
      ),
    ),
  );
  part('frame-ankle', xdrum(ankle, 4, 7.8));
  // The rear heel is in the air, with the toe cut flat at the ground.
  const heelLift = 37;
  const foot: AddPart = (name, m) => {
    const posed = place(place(m, { at: [0, 0, -7.1] }), {
      at: ankle,
      rot: s > 0 ? [-heelLift, 0, 0] : [0, 0, 24],
    });
    part(name, posed);
  };
  foot(
    'instep',
    armour(
      loft([
        [0, -3.8, 3.8, -6.5, 4.75, 1.23],
        [2.55, -4.02, 4.02, -6.1, 5.6, 1.4],
        [8.9, -3.75, 3.75, -3.6, 5.69, 1.1],
        [12.98, -3.36, 3.36, -2.6, 3.78, 1.1],
      ]),
      { cuts: [Z(3.48)] },
    ),
  );
  foot(
    'ankle-pivot',
    facePart(
      side([3.53, 0, 7.1]),
      side([1, 0, 0]),
      lathe(
        [
          [0, -0.65],
          [3.37, -0.65],
          [3.37, 0.57],
          [3.09, 0.83],
          [2.37, 0.83],
          [2.21, 0.55],
          [1.75, 0.55],
          [1.65, 0.71],
          [0, 0.71],
        ],
        16,
      ),
    ),
  );
  foot(
    'heel',
    armour(
      loft([
        [0, -3.13, 3.13, -8.38, -3.93, 0.95],
        [2.16, -3.36, 3.36, -8.32, -3.65, 1.02],
        [5.18, -2.75, 2.75, -5.64, -2.85, 0.73],
      ]),
    ),
  );
  foot(
    'ankle-cuff',
    armour(
      loft([
        [4.03, -2.76, 2.76, 4.15, 6.24, 0.49],
        [8.87, -3.42, 3.42, 4.33, 6.08, 0.44],
        [10.16, -3.03, 3.03, 3.02, 5.11, 0.65],
      ]),
    ),
  );
  const toe = [
    ...loft([
      [0, -3.7, 3.7, 2.7, 5.3, 0.72],
      [6.35, -3.64, 3.64, 2.9, 5.4, 0.85],
    ]),
    ...loft([
      [0, -2.66, 2.66, 11.5, 14.7, 0.71],
      [1.57, -2.68, 2.68, 11.4, 14.47, 0.75],
    ]),
  ];
  // Cut the unposed toe with the ground plane in its local coordinates.
  const pitch = (heelLift * Math.PI) / 180;
  foot(
    'toe',
    armour(toe, {
      cuts: [X(1.72), X(-1.72)],
      keep:
        s > 0
          ? [
              neg(
                at(
                  [0, 0, 7.1 - ankle[2] / Math.cos(pitch)],
                  [0, -Math.sin(pitch), Math.cos(pitch)],
                ),
              ),
            ]
          : [],
    }),
  );
}
