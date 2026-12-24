/**
 * The Cyclops' own outline: shoulder guards, back exhausts and pack, knee
 * guards, flared calf skirts and the lens lip.
 */
import { type Mesh, type Point2, type Vec3 } from '../mesh';
import { centre, facePart, frame } from '../shapes';
import { block, hull, lathe, place } from '../solids';
import { plate } from './parts';

export type Named = [string, Mesh];

/** Where our back parts start, sunk inside the torso's back, and the rear
 * face of the pack. */
const TORSO_BACK = -15;
export const PACK_BACK = -19.4;

/** Height of the level top of both calf guards; the knee paint ends here. */
export const CALF_TOP = 31.35;
/** Nothing on an arm rises above this. The gallery fitter measures its forearm
 * and hand cuts from the arm's highest point, and the gun seats move with them. */
export const ARM_TOP = 81.3;

/** A front-view outline [x, z] run from y0 to y1, both ends drawn in by `ease`
 * over `chamfer` of depth. */
function eased(
  outline: readonly Point2[],
  y0: number,
  y1: number,
  chamfer: number,
  ease = 0.86,
): Mesh {
  const [cx, cz] = centre(outline);
  const at = (y: number, k: number): Vec3[] =>
    outline.map(([x, z]): Vec3 => [cx + (x - cx) * k, y, cz + (z - cz) * k]);
  return hull([
    ...at(y0, ease),
    ...at(y0 + chamfer, 1),
    ...at(y1 - chamfer, 1),
    ...at(y1, ease),
  ]);
}

/** Right shoulder guard; the left is its mirror. A thick yoke runs from the
 * arm's shoulder ball across the gap beside the side pod to the hood, so the
 * guard is carried and leaves with the arm. */
export function shoulderGuard(): Named[] {
  const section = (
    x: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
  ): Vec3[] => [
    [x, y0, z0],
    [x, y1, z0],
    [x, y1, z1],
    [x, y0, z1],
  ];
  /** The yoke runs straight from here out to the hood. */
  const straight = [-6.2, 5.4, 73.2, ARM_TOP - 0.1] as const;
  return [
    [
      'shoulder yoke',
      hull([
        ...section(20.8, -4.6, 3.8, 74.4, 80.4),
        ...section(22.2, ...straight),
        ...section(27, ...straight),
      ]),
    ],
    [
      'shoulder hood',
      eased(
        [
          [23.6, 75],
          [23.6, 80],
          [26, ARM_TOP],
          [32.4, ARM_TOP],
          [35.6, 78],
          [30, 72.2],
        ],
        -9.6,
        7.8,
        1.6,
      ),
    ],
    [
      'shoulder skirt',
      eased(
        [
          [29.6, 76.6],
          [35.2, 80],
          [37.4, 72.4],
          [35, 69.8],
          [32, 70.4],
          [28.6, 74],
        ],
        -8.2,
        6.4,
        1.3,
        0.88,
      ),
    ],
  ];
}

/** A frame of four bars centred on the origin and facing +Y: w wide and
 * h + bar high outside, its opening w - 2 bar by h - bar. */
const bars = (w: number, h: number, bar: number, depth: number): Mesh =>
  frame(
    -w / 2,
    w / 2,
    -h / 2 - bar / 2,
    h / 2 + bar / 2,
    -depth,
    depth,
    bar,
  ).flat();

/** Right exhaust housing on the side torso's back face; it rises above the
 * shoulder line and leaves with that torso. */
export function exhaust(x: number): Named[] {
  const face = (
    y: number,
    x0: number,
    x1: number,
    z0: number,
    z1: number,
  ): Vec3[] => [
    [x0, y, z0],
    [x1, y, z0],
    [x1, y, z1],
    [x0, y, z1],
  ];
  // An octagonal nozzle with a sunk bore, pointing up and back at 35 degrees.
  const pipe = lathe(
    [
      [0, 0],
      [2.7, 0],
      [2.7, 4.6],
      [2.2, 5.1],
      [1.5, 5.1],
      [1.5, 3.6],
      [0, 3.6],
    ],
    8,
  );
  const back: Vec3 = [0, -1, 0];
  /** The housing's rear face and the height of its louvres. */
  const [rear, z0] = [-20.6, 79];
  return [
    [
      'exhaust housing',
      hull([
        ...face(TORSO_BACK, x - 4.3, x + 4.3, 68, 84.6),
        ...face(PACK_BACK, x - 4.3, x + 4.3, 70.4, 87.4),
        ...face(rear, x - 3.1, x + 3.1, 72, 86.2),
      ]),
    ],
    [
      'exhaust nozzle',
      place(place(pipe, { rot: [0, 22.5, 0] }), {
        rot: [125, 0, 0],
        at: [x, -16.9, 85.3],
      }),
    ],
    ['exhaust frame', facePart([x, rear, z0], back, bars(6.6, 10.6, 1.2, 0.8))],
    ...[-2, 2].map(
      (z, i): Named => [
        `exhaust slat ${i}`,
        facePart(
          [x, rear - 0.1, z0 + z],
          back,
          place(block(5, 1.6, 1.7, 0), { rot: [-12, 0, 0] }),
        ),
      ],
    ),
  ];
}

/** Peaked pack on the centre torso's back. */
export function backPack(): Mesh {
  const face = (
    y: number,
    w: number,
    z0: number,
    z1: number,
    peak: number,
  ): Vec3[] => [
    [-w, y, z0],
    [w, y, z0],
    [w, y, z1],
    [0, y, peak],
    [-w, y, z1],
  ];
  return hull([
    ...face(TORSO_BACK, 7, 61.8, 78.6, 82.4),
    ...face(-18.4, 6.4, 63, 77.6, 81),
    ...face(PACK_BACK, 5, 64.6, 76, 79),
  ]);
}

/** The height our shin parts are built about. */
export const LEAN_Z = 24;

export interface IShin {
  /** 1 is the unit's right leg, -1 its left. */
  readonly side: 1 | -1;
  /** The shin column's axis at height LEAN_Z. */
  readonly x: number;
  readonly y: number;
  /** Degrees the column leans forward. */
  readonly lean: number;
  readonly kneeShift: number;
}

/** Lower leg armour. Both shins are the artist's same block and round column;
 * the left one leans. Built in the shin's frame: u outward, f forward, a up
 * the column's axis. */
export function shin({ side, x, y, lean, kneeShift }: IShin): Named[] {
  const angle = (lean * Math.PI) / 180;
  const s = Math.sin(angle);
  const c = Math.cos(angle);
  /** The skirt's back face, and its middle height, where the louvres behind
   * and the greave in front sit. */
  const [skirtBack, skirtMiddle] = [-8.3, -5.4];
  const point = (u: number, f: number, a: number): Vec3 => [
    side * (x + u),
    y + a * s + f * c,
    LEAN_Z + a * c - f * s,
  ];
  const back: Vec3 = [0, -c, s];
  const up: Vec3 = [0, s, c];
  /** Chamfered rectangle across the shin; `height` gives a at each f. */
  const loop = (
    height: (f: number) => number,
    out: number,
    inn: number,
    fb: number,
    ff: number,
    k: number,
  ): Vec3[] =>
    (
      [
        [-inn + k, fb],
        [out - k, fb],
        [out, fb + k],
        [out, ff - k],
        [out - k, ff],
        [-inn + k, ff],
        [-inn, ff - k],
        [-inn, fb + k],
      ] as const
    ).map(([u, f]) => point(u, f, height(f)));
  /** A height that stays level in the world on a leaning shin. */
  const level =
    (drop: number) =>
    (f: number): number =>
      (CALF_TOP - drop - LEAN_Z + f * s) / c;
  const flat = (a: number) => (): number => a;

  // Closes in the whole round column from the knee down.
  // Its sides and back run straight down from just below the top.
  const [wide, deep] = [6.7, -7.3];
  const calf = hull([
    ...loop(level(0), 5.6, 5.6, -6.2, 5, 2),
    ...loop(level(0.8), wide, wide, deep, 6.4, 2),
    ...loop(flat(-4), wide, wide, deep, 8.4, 2),
  ]);
  // Flared skirt over the ankle. Its back face stays flat for the louvres.
  const skirt = hull([
    ...loop(flat(-1.4), 7.8, 7.4, skirtBack, 10.4, 2.2),
    ...loop(flat(-9.4), 10.4, 8.4, skirtBack, 12.2, 3),
    ...loop(flat(-10.3), 9.6, 7.8, -7.6, 11.4, 3),
  ]);
  // Knee guard: a flat front, gently bevelled, with a blunt level top. Its
  // back sinks into the calf guard, leaving no slit.
  const outline: Point2[] = [
    [-4.4, 0.2],
    [4.4, 0.2],
    [5.4, 1.8],
    [5.4, 6.2],
    [4.4, 7.2],
    [-4.4, 7.2],
    [-5.4, 6.2],
    [-5.4, 1.8],
  ];
  const k = kneeShift;
  const heights = outline.map(([, a]) => a);
  const middle = (Math.min(...heights) + Math.max(...heights)) / 2;
  const knee = hull([
    ...outline.map(([u, a]) => point(u, 5.5, a + k)),
    ...outline.map(([u, a]) => point(u, 9.8, a + k)),
    ...outline.map(([u, a]) =>
      point(u * 0.86, 11.8, middle + (a - middle) * 0.84 + k),
    ),
  ]);
  // Front greave on the skirt's sloping face (across, forward, up).
  const slope: Vec3 = [0, 0.978, 0.21];
  const greaveN: Vec3 = [
    0,
    slope[1] * c + slope[2] * s,
    -slope[1] * s + slope[2] * c,
  ];
  const onGreave = (mesh: Mesh): Mesh =>
    facePart(point(0, 11.2, skirtMiddle), greaveN, mesh, up);
  return [
    ['calf guard', calf],
    ['ankle skirt', skirt],
    ['knee guard', knee],
    [
      'greave',
      onGreave(
        plate(
          [
            [-3.6, -3.8],
            [3.6, -3.8],
            [4.4, 2],
            [2, 4.2],
            [-2, 4.2],
            [-4.4, 2],
          ],
          1.1,
          0.45,
          0.9,
        ),
      ),
    ],
    [
      'greave spine',
      onGreave(place(block(2, 1.6, 7, 0.5), { at: [0, 1.1, -0.2] })),
    ],
    // Seated a little inside the skirt's back face, so no face lies flush.
    [
      'calf frame',
      facePart(
        point(0, skirtBack + 0.18, skirtMiddle),
        back,
        bars(8.6, 7.4, 1.2, 0.85),
        up,
      ),
    ],
    ...[-1.35, 1.35].map(
      (dz, i): Named => [
        `calf slat ${i}`,
        facePart(
          point(0, skirtBack - 0.1, skirtMiddle + dz),
          back,
          place(block(6.6, 1.6, 1.4, 0), { rot: [-12, 0, 0] }),
          up,
        ),
      ],
    ),
  ];
}

export interface ILensLip {
  readonly inner: number;
  readonly step: number;
  readonly outer: number;
  readonly y0: number;
  readonly low: number;
  readonly y1: number;
}

/** A stepped lip of separate blocks round the lens: a raised inner ring, the
 * visible outline, over a lower outer ring. Each block has a middle corner on
 * the same circle. The converter keeps the block ends at both levels; its
 * board mesh drops the middle corners (12 sides), its studio mesh keeps them
 * (24). */
export function lensLip(
  [x, z]: Point2,
  { inner, step, outer, y0, low, y1 }: ILensLip,
): Named[] {
  const sides = 12;
  // (radius, y) section of one block, an L: fan its caps from the inside corner.
  const section: Point2[] = [
    [inner, y0],
    [outer, y0],
    [outer, low - 0.5],
    [outer - 0.3, low],
    [step, low],
    [step, y1],
    [inner, y1],
  ];
  const fan = [
    [4, 5, 6],
    [4, 6, 0],
    [4, 0, 1],
    [4, 1, 2],
    [4, 2, 3],
  ];
  return Array.from({ length: sides }, (_, i): Named => {
    const a0 = (2 * Math.PI * (i + 0.5)) / sides - 0.012;
    const a1 = (2 * Math.PI * (i + 1.5)) / sides + 0.012;
    const angles = [a0, (a0 + a1) / 2, a1];
    const at = (j: number, k: number): Vec3 => [
      x + section[j][0] * Math.cos(angles[k]),
      section[j][1],
      z + section[j][0] * Math.sin(angles[k]),
    ];
    const mesh: Mesh = [];
    for (let k = 0; k < 2; k++)
      for (let j = 0; j < section.length; j++) {
        const n = (j + 1) % section.length;
        mesh.push(
          [at(j, k), at(n, k), at(n, k + 1)],
          [at(j, k), at(n, k + 1), at(j, k + 1)],
        );
      }
    for (const [p, q, r] of fan)
      mesh.push([at(p, 0), at(r, 0), at(q, 0)], [at(p, 2), at(q, 2), at(r, 2)]);
    return [`canopy lip ${i}`, mesh];
  });
}
