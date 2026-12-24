import {
  add as offset,
  mul,
  sub,
  unit,
  type AddPart,
  type Mesh,
  type Point2,
  type Vec3,
} from '../mesh';
import { at, loft, Y, Z } from '../sculpt';
import { ball, type Side, xdrum } from '../shapes';
import { place } from '../solids';
import { foot } from './feet';
import {
  band,
  grille,
  limb,
  pair,
  profile,
  shell,
  slab,
  slotted,
  solid,
} from './forms';

const LINK = 23;
/** Width, depth and length factors of the armour. */
const THIGH: Vec3 = [1.12, 1.18, 1];
const SHIN: Vec3 = [0.96, 1.08, 1];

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

export function leg(add: AddPart, s: Side): void {
  const part: AddPart = (name, m) => add((s > 0 ? 'rl-' : 'll-') + name, m);
  // The left leg leads.
  const lead = s < 0;
  const hip: Vec3 = [13 * s, 0, 51];
  const ankle: Vec3 = lead ? [-21.4, 9.4, 8.6] : [21.4, -9.6, 8.6];
  const knee = kneePoint(hip, ankle, 17.4 * s);
  const bulky = (a: Vec3, b: Vec3, scale: Vec3) => {
    const set = limb(a, b, s);
    return (m: Mesh): Mesh => set(place(m, { scale }));
  };
  thigh(part, bulky(knee, hip, THIGH), s);
  part('frame-knee', xdrum(knee, 4.2, 10.2, s, 24));
  part('knee-pin', xdrum(knee, 2.2, 11, s, 16));
  // The kneecap stands halfway between the lean of thigh and shin.
  const lean = unit(offset(unit(sub(knee, ankle)), unit(sub(hip, knee))));
  kneecap(part, bulky(sub(knee, mul(lean, LINK)), knee, SHIN));
  shin(part, bulky(ankle, knee, SHIN));
  // Slot in the front plate of the leading thigh only.
  if (lead)
    grille(
      (name, m) => part(name, bulky(knee, hip, THIGH)(m)),
      'thigh-port',
      [0.8, 8.55, 17.4],
      [0, 1, 0],
      [1.8, 3.6],
    );
  part('frame-ankle', ball([ankle[0], ankle[1], 8], 4.6, 16));
  foot(part, ankle, s);
}

type Place = (m: Mesh) => Mesh;

/** Rounded thigh under a ribbed strap that starts behind the hip. */
function thigh(part: AddPart, set: Place, s: Side): void {
  part('frame-hip', xdrum([13.2 * s, 0, 51], 5.8, 11.4, s, 24));
  part('frame-hip-ball', ball([15.4 * s, 0, 51], 6, 20));
  part('hip-cap', xdrum([21 * s, 0, 51], 2.4, 1.2, s, 20));
  part(
    'thigh',
    set(
      shell(
        [
          [2, -3.8, 3.8, -4.4, 3.6, 1.8],
          [5.6, -5, 5.2, -6.4, 4.6, 2.6],
          [9.4, -5.5, 5.7, -7.2, 5, 2.9],
          [14, -5.4, 5.6, -7, 5, 2.9],
          [18, -4.6, 4.8, -5.6, 4.6, 2.5],
          [21, -3.4, 3.6, -3.6, 3.4, 1.6],
        ],
        { cuts: [Z(11.4), Y(-1.4)], gap: 0.3, bevel: 0.35 },
      ),
    ),
  );
  const strap: Point2[][] = [
    [
      [-7, 17.4],
      [-7.4, 21.4],
    ],
    [
      [-7.4, 21.7],
      [-6.7, 25.4],
    ],
    [
      [-6.6, 25.7],
      [-4, 28.5],
    ],
    [
      [-3.8, 28.7],
      [0.2, 29.8],
    ],
    [
      [0.5, 29.8],
      [4.6, 28.7],
    ],
    [
      [4.8, 28.5],
      [7.3, 25.6],
    ],
    [
      [7.5, 25.2],
      [8.4, 20.8],
    ],
    [
      [8.4, 20.4],
      [8.6, 14.4],
    ],
    [
      [8.6, 14],
      [8, 9.4],
      [6.6, 6],
    ],
  ];
  // Dark bed that closes the space between the plates and the leg.
  part(
    'frame-thigh-bed',
    set(
      profile(-3.5, 3.9, [
        [1, 27],
        [5.6, 25.4],
        [7.1, 21],
        [7.4, 14.6],
        [6.6, 9.6],
        [1, 9],
      ]),
    ),
  );
  strap.forEach((plate, i) =>
    part(
      `strap-${i}`,
      set(
        band(-4, 4.4, plate, [0, i < 7 ? 21.6 : 12], {
          thick: 5,
          crown: 0.8,
          edge: 1.1,
        }),
      ),
    ),
  );
}

/** Kneecap with an upright notch, close to the leg. */
function kneecap(part: AddPart, set: Place): void {
  const cap = slotted(
    solid(
      [-4.4, 4.4, 1.2, 8.6, 18.6, 29.6],
      [
        at([0, 8.6, 27], [0, 0.6, 0.8]),
        at([0, 8.6, 21.2], [0, 0.66, -0.75]),
        ...pair([2.8, 8.6, 0], [0.72, 0.7, 0]),
        ...pair([4.4, 0, 28.2], [0.7, 0, 0.7]),
      ],
      { bevel: 0 },
    ).flat(),
    { x: [-0.65, 0.65], z: [23.8, 28], from: 5 },
    { depth: 0.8 },
  );
  part('kneecap', set(cap.armor));
  part('frame-kneecap-bed', set(cap.bed));
}

function shin(part: AddPart, set: Place): void {
  // Front plate with a cut-out below the knee and an upright seam.
  const front = slotted(
    loft([
      [2.6, -4.2, 4.2, -5, 4.4, 1.4],
      [8, -4.6, 4.6, -6.4, 5.4, 1.4],
      [17.6, -4.6, 4.8, -6.4, 6.4, 1.4],
      [20.6, -4, 4.2, -5.2, 5.6, 1.4],
    ]),
    { x: [-1.5, 1.5], z: [16.2, 18], from: 2 },
    { cuts: [at([1.5, 0, 0], [1, 0, 0])], depth: 0.75 },
  );
  part('shin', set(front.armor));
  part('frame-shin-bed', set(front.bed));
  // An upper and a lower plate cover each side of the calf.
  for (const e of [-1, 1]) {
    const tag = e > 0 ? 'out' : 'in';
    part(
      'calf-' + tag,
      set(
        slab(3.2 * e, 6 * e, [
          [-7, 13],
          [2.4, 12.6],
          [4.6, 14.6],
          [3.4, 20.2],
          [0, 22.4],
          [-5.4, 21],
        ]),
      ),
    );
    part(
      'flare-' + tag,
      set(
        slab(2.6 * e, 6.9 * e, [
          [-6.2, 3],
          [2, 2.8],
          [3.6, 5],
          [2.6, 11.4],
          [-0.8, 13.6],
          [-7, 13.4],
          [-9, 9.4],
        ]),
      ),
    );
  }
  part(
    'calf-back',
    set(
      shell(
        [
          [4.4, -2.7, 2.7, -8.4, -4, 0.8],
          [9.6, -2.7, 2.7, -9.8, -4, 0.8],
          [19, -2.7, 2.7, -7.4, -4, 0.8],
        ],
        { cuts: [Z(13.6)], gap: 0.3 },
      ),
    ),
  );
}
