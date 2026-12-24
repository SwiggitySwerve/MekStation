/**
 * The Stinger's head, all our own: one full-height glass band between a
 * faceted crown and a plain jaw, a sensor block on the forehead, a flat hub on
 * each side and a solid back. No tube, crest or free-standing part, so that
 * nothing reads as a mouth or an ear from the three-quarter views.
 *
 * Every part starts above the head cut and stays inside HEAD_BOX, half the
 * width of the cut's box. No chamfers: a step under about 1.2 collapses on the
 * board model.
 */
import { type AddPart, type Mesh, type Point2, type Vec3 } from '../mesh';
import { box, pairs } from '../shapes';
import { hull } from '../solids';
import { EYE_FLOOR, EYE_TOP, HEAD_CUT, NECK_Y } from './layout';
import { disc, sideways } from './parts';
import { type IPrintShells } from './print';

/** Convex solid from mirrored plan sections [z, [[x, y], ...]], x >= 0. */
const stack = (
  ...levels: ReadonlyArray<readonly [number, readonly Point2[]]>
): Mesh =>
  hull(
    levels.flatMap(([z, plan]) =>
      plan.flatMap(([x, y]): Vec3[] => [
        [x, y, z],
        [-x, y, z],
      ]),
    ),
  );

/** Half plan of a rectangle with cut corners. */
const plan = (half: number, front: number, back: number): Point2[] => [
  [half - 1.6, front],
  [half, front - 2],
  [half, back + 1.6],
  [half - 1.6, back],
];

/** Jaw and crown end just outside the eye paint, so that all of it is glass. */
const JAW = { half: 4.9, front: 1.7, back: -9.6, top: EYE_FLOOR - 0.05 };
/** Its rim hangs over the glass; the skull tapers above the shoulder. */
const CROWN = {
  half: 4.95,
  front: 1.5,
  back: -12.6,
  rim: EYE_TOP + 0.05,
  top: 90.7,
};
const SHOULDER = { z: 88.7, front: 1.2 };
const BACK = { half: 4.75, front: -7.8, back: -13, top: 88 };
/** The glass lies this far inside the crown's side and runs into jaw and
 * crown. */
const GLASS = { inset: 0.5, below: 0.35, above: 0.45 };
const HUB = { r: 2.7, sunk: 1.15, proud: 1.15, y: BACK.front, z: 86.2 };

/** One bold four-sided mast from the crown to the tip of the artist's aerial: a
 * needle fades out on the board model. */
function aerial(artist: Mesh, part: AddPart): void {
  const foot: Vec3 = [0, CROWN.back + 0.6, SHOULDER.z - 0.4];
  // Its top is cut level with the tip.
  const tip = artist.flat().reduce((a, b) => (b[2] > a[2] ? b : a));
  const [dy, dz] = [tip[1] - foot[1], tip[2] - foot[2]];
  const length = Math.hypot(dy, dz);
  const section = (t: number, half: number): Vec3[] =>
    [-1, 1].flatMap((i) =>
      [-1, 1].map(
        (k): Vec3 => [
          i * half,
          foot[1] + dy * t - (dz / length) * k * half,
          Math.min(100, foot[2] + dz * t + (dy / length) * k * half),
        ],
      ),
    );
  part(
    'aerial-base',
    box(
      -0.95,
      0.95,
      foot[1] - 1.05,
      foot[1] + 0.85,
      foot[2] - 0.5,
      foot[2] + 1.3,
      0.4,
    ),
  );
  part('aerial-mast', hull([...section(0, 0.62), ...section(1, 0.44)]));
}

export function head(print: IPrintShells, part: AddPart): void {
  // Swallows the post that carries the head.
  const neck = plan(3.6, NECK_Y + 2.4, NECK_Y - 8.2);
  part('head-neck', stack([HEAD_CUT + 0.22, neck], [83.6, neck]));
  part(
    'head-jaw',
    stack(
      [HEAD_CUT + 1.2, plan(3.7, 0.2, JAW.back + 0.2)],
      [82.9, plan(JAW.half - 0.2, JAW.front - 0.2, JAW.back)],
      [JAW.top, plan(JAW.half, JAW.front, JAW.back)],
    ),
  );
  const glass = (inset: number): Point2[] =>
    plan(CROWN.half - GLASS.inset, CROWN.front - inset, JAW.back + 0.2);
  part(
    'head-glass',
    stack(
      [JAW.top - GLASS.below, glass(0.75)],
      [CROWN.rim + GLASS.above, glass(1.05)],
    ),
  );
  part(
    'head-crown',
    stack(
      [CROWN.rim, plan(CROWN.half, CROWN.front, CROWN.back)],
      [SHOULDER.z, plan(CROWN.half, SHOULDER.front, CROWN.back)],
      [CROWN.top, plan(3.5, -2.6, -11)],
    ),
  );
  const back = plan(BACK.half, BACK.front, BACK.back);
  part(
    'head-back',
    stack(
      [82.6, plan(BACK.half - 0.45, BACK.front - 0.4, BACK.back + 0.6)],
      [84, back],
      [BACK.top, back],
    ),
  );
  // Its tall upright face is where the small laser of the STG-3Gb seats.
  part(
    'head-sensor',
    stack(
      [
        SHOULDER.z - 0.3,
        [
          [2.7, SHOULDER.front - 1.6],
          [2.7, CROWN.back + 1.2],
        ],
      ],
      [
        CROWN.top + 1.5,
        [
          [1.6, SHOULDER.front - 3.2],
          [1.6, SHOULDER.front - 5.6],
        ],
      ],
    ),
  );
  pairs(part)(
    'head-hub',
    sideways(
      disc(HUB.r, HUB.sunk + HUB.proud, 6),
      [BACK.half - HUB.sunk, HUB.y, HUB.z],
      6,
    ),
  );
  aerial(print.aerial, part);
}
