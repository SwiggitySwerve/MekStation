import type { AddPart, Mesh, Vec3 } from '../mesh';

import { HEAD_DROP, SIDE_CUT_SHARE } from '../galleryCuts';
import { box } from '../shapes';
import { hull } from '../solids';

/** Half the width over the forearm boxes, the widest point. */
export const HALF = 32;
const SIDE_CUT = 2 * HALF * SIDE_CUT_SHARE; // 10.24
export const CENTRE_EDGE = SIDE_CUT - 0.04;
export const SIDE_EDGE = SIDE_CUT + 0.04;
export const SIDE_OUT = 20.2;
export const WAIST = 56.5;
export const GLASS_BOTTOM = 88.6;
export const HEAD_CUT = GLASS_BOTTOM - HEAD_DROP;
export const TORSO_TOP = HEAD_CUT - 0.4;
export const HEAD_FLOOR = HEAD_CUT + 1;
export const HEAD_ROOF = 94;
/** Hull of right-side points on both sides of the middle. */
export const sym = (points: Vec3[]): Mesh =>
  hull(points.flatMap((p) => [p, [-p[0], p[1], p[2]] as Vec3]));

/** Separate flush covers with a narrow reveal down to the armour below. */
export function doors(
  part: AddPart,
  name: string,
  [left, right]: [number, number],
  y: number,
  low: number,
  seam: number,
  high: number,
) {
  part(name + '-lower', box(left, right, y - 1.6, y, low, seam - 0.22, 0.16));
  part(name + '-upper', box(left, right, y - 1.6, y, seam + 0.22, high, 0.16));
}
