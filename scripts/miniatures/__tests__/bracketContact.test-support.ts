/**
 * Measures how much of a bracket rests on armor.
 * @spec docs/miniature-weapon-mounts.md
 */
import { Ray, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { transformByFrame } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { invertFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { GunSide } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { crosses, firstHit, meshTree } from '../mounts/checks';
import { hasFaces, shellsAround, type Tree } from './meshRays.test-support';

/** The share of a bracket which has to rest on the armor of its section. */
export const HELD = 0.8;
/** A bare gun rests on the flat of its back, not on parts farther ahead. */
const FLAT = 0.05;
/** A post rests on its foot alone, not on the bracket it carries. */
const FOOT = 0.9;
/** A face which only touches the armor lies this far inside it. */
const TOUCH = 0.001;
const STEPS = 12;

/** The axis from the armor to the gun, and its direction on that axis. */
function bearing(side?: GunSide): readonly [0 | 1 | 2, number] {
  if (side === undefined) return [1, 1];
  if (side === GunSide.Bottom) return [2, 1];
  return [0, side === GunSide.Left ? 1 : -1];
}

/** Samples the actual rear face of a part, as far ahead of its rearmost point
 * as `within`. It rests on armor where that face is inside it, so a gun sunk in
 * a sleeve or a housing counts as held too, and a gap behind it does not. */
function heldShare(
  part: Tree,
  armor: Tree,
  side: GunSide | undefined,
  within: number,
): number {
  const { min, max } = part.box;
  const [axis, sign] = bearing(side);
  const [u, v] = [0, 1, 2].filter((i) => i !== axis);
  const ray = new Ray(),
    hit = new Vector3();
  let held = 0,
    samples = 0;
  for (let i = 0; i < STEPS; i++)
    for (let j = 0; j < STEPS; j++) {
      const at = (d: number, k: number) =>
        min.getComponent(d) +
        ((max.getComponent(d) - min.getComponent(d)) * (k + 0.5)) / STEPS;
      ray.origin.setComponent(u, at(u, i)).setComponent(v, at(v, j));
      ray.origin.setComponent(
        axis,
        (sign < 0 ? max : min).getComponent(axis) - sign * 0.1,
      );
      ray.direction.set(0, 0, 0).setComponent(axis, sign);
      const back = firstHit(part, ray, hit);
      if (!Number.isFinite(back) || back - 0.1 > within) continue;
      samples++;
      ray.origin.addScaledVector(ray.direction, back - TOUCH);
      if (shellsAround(armor, ray, hit) > 0) held++;
    }
  if (!samples) throw Error('A part without a rear face can rest on nothing');
  return held / samples;
}

/** The share of each bracket of a seat that rests on the armor, or of the gun
 * itself where nothing carries it. A gun which its bracket does not touch adds
 * a share of 0. A seat has to carry a gun, as a cover alone holds nothing.
 * `side` is where the armor lies when that is neither behind the gun nor
 * stated by the seat. */
export function heldShares(
  seat: ISeatHardpoint,
  { supports, weapons }: ReturnType<typeof seatHardware>,
  armor: readonly IMiniatureSurface[],
  side: GunSide | undefined = seat.extraPoint?.side,
): number[] {
  if (!weapons.length || !weapons.every(hasFaces))
    throw Error(`No gun on ${seat.id}`);
  // The seat's own axes, at the size of the body.
  const local = invertFrame({ ...seat.anchor.rest, scale: 1 });
  const behind = meshTree(transformByFrame(armor, local));
  const share = (part: readonly IMiniatureSurface[], within: number) =>
    heldShare(meshTree(transformByFrame(part, local)), behind, side, within);
  if (!supports.length) return weapons.map((gun) => share(gun, FLAT));
  const post = seat.extraPoint?.side && seat.saddle;
  const bracket = meshTree(supports);
  return [
    ...supports.map((plate) => share([plate], post ? FOOT : Infinity)),
    ...weapons.filter((gun) => !crosses(meshTree(gun), bracket)).map(() => 0),
  ];
}
