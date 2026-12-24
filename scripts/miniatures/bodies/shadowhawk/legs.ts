/**
 * Leg armour: deep thighs, chevron knees, stepped shins with open calf
 * pistons, and turned-out feet.
 */
import { prism } from '../concave';
import { add, along, type AddPart, type Point2, type Vec3 } from '../mesh';
import { beam, box, eachSide, sx, xdrum, yaw, type Side } from '../shapes';
import { hull } from '../solids';
import { tenth, TOE_OUT, type ILegJoints } from './layout';

/** |x| of the straight inner face of a shin. */
const INNER = 6.8;

/** Names the two of a pair that do not sit one on each leg. */
const pair = (t: number): string => (t > 0 ? '-a' : '-b');

/** Chamfered sections [z, half width, back depth, front depth] around the bone
 * from a to b. */
const shell = (
  a: Vec3,
  b: Vec3,
  levels: ReadonlyArray<readonly [number, number, number, number]>,
) =>
  hull(
    levels.flatMap(([z, w, back, front]): Vec3[] => {
      const [x, y] = along(a, b, z);
      return [
        [x - w + 1.6, y - back, z],
        [x + w - 1.6, y - back, z],
        [x - w, y - back + 1.8, z],
        [x + w, y - back + 1.8, z],
        [x - w, y + front - 2, z],
        [x + w, y + front - 2, z],
        [x - w + 2, y + front, z],
        [x + w - 2, y + front, z],
      ];
    }),
  );

function thigh({ hip, knee }: ILegJoints, part: AddPart): void {
  // Its centre stays below the leg cut (0.78 of WAIST, gallery/cuts.ts) and its
  // top tucks under the hip plates.
  part(
    'thigh',
    shell(hip, knee, [
      [34.4, 4.6, 4.8, 4.8],
      [39, 5.6, 6.2, 6.4],
      [49, 5.4, 6, 6.2],
      [54, 4.2, 4.4, 4.4],
    ]),
  );
  // Its chamfer continues the thigh's own, so the front reads as one bevel:
  // front = thigh (half width + front) minus plate half width, to 0.1.
  // The top row is drawn in further, under the hip plates.
  part(
    'thigh-plate',
    shell(hip, knee, [
      [37, 3.3, -4, 7.6],
      [40, 4, -4, 8],
      [47, 4.1, -4, 7.6],
      [49.4, 4, -4, 6.6],
    ]),
  );
}

/** A shallow cap with chamfered side edges, a lower step into the shin and a
 * bolt on each side. */
function kneeArmour({ knee }: ILegJoints, part: AddPart): void {
  const at = (dx: number, dy: number, dz: number): Vec3 =>
    add(knee, [dx, dy, dz]);
  // [half width, depth, bottom, top]: every edge of the cap stands upright.
  const cap = [
    [5.2, 2.4, -3.2, 5.8],
    [5.2, 5.4, -3.2, 5.8],
    [3.2, 8.2, -2, 4.6],
  ];
  part(
    'knee-guard',
    hull(
      [-1, 1].flatMap((t) =>
        cap.flatMap(([x, y, z0, z1]) => [at(x * t, y, z0), at(x * t, y, z1)]),
      ),
    ),
  );
  part(
    'knee-step',
    hull(
      [-1, 1].flatMap((t) => [
        at(3.8 * t, 2.4, -2.8),
        at(3.8 * t, 5.2, -2.8),
        at(3 * t, 6.4, -3.4),
        at(3.2 * t, 2.4, -6.4),
        at(2.6 * t, 5.6, -6.2),
      ]),
    ),
  );
  const chevron: Point2[] = [
    [-2.8, 3.9],
    [-0.9, 3.9],
    [0, 2.3],
    [0.9, 3.9],
    [2.8, 3.9],
    [0, -1.3],
  ];
  part(
    'knee-chevron',
    prism(
      chevron.map(([x, z]): Point2 => [knee[0] + x, knee[2] + z]),
      knee[1] + 7.8,
      knee[1] + 9.5,
    ),
  );
  for (const t of [1, -1] as const) {
    const end = pair(t);
    part('knee-hub' + end, xdrum(add(knee, [t * 4.8, 0, 0]), 2.6, 2, t, 8));
    // A square bolt head on the cap side, so it does not pair with the round
    // hub behind it.
    part(
      'knee-bolt' + end,
      box(
        knee[0] + t * 5.5 - 0.6,
        knee[0] + t * 5.5 + 0.6,
        knee[1] + 2.9,
        knee[1] + 5.1,
        knee[2] + 0.2,
        knee[2] + 2.6,
        0.3,
      ),
    );
  }
}

/** Straight inner side, sloped outer side: two plates with a recessed core
 * between them, the upper set back from the lower. */
function shin(s: Side, { knee, ankle }: ILegJoints, part: AddPart): void {
  // [z, outer half width, back depth, front depth]
  const levels = [
    [10.8, 6.6, 5.6, 7.4],
    [27, 4.7, 4.6, 5],
    [30.8, 4.4, 4, 3.8],
  ];
  const level = (z: number): number[] => {
    const i = z <= levels[1][0] ? 0 : 1;
    const [a, b] = [levels[i], levels[i + 1]];
    const t = (z - a[0]) / (b[0] - a[0]);
    return [1, 2, 3].map((k) => a[k] + (b[k] - a[k]) * t);
  };
  const greave = (zs: number[], inset = 0, setBack = 0) =>
    hull(
      zs.flatMap((z): Vec3[] => {
        const [wo, back, front0] = level(z);
        const front = front0 - setBack - inset;
        const [x, y] = along(knee, ankle, z);
        const i = s * (INNER + inset);
        const o = x + s * (wo - inset);
        const b = back - inset;
        return [
          [i + s * 1.2, y - b, z],
          [o - s * 1.6, y - b, z],
          [i, y - b + 1.4, z],
          [o, y - b + 1.8, z],
          [i, y + front - 1.4, z],
          [o, y + front - 2, z],
          [i + s * 1.2, y + front, z],
          [o - s * 2, y + front, z],
        ];
      }),
    );
  part('greave', greave([21.6, levels[1][0], levels[2][0]], 0, 0.6));
  part('greave-core', greave([18.8, 22.6], 1.3, 0.6));
  part('greave-low', greave([levels[0][0], 19.8]));
  // Stepped outer slab: the lower plate stands further out than the upper.
  const outer = (z: number): number =>
    Math.abs(along(knee, ankle, z)[0]) + level(z)[0];
  // [suffix, bottom, top, how far it stands out from the shin at its bottom]
  const slabs: Array<[string, number, number, number]> = [
    ['-low', 12.4, 18.2, 0.9],
    ['-high', 18, 24.4, 0.6],
  ];
  for (const [end, z0, z1, proud] of slabs) {
    const x1 = outer(z0) + proud;
    const y = along(knee, ankle, (z0 + z1) / 2)[1];
    part(
      'shin-slab' + end,
      box(...sx(s, x1 - 3, x1), y - 3.6, y + 4.2, z0, z1, 0.6),
    );
  }
}

/** Two open pistons behind the shin, each a rod in a thicker sleeve, held by a
 * lug at each end. */
function calf({ knee, ankle }: ILegJoints, part: AddPart): void {
  const rear = (z: number, dx: number, d: number): Vec3 => {
    const [x, y] = along(knee, ankle, z);
    return [x + dx, y - d, z];
  };
  // Both ends of a rod: [z, depth behind the bone].
  const top = [27, 6.8] as const;
  const bottom = [13, 8.4] as const;
  // The sleeve starts on the rod: its depth there, to 0.1.
  const sleeveZ = 19.4;
  const [, onRod] = along(
    [0, top[1], top[0]],
    [0, bottom[1], bottom[0]],
    sleeveZ,
  );
  const sleeveDepth = tenth(onRod);
  for (const t of [1, -1]) {
    const end = pair(t);
    const x = 2.3 * t;
    const lowEnd = rear(bottom[0], x, bottom[1]);
    part(
      'calf-rod' + end,
      beam(rear(top[0], x, top[1]), lowEnd, [1.8, 1.8], [1.8, 1.8], 0.5),
    );
    part(
      'calf-sleeve' + end,
      beam(rear(sleeveZ, x, sleeveDepth), lowEnd, [3, 3], [3, 3], 0.9),
    );
  }
  for (const [end, [z, d]] of [
    ['-top', top],
    ['-bottom', bottom],
  ] as const) {
    const [x, y] = along(knee, ankle, z);
    part(
      'calf-lug' + end,
      box(x - 3.8, x + 3.8, y - d - 1, y - 3.6, z - 1.1, z + 1.1, 0.4),
    );
  }
}

/** Built straight, then turned out about the ankle. */
function foot(s: Side, { ankle }: ILegJoints, part: AddPart): void {
  const [ax, ay] = ankle;
  const turnedOut: AddPart = (name, mesh) =>
    part(name, yaw(mesh, ax, ay, s * TOE_OUT));
  const symmetric = (list: Vec3[]) =>
    hull(
      list.flatMap(([dx, dy, z]): Vec3[] => [
        [ax - dx, ay + dy, z],
        [ax + dx, ay + dy, z],
      ]),
    );
  // The sole's plan, the same on the ground and on top.
  const sole: Point2[] = [
    [5.2, -7.6],
    [6.6, -5.6],
    [6.6, 8],
    [4.8, 11],
    [2.2, 14.6],
  ];
  turnedOut(
    'sole',
    symmetric(
      [0, 2.8].flatMap((z) => sole.map(([dx, dy]): Vec3 => [dx, dy, z])),
    ),
  );
  turnedOut(
    'instep',
    symmetric([
      [5.6, -6, 2.2],
      [5.6, 7.6, 2.2],
      [4.6, -5, 7.4],
      [3.8, 4.4, 7.8],
      [3, -3.6, 9.4],
      [3, 3, 9.4],
    ]),
  );
  turnedOut(
    'toe-cap',
    symmetric([
      [5.9, 6, 2.7],
      [5.9, 9.4, 2.7],
      [2.2, 14.2, 2.7],
      [5.4, 6, 6.2],
      [4, 9.4, 5.4],
      [1.6, 13.2, 4],
    ]),
  );
  // The heel's back corner stands upright.
  const [heel, aft] = [3.6, -10.6];
  turnedOut(
    'heel-block',
    symmetric([
      [heel, aft, 0],
      [4, -7, 0],
      [heel, aft, 3.2],
      [4, -6, 5.6],
      [2.8, -8.8, 5.4],
    ]),
  );
  const flank: Vec3[] = [
    [5.8, -3.6, 0.6],
    [7.6, -2.8, 0.6],
    [5.8, 5.6, 0.6],
    [7.6, 4.8, 0.6],
    [5.8, -2.4, 6],
    [6.8, -1.8, 4.6],
    [5.8, 3.4, 6],
    [6.8, 3, 4.6],
  ];
  for (const t of [-1, 1])
    turnedOut(
      'foot-flank' + pair(t),
      hull(flank.map(([dx, dy, z]): Vec3 => [ax + t * dx, ay + dy, z])),
    );
}

export function legs(joints: Record<Side, ILegJoints>, part: AddPart): void {
  eachSide((s, tag) => {
    const n: AddPart = (name, mesh) => part(name + tag, mesh);
    thigh(joints[s], n);
    kneeArmour(joints[s], n);
    shin(s, joints[s], n);
    calf(joints[s], n);
    foot(s, joints[s], n);
  });
}
