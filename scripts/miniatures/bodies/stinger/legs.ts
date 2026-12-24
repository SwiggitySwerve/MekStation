/**
 * The Stinger's legs: the artist's, joined at the knee so that a lost leg
 * leaves whole, with hip sockets, thigh panels, knee guards and plain jets on
 * the calves.
 */
import { prism } from '../concave';
import { bounds } from '../measure';
import {
  add,
  cross,
  flip,
  mapVertices,
  mul,
  sub,
  unit,
  type AddPart,
  type Mesh,
  type Point2,
  type Vec3,
} from '../mesh';
import { tubeEnd } from '../printCut';
import { eachSide, facePart, mirrorX, pairs } from '../shapes';
import { hull, lathe } from '../solids';
import { middleOf, onFront, roundFaces } from './faces';
import { addStruts, inward, tie, weld } from './links';
import { disc, loft, polygon, sideways } from './parts';
import { type IPrintShells } from './print';

/** Dark sockets on the pelvis, hidden behind the thighs until a leg is lost. */
function hipSockets(pelvis: Mesh, part: AddPart): void {
  // Half a unit into its widest sides.
  const at: Vec3 = [bounds(pelvis).hi[0] - 0.5, -3, 51];
  pairs(part)(
    'hip-socket',
    sideways(
      lathe(
        [
          [2, 0],
          [3.5, 0],
          [3.5, 1.5],
          [2, 1.5],
          [2, 0],
        ],
        8,
      ),
      at,
    ),
  );
  pairs(part)('hip-floor', sideways(disc(2.4, 0.75), at));
}

/** A faceted plate over the front of the pelvis: the round front catches the
 * light in one sharp splinter on the board model. */
function pelvisPlate(pelvis: Mesh, part: AddPart): void {
  // Four level creases of our own with corners at three half widths.
  const heights = [54.7, 53.2, 51, 46.6];
  const proud = 1.2;
  part(
    'pelvis-plate',
    hull(
      heights.flatMap((z) =>
        [0, 2.6, 5].flatMap((half) => {
          const y = onFront(pelvis, half, z)[1] + proud;
          return [half, -half].flatMap((x): Vec3[] => [
            [x, y, z],
            [x, 1, z],
          ]);
        }),
      ),
    ),
  );
}

/** One panel with two thick bars over the louvres on the back of the right
 * thigh, which tear on the board model. A single solid: a separate bar loses
 * its link there and hangs in the air after a leg loss. */
function thighPanel(): Mesh {
  const [front, back, bars] = [-8.7, -12.1, -13.6];
  // From the side, [y, z]: down the ridged back.
  const outline: Point2[] = [
    [front, 50.7],
    [back, 50.7],
    [back, 48.8],
    [bars, 48.8],
    [bars, 46],
    [back, 46],
    [back, 44],
    [bars, 44],
    [bars, 41.2],
    [back, 41.2],
    [back, 39.3],
    [front, 39.3],
  ];
  // prism() extrudes along Y; swap that with X, which mirrors it.
  return flip(
    mapVertices(prism(outline, 11.2, 16.8), ([y, x, z]) => [x, y, z]),
  );
}

/** A blunt guard over each knee and an eight-sided pivot drum outboard of it,
 * both with their middles below HIP_CUT, so that they leave with the leg. `x` is
 * the middle of the right shin. */
function knees(x: number, part: AddPart): void {
  // [half width, y, z]
  const guard = [
    [2.3, 6.8, 41.4],
    [0, 5, 43.2],
    [3.9, 7.4, 37],
    [0, 8.6, 38.2],
    [1.5, 1.2, 27],
    [2.9, 1.2, 36],
    [1.7, -2.5, 30],
    [1.9, 1, 41],
  ];
  pairs(part)(
    'knee-guard',
    hull(
      guard.flatMap(([half, y, z]): Vec3[] => [
        [x - half, y, z],
        [x + half, y, z],
      ]),
    ),
  );
  pairs(part)(
    'knee-drum',
    sideways(
      lathe(
        [
          [0, 0],
          [3.4, 0],
          [3.4, 4.2],
          [2.6, 5],
          [1.2, 5],
          [1.2, 4.5],
          [0, 4.5],
        ],
        8,
      ),
      [x + 3.3, -1.2, 36],
    ),
  );
}

/** Our own tubes in place of the artist's calf jets: how long they are, back
 * from the artist's rear ends, and the upright plane in which all of ours end,
 * so that one paint box darkens the ends. */
const CALF_JET = { r: 1.95, length: 14.7, rear: -22.9 };
/** Two depths below a calf jet's rear end, clear of its rim and its collar. */
const STRAIGHT = [3, 9] as const;

/** Six-sided tubes on the axes of the artist's jets and a ring over each of the
 * two nozzles behind the calf: both tear on the board model. */
function calves(print: IPrintShells, part: AddPart): void {
  for (const [side, bank] of Object.entries(print.calfJets))
    for (const [i, jet] of bank.entries()) {
      const name = `calf-jet${i}-${side}`;
      const { tip, axis } = tubeEnd(name, jet, [0, -1, 0], STRAIGHT);
      const start = add(tip, mul(axis, -CALF_JET.length));
      const across = unit(cross(axis, [0, 0, 1]));
      const up = cross(across, axis);
      const loop = polygon(6, CALF_JET.r).map(([c, s]) =>
        add(start, add(mul(across, c), mul(up, s))),
      );
      const end = loop.map((p) =>
        add(p, mul(axis, (CALF_JET.rear - p[1]) / axis[1])),
      );
      pairs(part)(name, loft([loop, end]));
    }
  // The nozzles open in the flat back of the calf, a ring round each.
  const rings = roundFaces(print.right.shin, [0, -1, -0.5]).filter(
    ({ r }) => r > 1,
  );
  if (rings.length !== 2)
    throw Error(
      `Stinger print: ${rings.length} rings look like the calf nozzles`,
    );
  const nozzle = lathe(
    [
      [0, 0],
      [2.7, 0],
      [2.7, 3.7],
      [1.35, 3.7],
      [1.35, 2.5],
      [0, 2.5],
    ],
    8,
  );
  for (const [i, end] of ['-upper', '-lower'].entries()) {
    const { at, normal } = rings[i];
    // Sunk past the artist's ring, which it hides.
    const from = sub(at, mul(normal, 2.35));
    pairs(part)('calf-nozzle' + end, facePart(from, normal, nozzle));
  }
}

export function legs(print: IPrintShells, part: AddPart): void {
  const panel = thighPanel();
  eachSide((s, tag) => {
    const { thigh, shin } = s > 0 ? print.right : print.left;
    part('thigh' + tag, thigh);
    part('shin' + tag, shin);
    // On the board model the middle of the thigh lies above the hip cut: alone
    // it would stay.
    addStruts(part, 'knee-tie' + tag, tie(thigh, shin), thigh, shin);
    const own = s > 0 ? panel : mirrorX(panel);
    part('thigh-panel' + tag, own);
    addStruts(
      part,
      'thigh-panel-weld' + tag,
      weld(own, thigh, { count: 3, reach: 6, apart: 1.5, thicken: inward }),
      own,
      thigh,
    );
  });
  part('pelvis', print.pelvis);
  hipSockets(print.pelvis, part);
  pelvisPlate(print.pelvis, part);
  knees(middleOf(print.right.shin)[0], part);
  calves(print, part);
}
