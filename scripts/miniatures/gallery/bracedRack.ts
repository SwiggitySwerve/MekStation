/**
 * On a paired rack behind a projecting cockpit, the upper shoulder can
 * support the full insert even when a deeper torso seam would stay open.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import {
  applyFrame,
  type IFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointFacing,
  type ISectionCut,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';

import type { ILauncherOutline } from './launcherOutline';
import type { IRemoval } from './types';

import { distance, seatContact } from './seats';

/** Verify the board's own apertures against the fitted studio rack.
 * Keep each original contour, scale, depth and pose for detail review. */
function corroborated(root: IRemoval, reference: readonly ISeatHardpoint[]) {
  const face = root.face;
  if (
    root.kind !== 'shell' ||
    root.rear ||
    !root.openings ||
    root.openings < 4 ||
    !face?.wells ||
    face.wells.length !== root.openings ||
    face.ramp ||
    face.projected
  )
    return false;
  const candidates = reference.filter(
    (s) => s.location === root.location && s.facing === HardpointFacing.FRONT,
  );
  const [seat] = candidates;
  const pod = seat?.podFace;
  const previous = pod?.profile?.wells;
  if (
    candidates.length !== 1 ||
    !pod ||
    !previous ||
    previous.length !== root.openings ||
    pod.profile?.ramp ||
    distance(seatContact(seat), root.center) >
      Math.min(root.width, root.height) / 2
  )
    return false;
  return matchingRail(face, seat.anchor.rest, pod.front, previous);
}

/** Check raw board observations before sharing a higher-detail outline.
 * The reference can be an original lip or the fitted studio hardware. */
export function matchingRail(
  face: ILauncherOutline,
  frame: IFrame,
  front: number,
  previous: NonNullable<ILauncherOutline['wells']>,
): boolean {
  if (!face.wells || face.wells.length !== previous.length) return false;
  // A line of four centers alone cannot distinguish a plate pitched
  // around that line. Bound the angular drift across the entire rack.
  const drift =
    distance(frame.forward, face.frame.forward) *
    Math.max(face.width, face.height);
  const unmatched = new Set(previous);
  for (const { x, z, radius, extension } of face.wells) {
    if (extension) return false;
    const center = applyFrame(face.frame, [x, 0, z]);
    const well = previous.find(
      (w) =>
        !w.extension &&
        distance(center, applyFrame(frame, [w.x, front, w.z])) <
          Math.min(radius, w.radius * frame.scale) / 4,
    );
    if (!well || !unmatched.delete(well)) return false;
    const prior = well.radius * frame.scale;
    const smaller = Math.min(radius, prior);
    if (drift > smaller / 4 || smaller < 0.75 * Math.max(radius, prior))
      return false;
  }
  return true;
}

export function bracedRackPlate(
  head: ISectionCut,
  side: ISectionCut,
  pair: readonly IRemoval[],
  reference: readonly ISeatHardpoint[],
  inner: number,
): ISectionCut | undefined {
  const sign = side.plane.normal[0];
  if (
    !side.bounds ||
    !head.bounds ||
    head.plane.normal[1] !== 1 ||
    Math.abs(sign) !== 1 ||
    pair.length !== 2 ||
    inner <= sign * (sign < 0 ? head.bounds.lo : head.bounds.hi)[0] ||
    !pair.every((r) => corroborated(r, reference))
  )
    return;
  const root = pair.find((r) => sign * r.center[0] > 0);
  if (!root) return;
  const { lo, hi } = side.bounds;
  const bottom = Math.max(lo[2], head.bounds.lo[2]);
  const front = Math.min(hi[1], head.plane.point[1]);
  const [x, y, z] = root.center;
  const wall = side.plane.point[0];
  if (
    z - root.height / 2 <= bottom ||
    z + root.height / 2 >= hi[2] ||
    y <= lo[1] ||
    y >= front ||
    sign * (x - wall) >= root.width / 4 ||
    sign * (wall - x) >= root.width / 2
  )
    return;
  // Overlap the retained flank slightly to avoid a coincident cap.
  const edge = wall + (sign * root.width) / 100;
  return {
    ...side,
    plane: { point: [sign * inner, 0, 0], normal: side.plane.normal },
    clipBounds: true,
    bounds: {
      lo: [sign < 0 ? edge : 0, lo[1], bottom],
      hi: [sign < 0 ? 0 : edge, front, hi[2]],
    },
  };
}
