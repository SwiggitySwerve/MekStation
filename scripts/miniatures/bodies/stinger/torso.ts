/**
 * The Stinger's torso: the artist's hull trimmed and split so that a lost side
 * leaves whole, with bulkheads, side blocks for guns, a hatch and sensors.
 */
import {
  add,
  lerp,
  mul,
  unit,
  weldKey,
  type AddPart,
  type Mesh,
  type Point2,
  type Vec3,
} from '../mesh';
import { closeGaps, keepBehind } from '../printCut';
import { box, mx, pairs, ring, type Side } from '../shapes';
import { hull, lathe, place } from '../solids';
import { backTrims } from './back';
import { middleOf, onFront, roundFaces, type IRoundFace } from './faces';
import { CORE_HALF, FLANK_IN, NECK_FLOOR } from './layout';
import { blindTube, disc, octagon, sideways } from './parts';
import { type IPrintShells } from './print';

/** Each side of the chest's nose has a pocket of two round holes with level
 * floors. Take floors and walls out and close the openings, so that nothing of
 * them shows round the sensors set there. */
function fillPockets(torso: Mesh): {
  readonly filled: Mesh;
  /** Between the two floors of the right pocket. */
  readonly pocket: Vec3;
} {
  const level = roundFaces(torso, [0, 1, 0]);
  const floors = (name: string, s: Side): IRoundFace[] => {
    const own = level.filter(({ at }) => at[0] * s > 1);
    if (own.length !== 2)
      throw Error(
        `Stinger print: ${own.length} floors look like the ${name} chest pocket`,
      );
    return own;
  };
  const right = floors('right', 1);
  // From the floors to the bevel round them, and on to the walls.
  let gone = [...right, ...floors('left', -1)].flatMap(({ mesh }) => mesh);
  for (let step = 0; step < 2; step++) {
    const keys = new Set(gone.flat().map(weldKey));
    gone = torso.filter((t) => t.some((p) => keys.has(weldKey(p))));
  }
  const holes = new Set(gone);
  return {
    filled: closeGaps(torso.filter((t) => !holes.has(t))),
    pocket: lerp(right[0].at, right[1].at, 0.5),
  };
}

/** The artist's hull in three pieces, its boosters sliced off, its neck
 * trimmed to the floor of the collar. */
function hullPieces(filled: Mesh, part: AddPart): void {
  let trunk = filled;
  for (const [point, normal] of backTrims(filled))
    trunk = keepBehind(trunk, point, normal);
  trunk = keepBehind(trunk, [0, 0, NECK_FLOOR], [0, 0, 1]);
  part(
    'hull-core',
    keepBehind(
      keepBehind(trunk, [CORE_HALF, 0, 0], [1, 0, 0]),
      [-CORE_HALF, 0, 0],
      [-1, 0, 0],
    ),
  );
  part('hull-side-right', keepBehind(trunk, [FLANK_IN, 0, 0], [-1, 0, 0]));
  part('hull-side-left', keepBehind(trunk, [-FLANK_IN, 0, 0], [1, 0, 0]));
}

/** Corners [y, z] of the frame that bridges the split, inside the hull's own
 * outline there. */
const FRAME: Point2[] = [
  [-7.2, 67.4],
  [-3, 67.4],
  [-1.4, 70.5],
  [-2.9, 75.6],
  [-8.6, 75.6],
  [-10.5, 71],
];

/** Ribs across the split. The gallery's cut leaves their inner ends on the
 * centre torso as a finished bulkhead. */
function bulkheads(part: AddPart): void {
  const rib = (
    name: string,
    a: Point2,
    b: Point2,
    half: number,
    inset: number,
  ): void =>
    pairs(part)(
      name,
      hull(
        [CORE_HALF - 0.45 + inset, FLANK_IN + 0.5 - inset].flatMap((x) =>
          [a, b].flatMap(([y, z]) =>
            [-half, half].flatMap((dy) =>
              [-half, half].map((dz): Vec3 => [x, y + dy, z + dz]),
            ),
          ),
        ),
      ),
    );
  // Neighbours differ in section and width: shared corners would weld them.
  FRAME.forEach((corner, i) =>
    rib(
      'bulkhead-rib' + i,
      corner,
      FRAME[(i + 1) % FRAME.length],
      i % 2 ? 0.95 : 1.02,
      (i % 2) * 0.08,
    ),
  );
  const [front, back] = [FRAME[2], FRAME[5]];
  rib('bulkhead-brace', [back[0] + 0.1, back[1]], [front[0], back[1]], 0.8, 0);
}

/** The block in each shoulder that carries side torso guns. */
const BLOCK = { x: [FLANK_IN + 0.25, 18.3], y: [-3, 4.5], z: [68.5, 77.5] };
const middle = ([a, b]: readonly number[]): number => (a + b) / 2;

function sideBlocks(part: AddPart): void {
  const pair = pairs(part);
  const [x, y, z] = [BLOCK.x, BLOCK.y, BLOCK.z].map(middle);
  const face = BLOCK.x[1];
  pair(
    'torso-block',
    box(BLOCK.x[0], face, BLOCK.y[0], BLOCK.y[1], BLOCK.z[0], BLOCK.z[1], 1.2),
  );
  pair(
    'torso-port',
    place(ring(1.7, 2.45, 1.1, 0.25, 12), {
      at: [x, BLOCK.y[1] - 0.4, z - 0.2],
    }),
  );
  // Hidden in the arm until it is lost: a wide frame round a recessed floor
  // and a pin, simple enough for the board model.
  const socket: Vec3 = [face - 0.3, y, z];
  pair('shoulder-socket', sideways(ring(2.5, 4, 1.8, 0.4, 8), socket));
  pair('shoulder-floor', sideways(disc(2.9, 0.65), socket));
  pair(
    'shoulder-pin',
    sideways(
      lathe(
        [
          [0, 0],
          [1.1, 0],
          [1.1, 1.3],
          [0.8, 1.6],
          [0, 1.6],
        ],
        8,
      ),
      add(socket, [0.2, 0, 0]),
    ),
  );
  // Two bold ribs on top: thin louvres tear on the board model.
  for (const [end, dy] of [
    ['-fore', 1.55],
    ['-aft', -1.55],
  ] as const)
    pair(
      'torso-rib' + end,
      box(
        x - 2.2,
        x + 2.2,
        y + dy - 0.75,
        y + dy + 0.75,
        BLOCK.z[1] - 0.55,
        BLOCK.z[1] + 0.75,
        0.35,
      ),
    );
}

/** The way the hatch stands off the slope of the chest. */
const OFF_CHEST: Vec3 = [0, 0.71, 0.71];

/** Half of the hatch as seen from the front, [x, z]. */
const HATCH: Point2[] = [
  [0, 76.4],
  [2, 76.4],
  [3.9, 76.2],
  [0, 73.5],
  [2.4, 73.1],
  [4.7, 72.4],
];

/** An access hatch that follows the chest. Its face stands about one unit off
 * the hull and its back is buried, so that every edge is a wall. */
function hatch(chest: Mesh, part: AddPart): void {
  part(
    'chest-hatch',
    hull(
      [1.25, -2.6].flatMap((lift) =>
        HATCH.flatMap(([x, z]) => {
          const lifted = add(onFront(chest, x, z), mul(OFF_CHEST, lift));
          return [lifted, mx(-1)(lifted)];
        }),
      ),
    ),
  );
}

/** A low sensor over each filled pocket: a brow and a sill round a dark
 * recess, facing along the slope of the chest. */
function sensors(chest: Mesh, pocket: Vec3, part: AddPart): void {
  const at = add(pocket, [0.28, 2.3, -0.25]);
  const [a, b] = [-1, 1].map((dx) => onFront(chest, at[0] + dx, at[2]));
  const out = unit([a[1] - b[1], b[0] - a[0], 0]);
  const across: Vec3 = [-out[1], out[0], 0];
  const sunk = -3.4;
  /** Half width, low and high edge, and how far each stands out. */
  const bar = (
    half: number,
    low: number,
    high: number,
    lowOut: number,
    highOut: number,
  ): Mesh => {
    const p = (a: number, z: number, d: number): Vec3 =>
      add(add(at, [0, 0, z]), add(mul(across, a), mul(out, d)));
    return hull(
      [-half, half].flatMap((a) => [
        p(a, low, lowOut),
        p(a, high, highOut),
        p(a, low, sunk),
        p(a, high, sunk),
      ]),
    );
  };
  const pair = pairs(part);
  pair('sensor-brow', bar(2.3, 0.45, 2.1, 1.5, 0.1));
  pair('sensor-recess', bar(2, -1.2, 0.8, 0.35, 0.35));
  pair('sensor-sill', bar(2.3, -2.1, -0.85, 1.2, 1.2));
}

/** An empty gun port on the axis of the artist's nose gun, which it replaces.
 * Its outer ring keeps a flat on top: a gun seats on the front of it. */
const chinPort = (gun: Mesh, part: AddPart): void =>
  part(
    'chin-port',
    place(blindTube(octagon(2.6, 0.5), 1.2, 4.5, 1.5), {
      at: [0, 21.3, middleOf(gun)[2]],
    }),
  );

export function torso(print: IPrintShells, part: AddPart): void {
  const { filled, pocket } = fillPockets(print.torso);
  hullPieces(filled, part);
  bulkheads(part);
  sideBlocks(part);
  hatch(filled, part);
  sensors(filled, pocket, part);
  chinPort(print.noseGun, part);
}
