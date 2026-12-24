import { HEAD_DROP, SIDE_CUT_SHARE } from '../galleryCuts';
import { mapVertices, type Mesh, type Point2 } from '../mesh';
import { extrude } from '../shapes';

/** Recess plate edges from either side of a section cut. The joint
 * drums reach the plane and connect the sections. */
export const SEAM = 0.02;
export const HALF_WIDTH = 44;
export const CENTRE_EDGE = HALF_WIDTH * 2 * SIDE_CUT_SHARE;
export const ARM_EDGE = HALF_WIDTH * 0.6;
export const MID = (CENTRE_EDGE + ARM_EDGE) / 2;
export const SHOULDER = 69;
export const WALL = { front: 10, rear: -9, low: 51.4, high: 80.6, roof: 83 };
export const NECK = { y: 1.5, r: 4.6, cut: 78.6 - HEAD_DROP };
export const DECK = 70.6;
export const WAIST = 46.8;

/** Extrude a side elevation across the body, chamfer facing out to +X. */
export const across = (
  profile: Point2[],
  inner: number,
  outer: number,
  bevel = 0.55,
): Mesh =>
  mapVertices(
    extrude(
      profile.map(([y, z]) => [-y, z]),
      inner,
      outer,
      bevel,
    ),
    ([x, y, z]) => [y, -x, z],
  );
