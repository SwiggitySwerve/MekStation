/**
 * Whether neighboring measured barrels share one cast housing.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';

import { HEEL_INSET } from './seats';

/** Casings closer than this share of their width are not one cast housing. */
const CAST_HOUSING_GAP = 0.75;

/** Adjacent emitters can share an overlapping cast housing. Depth and width
 * are both measured in a single gun's local coordinates. */
export function sharesCasting(
  seat: ISeatHardpoint,
  peer: ISeatHardpoint,
): boolean {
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
    return false;
  const rest = seat.anchor.rest;
  const pose = peer.anchor.rest;
  if (
    Math.hypot(...rest.forward.map((x, k) => x - pose.forward[k])) > 0.04 ||
    Math.hypot(...rest.up.map((x, k) => x - pose.up[k])) > 0.04
  )
    return false;
  const inverse = invertFrame(rest);
  const [x, y, z] = applyFrame(inverse, applyFrame(pose, [0, HEEL_INSET, 0]));
  const ratio = pose.scale / rest.scale;
  if (
    Math.abs(y - HEEL_INSET) >
    0.1 *
      Math.min(fit.width, fit.height, ratio * other.width, ratio * other.height)
  )
    return false;
  const horizontal = (2 * Math.abs(x)) / (fit.width + ratio * other.width);
  const vertical = (2 * z) / (fit.height + ratio * other.height);
  const gap = Math.max(horizontal, Math.abs(vertical));
  return gap >= CAST_HOUSING_GAP && gap < 1;
}
