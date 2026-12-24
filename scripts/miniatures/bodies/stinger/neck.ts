/**
 * The ring the Stinger's head stands in. The gallery removes a lost head by
 * cutting away all that rises above one plane, so the torso ends below that
 * plane inside a collar and the head starts just above it: the loss leaves a
 * raised lip round a recessed floor, and no cut face.
 */
import { type AddPart, type Point2, type Vec3 } from '../mesh';
import { turned } from '../shapes';
import { hull } from '../solids';
import { HEAD_CUT, NECK_FLOOR, NECK_Y } from './layout';
import { loft } from './parts';

/** Half the plan [x, y] of our collar, front to back. */
const OUTER: Point2[] = [
  [0, 8.3],
  [2.3, 8.2],
  [4.1, 5.2],
  [5.4, 2.2],
  [6.2, -0.4],
  [6.2, -6.6],
  [4.4, -9.2],
  [2.8, -12.3],
];
/** The same plan drawn in toward the post, all round. */
const INNER = OUTER.map(
  ([x, y]): Point2 => [0.78 * x, NECK_Y + 0.78 * (y - NECK_Y)],
);

const around = (half: readonly Point2[], z: number): Vec3[] =>
  [
    ...half,
    ...half
      .slice(1)
      .toReversed()
      .map(([x, y]) => [-x, y]),
  ].map(([x, y]): Vec3 => [x, y, z]);

/** The outer plan, drawn in for the chamfer of the lip. */
const DRAWN_IN = OUTER.map(([x, y]): Point2 => {
  const pull = y > 5 ? -0.4 : y > -2 ? -0.12 : 0.28;
  return [Math.max(0, x - 0.4), y + pull];
});

export function neck(part: AddPart): void {
  const bottom = NECK_FLOOR - 1.2;
  const lip = HEAD_CUT - 0.1;
  part(
    'neck-collar',
    loft(
      [
        around(INNER, bottom),
        around(OUTER, bottom),
        around(OUTER, lip - 0.6),
        around(DRAWN_IN, lip),
        around(INNER, lip),
      ],
      true,
    ),
  );
  // One flat floor: the artist's neck is narrower and would leave notches.
  const floor = INNER.map(
    ([x, y]): Point2 => [x && x + 0.25, y + (y > 0 ? 0.25 : -0.25)],
  );
  part(
    'neck-floor',
    hull([
      ...around(floor, NECK_FLOOR - 0.9),
      ...around(floor, NECK_FLOOR + 0.12),
    ]),
  );
  // The post carries the head. A lost head leaves its stub, the bearing.
  part(
    'neck-post',
    turned(
      [0, NECK_Y, NECK_FLOOR - 1],
      [
        [0, 0],
        [1.5, 0],
        [1.5, 3.4],
        [0, 3.4],
      ],
      6,
    ),
  );
}
