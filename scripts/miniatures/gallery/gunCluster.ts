/**
 * Whether neighboring measured barrels share one cast housing.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';

import { belowBeltRack } from './beltSeats';
import { HEEL_INSET } from './seats';
import { staggeredWaist } from './turnedBaySeats';

/** Casings closer than this share of their width are not one cast housing. */
const CAST_HOUSING_GAP = 0.75;

function spacing(
  seat: ISeatHardpoint,
  peer: ISeatHardpoint,
  staggered = false,
) {
  const fit = seat.barrelFit;
  const other = peer.barrelFit;
  if (
    !fit ||
    fit.estimated ||
    peer.id === seat.id ||
    !other ||
    other.estimated ||
    peer.group !== seat.group ||
    peer.section !== seat.section ||
    peer.location !== seat.location ||
    peer.facing !== seat.facing
  )
    return;
  const rest = seat.anchor.rest;
  const pose = peer.anchor.rest;
  if (
    Math.hypot(...rest.forward.map((x, k) => x - pose.forward[k])) > 0.04 ||
    Math.hypot(...rest.up.map((x, k) => x - pose.up[k])) > 0.04
  )
    return;
  const inverse = invertFrame(rest);
  const [x, y, z] = applyFrame(inverse, applyFrame(pose, [0, HEEL_INSET, 0]));
  const ratio = pose.scale / rest.scale;
  if (staggered) {
    // Only overlapping exposed intervals can require narrower housings.
    const end = y + ratio * (other.front - HEEL_INSET);
    if (y >= fit.front || end <= HEEL_INSET) return;
  } else if (
    Math.abs(y - HEEL_INSET) >
    0.1 *
      Math.min(fit.width, fit.height, ratio * other.width, ratio * other.height)
  )
    return;
  const horizontal = (2 * Math.abs(x)) / (fit.width + ratio * other.width);
  const vertical = (2 * z) / (fit.height + ratio * other.height);
  return { gap: Math.max(horizontal, Math.abs(vertical)) };
}

/** Adjacent emitters can share an overlapping cast housing. The separate
 * replacement modules must each fit inside their own transverse interval.
 * Depth and width are both measured in a single gun's local coordinates. */
export function clusterScale(
  seat: ISeatHardpoint,
  others: readonly ISeatHardpoint[],
  seats: readonly ISeatHardpoint[] = [],
): number {
  let scale = 1;
  const staggered = staggeredWaist(seat, seats);
  for (const peer of others) {
    // The underside of an angled launcher crosses the upper insert's
    // heel. Trial the smallest permitted replacement housing, leaving
    // the measured shaft, muzzle and reach unchanged. The caller must
    // recheck the meshes with both the plate and the empty cover.
    if (belowBeltRack(seat, peer, seats)) return CAST_HOUSING_GAP;
    const pair = spacing(seat, peer, staggered);
    if (pair && pair.gap >= CAST_HOUSING_GAP) scale = Math.min(scale, pair.gap);
  }
  return scale;
}
