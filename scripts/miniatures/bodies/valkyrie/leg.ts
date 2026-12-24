import { sub, type AddPart, type Vec3 } from '../mesh';
import { alongLine } from '../plates';
import { at, X, Y, Z, tile } from '../sculpt';
import { type Side, xdrum } from '../shapes';
import { place } from '../solids';
import { armour, exhaust } from './hardware';

const shinLength = 31.1;
const thighLength = 19.4;

// Intersect the two link spheres in the plane of the knee pivot.
function kneeAt(ankle: Vec3, hip: Vec3, x: number): Vec3 {
  const [, y, z] = sub(hip, ankle);
  const d = Math.hypot(y, z);
  const shin2 = shinLength ** 2 - (x - ankle[0]) ** 2;
  const thigh2 = thighLength ** 2 - (x - hip[0]) ** 2;
  const along = (d * d + shin2 - thigh2) / (2 * d);
  const bend = Math.sqrt(shin2 - along ** 2);
  return [
    x,
    ankle[1] + (y * along + z * bend) / d,
    ankle[2] + (z * along - y * bend) / d,
  ];
}

export function leg(add: AddPart, s: Side): void {
  const part: AddPart = (name, m) => add((s > 0 ? 'rl-' : 'll-') + name, m);
  const hip: Vec3 = [10.7 * s, -2.9 * s, 56];
  const ankle: Vec3 = [12.4 * s, s > 0 ? -13 : 12.5, 10];
  const knee = kneeAt(ankle, hip, s > 0 ? 15.25 : -9.5);
  const front: Vec3 = [s > 0 ? 0.23 : 0.15, 1, 0];
  const lower = alongLine(ankle, knee, front);
  const upper = alongLine(knee, hip, front);
  part('frame-hip', xdrum([s * 7, -1.8 * s, 55], 5.2, 11));

  part(
    'haunch',
    place(
      armour(
        [
          [-8.5, -4.8, 4.7, -5.2, 6.5, 0.85],
          [-4.6, -6.1, 6.1, -7.3, 7, 0.9],
          [3.5, -6.1, 6.1, -7.3, 7.4, 0.95],
          [6.3, -5.6, 5.2, -6.8, 6.5, 0.9],
        ],
        [at([0, 0, -1.3], [0.12, 0, 1]), at([4.4, 0, 4], [1, 0, -0.17])],
        [at([5.8, 0, 3.1], [1, 0, 0.9])],
        0.29,
      ),
      {
        at: hip,
        rot: [s > 0 ? -4 : 12, s > 0 ? 4 : -7, -15],
        scale: [s, 1, 1],
      },
    ),
  );
  part(
    'thigh',
    upper(
      armour(
        [
          [1.5, -4.5, 4.5, -5, 4.6, 1.4],
          [9, -5.2, 5.2, -5.3, 5.4, 1.4],
          [16, -4.85, 4.85, -5.6, 5, 1.6],
        ],
        [Z(8.8), Z(10.5), Y(-2.6), X(s * 3.05)],
      ),
    ),
  );
  part('frame-knee', lower(xdrum([0, 0, shinLength], 3.9, 8.4)));
  part(
    'inner-hinge',
    lower(xdrum([-s * 4, 0, shinLength], 2.3, 1.05, s > 0 ? -1 : 1, 12)),
  );
  part('knee-cap', lower(xdrum([s * 4, 0, shinLength], 2.35, 1.1, s, 12)));
  for (const sign of [-1, 1] as const) {
    part(
      'knee-band-' + sign,
      lower(xdrum([sign * 2.57, 0, shinLength], 4.03, 0.76, sign)),
    );
  }
  // The two long flats converge at the ankle. One upper break shoulders
  // the weight under the knee without rounding the sidewall.
  part(
    'calf',
    lower(
      armour(
        [
          [0.25, -6.3, 6.3, -5.65, 5.6, 2.4],
          [17.7, -9.2, 9.2, -9.35, 7.65, 3.3],
          [22.3, -8.95, 8.95, -9.15, 7.5, 3.2],
          [28.5, -5.3, 5.3, -5.55, 4.4, 1.65],
        ],
        [
          at([0, 0, 15.8], [0, 0.11, 1]),
          Y(-4.8),
          at([0, 4.5, 12], [0, 1, -0.12]),
          at([0, 0, 5.3], [0, 0.22, 1]),
          at([0, 1.5, 10], [1, 0, -0.06]),
        ],
      ),
    ),
  );
  part(
    'knee-shield',
    lower(
      armour(
        [
          [14, -3.8, 3.8, 5, 8.6, 0.7],
          [20, -3.9, 3.9, 4, 8.7, 0.78],
          [26.5, -3.3, 3.3, 2, 6.5, 0.65],
          [30.6, -2.7, 2.7, 1.4, 4, 0.55],
        ],
        [Z(20.2), Y(4.8)],
      ),
    ),
  );
  for (let i = 0; i < 3; i++) {
    const z = 17.9 + i * 1.38;
    part(
      'frame-gill-' + i,
      lower(
        tile(
          [s * (9.19 - 0.055 * (z - 17.7)), 1.2, z],
          [s, 0, -0.15],
          3.45,
          0.65,
          0.28,
          0.12,
        ),
      ),
    );
  }
  part(
    'jet-well',
    lower(
      armour(
        [
          [2.5, -2.8, 2.8, -7.4, -3.7, 0.5],
          [15, -3.6, 3.6, -9.65, -5, 0.75],
          [20, -3.55, 3.55, -9.8, -6, 0.55],
          [22, -2.9, 2.9, -9.7, -6, 0.4],
        ],
        [Z(16.55)],
      ),
    ),
  );
  part(
    'ankle-wrap',
    lower(
      armour(
        [
          [0.12, -5.55, 5.55, -5.8, 5.8, 1.65],
          [2.3, -6.79, 6.79, -6.25, 6.27, 2.5],
          [3.55, -6.99, 6.99, -6.39, 6.42, 2.52],
        ],
        [Y(1.2)],
      ),
    ),
  );
  const outlet: AddPart = (name, m) => part(name, lower(m));
  // Different leg pitches, same downward thrust axis in the standing frame.
  const axis: Vec3 = s > 0 ? [0, -0.68, -0.73] : [0, -0.91, -0.41];
  for (const [tag, z, y] of [
    ['low', 7.7, -6.9],
    ['high', 13.3, -8.55],
  ] as const)
    exhaust(
      outlet,
      '-' + tag,
      [0, y, z],
      axis,
      2.42,
      // The well converges more slowly than the lower bell. Keep the
      // full recessed throat beyond the well, including its bottom edge.
      (s > 0 ? 3.6 : 2.35) + (tag === 'low' ? 0.55 : 0),
    );
  part('frame-ankle', xdrum(ankle, 4.1, 9.2));
  const foot: AddPart = (name, m) =>
    part(
      name,
      place(m, {
        at: [ankle[0], ankle[1], 0],
        rot: [0, 0, s > 0 ? -21 : -7],
      }),
    );

  foot(
    'heel',
    armour(
      [
        [0, -5.7, 5.7, -8, 2, 1.6],
        [4, -6, 6, -8, 2, 1.8],
        [9.4, -5, 5, -5.2, 2, 1.2],
      ],
      [X(0), Z(3.2)],
    ),
  );
  foot(
    'toe',
    armour(
      [
        [0, -6.1, 6.1, -1, 14.8, 2.55],
        [3.6, -6, 6, -1, 13.2, 2.55],
        [7.5, -5, 5, 0, 7, 1.4],
      ],
      [X(0.15), Z(1)],
    ),
  );
  foot(
    'vamp',
    armour([
      [3.3, -5.65, 5.65, 6.2, 11.4, 1.5],
      [5.5, -5.65, 5.65, 4.7, 10.85, 1.5],
      [7.9, -5, 5, 3.8, 7.95, 1.15],
    ]),
  );
  foot(
    'instep',
    armour(
      [
        [1.7, -6.8, 6.8, -2, 10.4, 2.2],
        [5, -6.6, 6.6, -2, 9, 2.2],
        [10.5, -5.2, 5.2, -3, 4.5, 1.4],
      ],
      [at([0, 6.8, 7.4], [0, 1, -0.28]), at([0, 3.7, 9.8], [0, 1, -0.33])],
    ),
  );
}
