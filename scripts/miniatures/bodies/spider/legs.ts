import { type AddPart, type Vec3, mul, sub } from '../mesh';
import { alongLine, bevelled, inset, planesOf } from '../plates';
import { at, loft, plates, tile, X, Y, Z, neg } from '../sculpt';
import { facePart, type Side } from '../shapes';
import { lathe } from '../solids';
import { oval } from './forms';
import { lowerLeg, shin } from './lowerLeg';
import { limbScale, segment } from './segments';

// Solve in the sagittal plane after subtracting the lateral reach from
// each link. Both sides use identical joint-to-joint lengths.
const thigh = 24.5;
function bentKnee(hip: Vec3, ankle: Vec3, x: number): Vec3 {
  const [, dy, dz] = sub(hip, ankle);
  const d = Math.hypot(dy, dz);
  const a = (limbScale * shin) ** 2 - (x - ankle[0]) ** 2,
    b = (limbScale * thigh) ** 2 - (x - hip[0]) ** 2;
  const reach = (d * d + a - b) / (2 * d);
  const bend = Math.sqrt(a - reach * reach);
  return [
    x,
    ankle[1] + (reach * dy + bend * dz) / d,
    ankle[2] + (reach * dz - bend * dy) / d,
  ];
}

export function leg(add: AddPart, s: Side): void {
  const part: AddPart = (name, m) => add((s > 0 ? 'rl-' : 'll-') + name, m);
  const hip = mul([9.6 * s, 1.3 * s, 52.5], limbScale),
    ankle = mul([19 * s, s > 0 ? -15 : 7, 6], limbScale);
  const knee = bentKnee(hip, ankle, s * 15.3 * limbScale);
  const upper = segment(knee, hip);
  part(
    'frame-hip',
    oval(
      mul([8.35 * s, 0.55 * s, 52.5], limbScale),
      mul([4.75, 3.08, 4.54], limbScale),
    ),
  );
  // Carry the armour inwards over the hip, leaving a narrow joint line.
  const sideX = (z: number) => 5.9 + 0.13 * (z - 19.5);
  const thighHull = loft([
    [2.65, -4.25, 4.25, -4.55, 3.95, 1.65],
    [5.5, -4.65, 4.65, -5.2, 4.45, 1.7],
    [19.5, -5.35, sideX(19.5), -6.75, 5.8, 1.58],
    ...Array.from(
      { length: 11 },
      (_, i): [number, number, number, number, number, number] => {
        const a = (i * Math.PI) / 21,
          z = thigh - 0.24 + 6.55 * Math.sin(a),
          r = 6.45 * Math.cos(a);
        return [
          z,
          -3.5,
          sideX(z),
          -0.52 - r,
          -0.52 + r,
          Math.min(1.55, r * 0.55),
        ];
      },
    ),
  ]).map(([x, y, z]): Vec3 => [s * x, y, z]);
  const axes = alongLine(
    knee,
    hip,
  )([
    [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
  ])[0];
  const inward = (p: Vec3) => s * (knee[0] - p[0]);
  // The leading leg is pitched farther back under the joint. Compensate
  // at the inner lip so both caps show the same sliver of the hip.
  const inside = at(
    [s > 0 ? -1.93 : 1.28, 0, thigh],
    [inward(axes[0]), inward(axes[1]), inward(axes[2]) + 0.18],
  );
  const normal: Vec3 = [s, 0, -0.13];
  const outer = at([s * sideX(21), 0, 21], normal);
  // Tangent cuts around an ellipsoid roll the shell over the hip in both
  // directions. The lower front stays planar for the thigh mount.
  const capZ = thigh - 0.8;
  const crown = [0.24, 0.58, 0.91, 1.25].flatMap((elevation) =>
    Array.from({ length: 12 }, (_, i) => {
      const azimuth = (i * Math.PI) / 6;
      const x = s * Math.cos(azimuth) * Math.cos(elevation),
        y = Math.sin(azimuth) * Math.cos(elevation),
        z = Math.sin(elevation);
      return at(
        [s * 2.05 + 4.54 * x, -0.52 + 6.65 * y, capZ + 6.02 * z],
        [x / 4.54, y / 6.65, z / 6.02],
      );
    }),
  );
  const planes = [
    Z(capZ + 6.02),
    ...planesOf(thighHull),
    inside,
    ...crown,
    at([s * 3.9, 5.62, 19.5], [0.48 * s, 1, 0.02]),
    at([s * 5.36, 4.27, 19.5], [s, 0.5, -0.095]),
    at([s * 0.2, 5.88, 21], [-0.47 * s, 1, 0.19]),
    at([s * 0.15, 5.17, 24], [-0.66 * s, 1, 0.37]),
  ];
  // Half-ellipses follow the leg axis from the skirt to the hip socket.
  // Their round edge meets the inside of the armoured shell below the ball.
  const inner = [
    [3, 4.07, 3.54],
    [6, 4.7, 4.29],
    [10, 5.12, 4.7],
    [15, 5.34, 5.12],
    // Ease the inner edge into the hip without a ledge under the ball.
    [17, 5.14, 4.82],
    [19, 4.78, 4.26],
    [20.6, 4.27, 3.69],
    [22, 3.53, 3.08],
    [23.4, 2.13, 2.45],
  ].flatMap(([z, width, depth]) =>
    Array.from({ length: 11 }, (_, i): Vec3 => {
      const angle = (Math.PI * i) / 10;
      return [-s * width * Math.sin(angle), depth * Math.cos(angle) - 0.43, z];
    }),
  );
  const lowerHull = [...thighHull, ...inner];
  const lowerPlanes = [...planesOf(lowerHull), outer];
  const muscle = planesOf(inner);
  part('frame-thigh', upper(bevelled(inset(planes, 0.6), 0.25)));
  part('inner-thigh', upper(bevelled([...muscle, neg(Z(12.06))], 0.44)));
  part(
    'frame-thigh-liner',
    upper(bevelled([...inset(muscle, 0.53), Z(13.3)], 0.23)),
  );
  const band = [neg(Z(8.45)), Z(11.7), neg(Y(2.6))];
  for (let i = 0; i < 4; i++) {
    const x = (i - 2) * 2.46;
    part(
      'scale-' + i,
      upper(
        bevelled(
          [...lowerPlanes, ...band, neg(X(x + 0.11)), X(x + 2.35)],
          0.33,
        ),
      ),
    );
  }
  part(
    'band-back',
    upper(bevelled([...lowerPlanes, neg(Z(8.4)), Z(11.75), Y(2.31)], 0.38)),
  );
  part('thigh', upper(bevelled([...planes, outer, neg(Z(12.06))], 0.64)));
  const boss: Vec3 = [s * (sideX(21) - 0.45), -0.7, 21];
  part(
    'frame-roundel',
    upper(
      facePart(
        boss,
        normal,
        lathe(
          [
            [0, 0],
            [1.92, 0],
            [1.92, 0.55],
            [1.68, 0.76],
            [0, 0.76],
          ],
          24,
        ),
      ),
    ),
  );
  part(
    'roundel',
    upper(
      facePart(
        boss,
        normal,
        lathe(
          [
            [0, 0.4],
            [1.31, 0.4],
            [1.31, 0.77],
            [1.09, 1],
            [0, 1],
          ],
          24,
        ),
      ),
    ),
  );
  part(
    'frame-slot',
    upper(
      tile([s * sideX(24.78), -0.85, 24.78], normal, 4.04, 0.81, 0.025, 0.12),
    ),
  );
  const hatch = [
    Y(-3.2),
    neg(Z(13.45)),
    Z(21.72),
    at([s * 3.82, 0, 0], [s, 0, 0]),
    at([s * 0.56, 0, 0], [-s, 0, 0]),
  ];
  part(
    'frame-access',
    upper(bevelled([...inset(planes, -0.24), ...hatch], 0.38)),
  );
  part(
    'access',
    upper(bevelled([...inset(planes, -0.53), ...inset(hatch, 0.38)], 0.42)),
  );
  part(
    'knee-skirt',
    upper(
      plates(lowerHull, {
        keep: [outer, Z(8.1), neg(at([0, -3, 3.95], [0, 0.46, 1]))],
        bevel: 0.52,
      }),
    ),
  );
  lowerLeg(part, knee, ankle, s);
}
