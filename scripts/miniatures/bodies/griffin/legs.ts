import { type AddPart, type Vec3, sub } from '../mesh';
import { alongLine } from '../plates';
import { at, loft, sym, X, Y, Z } from '../sculpt';
import { type Side, xdrum, extrude, facePart, ring } from '../shapes';
import { place } from '../solids';
import { armor } from './panel';

const shin = 26.9,
  thigh = 20;

// Intersect the two link spheres at a chosen lateral knee position.
// Of the two solutions take the forward bend.
function kneeAt(hip: Vec3, ankle: Vec3, x: number): Vec3 {
  const [, dy, dz] = sub(hip, ankle);
  const d = Math.hypot(dy, dz);
  const a = shin ** 2 - (x - ankle[0]) ** 2;
  const b = thigh ** 2 - (x - hip[0]) ** 2;
  const reach = (d * d + a - b) / (2 * d);
  const bend = Math.sqrt(a - reach * reach);
  return [
    x,
    ankle[1] + (dy * reach + dz * bend) / d,
    ankle[2] + (dz * reach - dy * bend) / d,
  ];
}

export function leg(add: AddPart, s: Side): void {
  const part: AddPart = (name, m) => add((s > 0 ? 'rl-' : 'll-') + name, m);
  const hip: Vec3 = [s * 10, -s * 3.5, 49.5],
    ankle: Vec3 = [s > 0 ? 16.4 : -19, s > 0 ? -19 : 15, 7.9];
  const knee = kneeAt(hip, ankle, s > 0 ? 15.4 : -14.5);
  const angle = s > 0 ? 28 : 4;
  const yaw = (angle * Math.PI) / 180;
  const front: Vec3 = [Math.sin(yaw), Math.cos(yaw), 0];
  const upper = alongLine(knee, hip, front),
    lower = alongLine(ankle, knee, front);
  const foot: AddPart = (name, m) =>
    part(name, place(m, { at: [ankle[0], ankle[1], 0], rot: [0, 0, -angle] }));
  part('frame-hip', xdrum([s * 6.8, -s * 2, 48.9], 4.9, 9, s));
  part(
    'thigh',
    upper(
      armor(
        loft([
          [2, -4.8, 4.8, -5.1, 5.4, 1.7],
          [6, -5.35, 5.35, -5.8, 6.15, 1.65],
          [16, -5.6, 5.6, -6.35, 6.15, 1.75],
          [19.5, -4.8, 4.8, -5.5, 5.2, 1.7],
        ]),
        [Z(5.16), X(s * 2.39), Y(-3.78)],
      ),
    ),
  );
  part(
    'hip',
    upper(
      armor(
        loft([
          [12.65, -4.9, 6.1, -5.9, 6.6, 2.4],
          [15.7, -5.7, 7.95, -7.1, 7.65, 2.1],
          [19.6, -5.7, 7.9, -7.1, 7.65, 2.1],
          [24.5, -3.6, 4.5, -4.2, 4.4, 1.45],
        ]).map(([x, y, z]) => [x * s, y, z]),
        [at([s * 2, 0, 19], [s * 0.68, 0, 1]), X(s * 5.28)],
      ),
    ),
  );
  part('frame-knee', lower(xdrum([0, 0, shin], 4.15, 10.35, s)));
  part(
    'knee-bearing',
    lower(
      facePart([s * 4.7, 0, shin], [s, 0, 0], ring(1.74, 3.44, 1.17, 0.25, 12)),
    ),
  );
  part('axle', lower(xdrum([s * 5.35, 0, shin], 1.31, 1.65, s, 10)));
  part(
    'knee',
    lower(
      armor(
        loft([
          [17.4, -3.4, 3.4, 2.5, 7.7, 1],
          [19, -4.15, 4.15, 1, 8.95, 1.2],
          [23.2, -4.35, 4.35, 1, 8.95, 1.2],
          [29, -4.4, 4.4, 0.3, 7.4, 1.15],
          [30.45, -3.45, 3.45, 0.4, 6.4, 0.95],
        ]),
        [Z(23.32)],
      ),
    ),
  );
  part('knee-pin', lower(xdrum([0, 8.49, 18.95], 1.41, 2.25, s, 12)));
  part(
    'knee-latch',
    lower(
      facePart(
        [0, 8.72, 24.27],
        [0, 1, 0.218],
        extrude(
          [
            [-1.8, -0.99],
            [1.8, -0.99],
            [1.48, 0.39],
            [0.91, 1],
            [-0.91, 1],
            [-1.48, 0.39],
          ],
          -0.44,
          0.45,
          0.2,
        ),
      ),
    ),
  );
  part(
    'cheek',
    lower(
      facePart(
        [s * 7.28, -0.32, 17.2],
        [s, 0, 0],
        extrude(
          [
            [-5.2, -2.6],
            [-1.6, -5.36],
            [3.8, -4.45],
            [5.53, -2.76],
            [5.53, 2.85],
            [2.55, 5.28],
            [-3.5, 4.46],
            [-5.2, 2.6],
          ],
          -1.2,
          0.69,
          0.49,
        ),
      ),
    ),
  );
  part(
    'calf',
    lower(
      armor(
        loft([
          [6.6, -5.55, 5.55, -6, 5.85, 1.8],
          [12.85, -7.4, 7.4, -8.2, 7.6, 1.42],
          [21.8, -7.4, 7.4, -8.2, 7.6, 1.42],
          [25.7, -5.55, 5.55, -5.8, 4.5, 1.9],
        ]),
        [X(-4.69), X(4.69), at([0, 0, 10.82], [0, 0.36, 1])],
      ),
    ),
  );
  part(
    'greave',
    lower(
      armor(
        loft([
          [0.75, -5.05, 5.05, -3.98, 5.45, 1.4],
          [9.1, -5.1, 5.1, -5.5, 5.7, 1.45],
        ]),
        [X(-2.82), X(2.82)],
      ),
    ),
  );
  foot(
    'instep',
    armor(
      loft([
        [3.25, -5.82, 5.82, 4.16, 8.19, 0.67],
        [6.95, -6.24, 6.24, 3.72, 6.74, 0.79],
      ]),
      [at([3, 6, 4], [1, 0, -0.34]), at([-3, 6, 4], [1, 0, 0.34])],
    ),
  );
  foot('frame-ankle', xdrum([0, 0, ankle[2]], 3.65, 8.6, s));
  foot(
    'heel',
    armor(
      loft([
        [0, -6.6, 6.6, -8.2, 5.6, 1.6],
        [3.2, -6.7, 6.7, -8.2, 6.5, 1.5],
        [6.9, -6.3, 6.3, -6.3, 6.6, 1.45],
      ]),
      [Z(2.36), Y(-4.4), X(5.19 * s)],
    ),
  );
  foot(
    'toe',
    armor(
      sym([
        [6.4, 3.4, 0],
        [5.25, 13.4, 0],
        [5.25, 13.4, 1.55],
        [6.1, 5.6, 5.1],
        [4.1, 5, 5.9],
        [4.1, 13.4, 2.55],
        [6.1, 3.4, 4.1],
      ]),
      [X(0), Z(0.89)],
    ),
  );
}
