import { bounds } from '../measure';
import { add, mul, type AddPart, type Mesh, type Vec3 } from '../mesh';
import { box, extrude, pairs, slab, turned, xdrum } from '../shapes';
import { block, hull, lathe, place } from '../solids';
/** New armour in the common kit frame. Broad faces and gaps keep the
 * louvres legible on the reduced board mesh. */
import { LEG_SPLIT } from './print';

function rail(
  a: Vec3,
  b: Vec3,
  side: Vec3,
  up: Vec3,
  half: number,
  lo: number,
  hi: number,
) {
  const pts: Vec3[] = [];
  for (const p of [a, b])
    for (const s of [-half, half])
      for (const n of [lo, hi]) pts.push(add(add(p, mul(side, s)), mul(up, n)));
  return hull(pts);
}

export function cockpit(head: Mesh, part: AddPart) {
  const n: Vec3 = [0, Math.SQRT1_2, Math.SQRT1_2],
    s: Vec3 = [0, -Math.SQRT1_2, Math.SQRT1_2];
  const foot = (x: number): Vec3 => [x, 4.1, 38],
    top = (x: number): Vec3 => [x, 2.7, 39.4];
  part('canopy-base', rail(foot(-2), foot(2), s, n, 0.3, -0.35, 0.3));
  part('canopy-top', rail(top(-2), top(2), s, n, 0.3, -0.35, 0.3));
  pairs(part)(
    'canopy-side',
    rail(foot(1.75), top(1.75), [1, 0, 0], n, 0.28, -0.35, 0.26),
  );
  const roof = bounds(head).hi[2];
  part(
    'dome',
    turned(
      [0, -1.4, roof],
      [
        [0, -1.8],
        [1.55, -1.8],
        [1.55, -0.8],
        [0.95, 0],
        [0, 0],
      ],
      8,
    ),
  );
}

export function torsoArmour(part: AddPart) {
  const pair = pairs(part);
  pair('neck-rail', box(2.34, 3.4, -5.7, 2.6, 35.6, 36.65, 0.25));
  pair('ring-lug', box(4.55, 5.25, -2.7, 2.7, 28.3, 29.8, 0.2));
  part(
    'glacis',
    rail(
      [0, 6.9, 33],
      [0, 4.6, 35],
      [1, 0, 0],
      [0, 0.66, 0.75],
      1.7,
      -0.45,
      0.35,
    ),
  );
  const panel = [
    [0.5, 29.5],
    [1.25, 29.5],
    [2.1, 30.55],
    [2.1, 32.45],
    [1.7, 32.95],
    [0.5, 32.95],
  ];
  pair(
    'chest-panel',
    hull(
      panel.flatMap(([x, z]): Vec3[] => [
        [x, 5.4, z],
        [x, 7.3 + (z - 29.5) * 0.17, z],
      ]),
    ),
  );
  const back = [
    [-5.6, 27.9],
    [-6.9, 27.9],
    [-7.45, 28.6],
    [-7.45, 33.9],
    [-6.9, 34.7],
    [-5.6, 34.7],
  ];
  part(
    'rear-pack',
    hull([-1.95, 1.95].flatMap((x) => back.map(([y, z]): Vec3 => [x, y, z]))),
  );
  for (const z of [30, 32.7])
    part('slat-' + z, box(-1.65, 1.65, -8.55, -7, z - 0.65, z + 0.65, 0.05));
  for (const z of [34.6, 36.6])
    pair('louvre-' + z, box(5.25, 8.1, -6.7, -5.1, z - 0.54, z + 0.54, 0.04));
  pair(
    'pauldron',
    extrude(
      [
        [4.7, 36.8],
        [5.15, 38.95],
        [6.35, 39.3],
        [9.4, 38.15],
        [9.85, 37.25],
        [8.2, 36.6],
      ],
      -6.2,
      2.35,
      0.28,
    ),
  );
  // A short spigot enters the deck so the bearing and lower half touch.
  part(
    'waist',
    turned(
      [0, 0, 0],
      [
        [0, 24.15],
        [3.4, 24.15],
        [4.3, 24.42],
        [4.55, 24.62],
        [4.55, 24.98],
        [3.25, 25.02],
        [3.25, 25.6],
        [2.7, 26.5],
        [1.6, 27.2],
        [0, 27.45],
      ],
      24,
    ),
  );
  pair(
    'skirt',
    slab(
      [
        [24.55, 3.4, 6.9, -2.9, 2.65],
        [25.35, 3.2, 6.8, -3.2, 2.9],
        [27.25, 3.2, 5.5, -2.6, 2.2],
      ],
      0.5,
    ),
  );
}

export function joints(part: AddPart, ball: Mesh, hip: Mesh, socket: number) {
  const pair = pairs(part);
  const atCut = (mesh: Mesh) => {
    const { lo, hi } = bounds(mesh);
    return [lo[0], (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2] as const;
  };
  const [, y, z] = atCut(ball);
  const at: Vec3 = [socket - 0.25, y, z];
  pair(
    'shoulder-ring',
    place(
      lathe(
        [
          [1.1, 0],
          [1.75, 0],
          [1.75, 0.3],
          [1.6, 0.42],
          [1.1, 0.42],
          [1.1, 0],
        ],
        16,
      ),
      { rot: [0, 0, -90], at },
    ),
  );
  pair('shoulder-hub', xdrum([socket - 0.04, y, z], 0.6, 0.42, 1, 12));
  const boundsOfHip = bounds(
    hip.filter((t) => t.every((p) => p[2] > LEG_SPLIT)),
  ).lo[0];
  const [hx, hy, hz] = atCut(
    hip.filter((t) => t.every((p) => Math.abs(p[0] - boundsOfHip) < 0.001)),
  );
  pair('hip-drum', xdrum([hx - 0.1, hy, hz], 1.72, 1.25, 1));
}

export function legArmour(part: AddPart) {
  const pair = pairs(part);
  const toe = (x0: number, x1: number) =>
    hull([
      [x0, 3.35, 1.5],
      [x1, 3.35, 1.5],
      [x0, 6.2, 0.45],
      [x1, 6.2, 0.45],
      [x0 + 0.15, 3.55, 2.8],
      [x1 - 0.15, 3.55, 2.8],
      [x0 + 0.15, 4.6, 2.35],
      [x1 - 0.15, 4.6, 2.35],
      [x0 + 0.15, 6.05, 1.45],
      [x1 - 0.15, 6.05, 1.45],
      [x0, 6.3, 1],
      [x1, 6.3, 1],
    ]);
  pair('inner-claw', toe(5.3, 6.32));
  pair('outer-claw', toe(6.68, 7.7));
  // Straight sidewalls stand clear of the underlying panels. The flared
  // outside plate widens the silhouette below the knee.
  pair(
    'greave',
    extrude(
      [
        [5, 5],
        [8, 5],
        [8, 10.5],
        [6.5, 11.5],
        [5, 10.5],
      ],
      2.15,
      4.1,
      0.22,
    ),
  );
  pair(
    'calf-flare',
    slab(
      [
        [4.9, 7.5, 9.2, -2.5, 2.3],
        [6.2, 7.4, 10.6, -3.3, 2.55],
        [10.7, 7.45, 9.35, -2.45, 2.6],
      ],
      0.4,
    ),
  );
  pair('knee', xdrum([8.525, -0.5, 12.9], 1.15, 0.85, 1, 12));
  pair(
    'guard',
    hull(
      [5.55, 7.45].flatMap((x): Vec3[] => [
        [x, 2.5, 11.6],
        [x, 3.75, 12.2],
        [x, 4.05, 13],
        [x, 3.5, 14],
        [x, 2.5, 14.2],
      ]),
    ),
  );
  pair(
    'thigh',
    extrude(
      [
        [5.35, 14.8],
        [6.6, 14.8],
        [7.95, 16.4],
        [7.95, 20.6],
        [5.35, 20.6],
      ],
      2.25,
      3.8,
      0.15,
    ),
  );
  pair(
    'calf-rib',
    place(block(3.1, 2.1, 1.65, 0.12), { at: [6.5, -3.75, 7.8] }),
  );
}
