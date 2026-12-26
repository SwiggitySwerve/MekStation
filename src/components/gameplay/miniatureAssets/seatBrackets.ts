/**
 * What carries a gun on its point, sculpted in seat coordinates: the saddle
 * behind it, and the bracket or cradle of a gun lying on the armor.
 * @spec docs/miniature-weapon-mounts.md
 */
import type { FrameVec3 } from '../miniatureHierarchy/frames';
import type { ISeatSaddle } from '../miniatureHierarchy/hardpoints';
import type { Sculpt } from '../miniatureWorkshop/sculpture/sculpt';

import { GunSide } from '../miniatureHierarchy/hardpoints';
import { MechPartMaterial as M } from '../tabletop/mechKitParts';

/** The corners of a drawn gun in its own axes. */
export interface IBox {
  readonly lo: FrameVec3;
  readonly hi: FrameVec3;
}

/** Extend a side saddle to the bore axis for a narrower replacement.
 * Keep both edges of a backing plate that already spans the axis. */
export function saddle(f: Sculpt, { center, size, rake }: ISeatSaddle): void {
  const [x, y, z] = center;
  const [w, d, h] = size;
  const left = Math.min(0, x - w / 2);
  const right = Math.max(0, x + w / 2);
  // Shift the back to the slope of the plate while the barrel faces forward.
  const die = rake
    ? f.map('wedge', ([u, v, t]) => [
        u,
        v + ((y + d / 2 - v) / d) * ((u - x) * rake[0] + (t - z) * rake[1]),
        t,
      ])
    : f;
  die.block(
    'saddle',
    M.Frame,
    [(left + right) / 2, y, z],
    [right - left, d, h],
    0.06,
    0.05,
  );
}

/** The bracket of a gun on its side reaches this far into the armor. */
const BRACKET_BITE = 0.3;

/** Where a gun stands which lies on the armor with one side, from its point:
 * that side on the point, the middle level with it, the muzzle at `front`. */
export function sideRest(
  { lo, hi }: IBox,
  side: GunSide,
  front: number,
): FrameVec3 {
  const [x, z] = [-(lo[0] + hi[0]) / 2, -(lo[2] + hi[2]) / 2];
  const y = front - hi[1];
  if (side === GunSide.Bottom) return [x, y, -lo[2]];
  return [side === GunSide.Left ? -lo[0] : -hi[0], y, z];
}

/** A block from the middle of such a gun into the armor. It is shorter and
 * narrower than the gun, so that it shows only where the armor falls away. */
export function sideBracket(
  f: Sculpt,
  { lo, hi }: IBox,
  side: GunSide,
  front: number,
  post?: ISeatSaddle,
): void {
  const [width, length, height] = [0, 1, 2].map((d) => hi[d] - lo[d]);
  // From behind the casing to the middle, clear of the back of the gun.
  const middle = front - length * 0.675;
  const half = length * 0.175;
  let [y, reach] = [middle, length * 0.35];
  if (post && middle - half > post.center[1] + post.size[1] / 2) {
    // A short gun's bracket ends ahead of the post, so it runs back over it.
    const back = post.center[1] - post.size[1] / 2;
    reach = middle + half - back;
    y = back + reach / 2;
  }
  const deep = (side === GunSide.Bottom ? height : width) / 2 + BRACKET_BITE;
  const out = deep / 2 - BRACKET_BITE;
  const [center, size]: [FrameVec3, FrameVec3] =
    side === GunSide.Bottom
      ? [
          [0, y, out],
          [width / 3, reach, deep],
        ]
      : [
          [side === GunSide.Left ? out : -out, y, 0],
          [deep, reach, height / 3],
        ];
  f.block('bracket', M.Frame, center, size, 0.06, 0.05);
}
