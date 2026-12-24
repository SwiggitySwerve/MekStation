import { add, along, lerp, type AddPart, type Mesh, type Vec3 } from '../mesh';
import { beam, box, mx, slab, xdrum, zdrum, type Side } from '../shapes';
import { hull } from '../solids';
import { WAIST, sym } from './layout';

const HIP: Vec3 = [7.6, 0, 48.2];
const KNEE: Vec3 = [11.4, 5.4, 32.4];
const ANKLE: Vec3 = [13.6, -2.4, 9.4];
/** Mid-stride: left foot ahead, right foot behind. */
const STANCE = { 1: -6.6, [-1]: 6.4 } as Record<Side, number>;
export function hips(part: AddPart): void {
  part('waist-core', zdrum([0, 0, WAIST], 4.2, 6, 8));
  part('waist-ring', zdrum([0, 0, WAIST - 0.4], 7.4, 2.8, 8));
  part(
    'pelvis',
    slab(
      [
        [43.4, -3, 3, -3.8, 4.2],
        [47.4, -4.6, 4.6, -5.6, 5.8],
        [52, -7.6, 7.6, -5.8, 6.2],
        [54.8, -6.6, 6.6, -5, 5.4],
      ],
      1.4,
    ),
  );
  part(
    'front-skirt',
    sym([
      [4, 5.6, 54],
      [3.8, 8.2, 52.6],
      [2.6, 7.2, 43.4],
      [2.6, 4, 43.4],
    ]),
  );
}

function legJoints(s: Side): Record<'hip' | 'knee' | 'ankle', Vec3> {
  const m = mx(s);
  const dy = STANCE[s];
  return {
    hip: m(HIP),
    knee: add(m(KNEE), [0, dy * 0.55, 0]),
    ankle: add(m(ANKLE), [0, dy, 0]),
  };
}
const KNEE_FACE = 6.2;
const SHIN = { z: 20.6, out: 6.6 };
const shinAt = (s: Side): Vec3 => {
  const { knee, ankle } = legJoints(s);
  return add(along(knee, ankle, SHIN.z), [0, SHIN.out, 0]);
};
export function leg(part: AddPart, s: Side): void {
  const sec = s > 0 ? 'rl' : 'll';
  const { hip, knee, ankle } = legJoints(s);
  const n = (x: string): string => `${sec}-${x}`;
  part(n('hip'), xdrum([hip[0] + 1.4 * s, hip[1], hip[2]], 3.3, 5.6, s, 8));
  part(n('thigh-core'), beam(hip, knee, [5, 5.4]));
  part(
    n('thigh'),
    beam(lerp(hip, knee, 0.16), lerp(hip, knee, 0.84), [7, 8.4], [7, 7.6], 1.8),
  );
  part(n('knee'), xdrum([knee[0] + 0.3 * s, knee[1], knee[2]], 3.5, 9, s, 8));
  part(
    n('knee-pin'),
    xdrum([knee[0] + 4.9 * s, knee[1], knee[2]], 2.2, 1.8, s, 8),
  );
  // Two flat gun plates: knee guard and shin guard.
  const guard = (c: Vec3, up: number, down: number, back: number): Mesh =>
    hull(
      [-1, 1].flatMap((i): Vec3[] => [
        [c[0] + i * 4.15, c[1], c[2] + 3.55],
        [c[0] + i * 4.15, c[1], c[2] - 3.55],
        [c[0] + i * 4.4, c[1] - 1, c[2] + 3.9],
        [c[0] + i * 4.4, c[1] - 1, c[2] - 3.9],
        [c[0] + i * 3, c[1] - back, c[2] + up],
        [c[0] + i * 3, c[1] - back, c[2] - down],
      ]),
    );
  part(
    n('knee-guard'),
    guard([knee[0], knee[1] + KNEE_FACE, knee[2] + 0.2], 6, 4.2, 4.4),
  );
  part(n('shin-core'), beam(knee, ankle, [4.6, 5]));
  part(
    n('greave'),
    beam(
      lerp(knee, ankle, 0.16),
      lerp(knee, ankle, 0.88),
      [7.8, 8],
      [6.2, 6.4],
      1.6,
    ),
  );
  part(n('shin-guard'), guard(shinAt(s), 4.8, 7.4, 4.6));
  // A slim actuator runs down the back of the calf beside the greave.
  const piston = (t: number): Vec3 =>
    add(lerp(knee, ankle, t), [s * 1.8, -3.35, 0]);
  part(n('piston'), beam(piston(0.22), piston(0.84), [1.8, 2.2]));
  part(n('cylinder'), beam(piston(0.24), piston(0.52), [2.6, 3.2]));
  part(
    n('ankle-pin'),
    xdrum([ankle[0] + 4.6 * s, ankle[1], ankle[2]], 2.1, 1.6, s, 8),
  );
  part(
    n('ankle'),
    xdrum([ankle[0] + 0.2 * s, ankle[1], ankle[2]], 3.2, 8.4, s, 8),
  );
  // Runner's foot: long split toes, a short raised heel on a skid.
  const [ax, ay] = [ankle[0] + 0.3 * s, ankle[1]];
  part(
    n('foot'),
    slab(
      [
        [1.4, ax - 5.2, ax + 5.2, ay - 4, ay + 7],
        [4.4, ax - 5, ax + 5, ay - 4.4, ay + 6],
        [8, ax - 3.6, ax + 3.6, ay - 3.4, ay + 2.6],
      ],
      1.4,
    ),
  );
  part(n('instep'), box(ax - 4.4, ax + 4.4, ay + 1, ay + 6.4, 4.4, 7.4, 0.8));
  for (const i of [-1, 1])
    part(
      n(`toe${i}`),
      hull(
        [-1, 1].flatMap((k): Vec3[] => {
          const x = ax + i * 2.9 + k * 2.3;
          return [
            [x, ay + 3, 0],
            [x, ay + 14, 0],
            [x, ay + 14, 2],
            [x, ay + 10.4, 4],
            [x, ay + 4, 6],
          ];
        }),
      ),
    );
  part(
    n('heel'),
    hull(
      [-1, 1].flatMap((i): Vec3[] => [
        [ax + i * 3, ay - 2, 0],
        [ax + i * 3, ay - 7, 0],
        [ax + i * 3, ay - 7.6, 2.4],
        [ax + i * 3, ay - 4, 5.6],
        [ax + i * 3, ay - 1, 4],
      ]),
    ),
  );
}
