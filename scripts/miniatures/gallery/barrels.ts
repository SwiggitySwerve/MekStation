/**
 * Reproduce a printed gun's bore and exposure in the original model frame.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  applyFrame,
  invertFrame,
  type FrameVec3,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { MIN_HOUSING_SCALE } from '@/components/gameplay/miniatureHierarchy/hardpointGeometry';
import {
  HardpointFacing,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';

import type { IBarrelAxis } from './barrelAxis';
import type { IRemoval } from './types';

import { HEEL_INSET } from './seats';

const distance = (a: FrameVec3, b: FrameVec3) =>
  Math.hypot(...a.map((n, i) => n - b[i]));
const contact = (axis: IBarrelAxis) =>
  applyFrame(axis.frame, [0, -axis.reach, 0]);

/** Both resolutions must independently identify the same bore before the
 * higher resolution measurement can guide either fit. Simplification moves
 * circular rims, so compare the actual tips, roots and directions as well as
 * the shaft dimensions. Never infer a direction from just a bounding box. */
export function pairedBarrel(
  board: IRemoval,
  studio: IRemoval,
): IBarrelAxis | undefined {
  const a = studio.axis,
    b = board.axis ?? board.supportAxis;
  if (
    !a ||
    !b ||
    studio.location !== board.location ||
    studio.rear !== board.rear ||
    studio.openings ||
    board.openings
  )
    return;
  // A capped, simplified end sometimes loses its projecting lip. Allow
  // shortening along the shaft only. Do not relax the radial or root test.
  const shortened =
    !board.axis && a.reach > b.reach && b.reach >= a.reach * 0.95;
  if (barrelAxesAgree(a, b, shortened)) return a;
}

export function barrelAxesAgree(
  a: IBarrelAxis,
  b: IBarrelAxis,
  shortened = false,
): boolean {
  const radius = Math.min(a.width, a.height, b.width, b.height) / 2;
  const tip = shortened
    ? applyFrame(a.frame, [0, b.reach - a.reach, 0])
    : a.frame.origin;
  if (
    distance(tip, b.frame.origin) > radius * 0.2 ||
    distance(contact(a), contact(b)) > radius * 0.2 ||
    distance(a.frame.forward, b.frame.forward) > 0.04 ||
    distance(a.frame.up, b.frame.up) > 0.04 ||
    Math.abs(a.width - b.width) > radius * 0.3 ||
    Math.abs(a.height - b.height) > radius * 0.3 ||
    (!shortened && Math.abs(a.reach - b.reach) > radius * 0.2)
  )
    return false;
  return true;
}

/** Reflect the muzzle and its local frame about the chassis centerline. */
export function mirroredBarrelAxesAgree(
  a: IBarrelAxis,
  b: IBarrelAxis,
): boolean {
  const mirror = ([x, y, z]: FrameVec3): FrameVec3 => [-x, y, z];
  const { frame } = a;
  return barrelAxesAgree(b, {
    ...a,
    frame: {
      ...frame,
      origin: mirror(frame.origin),
      forward: mirror(frame.forward),
      up: mirror(frame.up),
    },
  });
}

/** Both studio apertures must be present. Sparse board rims may confirm
 * their positions but can never establish the aperture count alone. */
function pairedTwin(board: IRemoval, studio: IRemoval) {
  const a = studio.twin,
    b = board.twin;
  if (!a || !b || !barrelAxesAgree(a, b)) return;
  for (const [i, mouth] of a.mouths.entries()) {
    const other = b.mouths[i];
    const radius = Math.min(mouth.radius, other.radius);
    if (
      !mouth.aperture ||
      Math.abs(a.separation - b.separation) > radius * 0.2 ||
      distance(mouth.tip, other.tip) > radius * 0.2 ||
      distance(mouth.root, other.root) > radius * 0.2 ||
      Math.abs(mouth.radius - other.radius) > radius * 0.15
    )
      return;
  }
  return a;
}

/** A pair of plain stubs may have no distinguishable muzzle. Their
 * measured extent is still preferable to a full-length projecting gun.
 * Leave conflicting angles or different prints for manual inspection. */
export function pairedEnvelope(
  board: IRemoval,
  studio: IRemoval,
): IRemoval['envelope'] {
  if (
    board.openings ||
    studio.openings ||
    board.location !== studio.location ||
    board.rear !== studio.rear ||
    board.kind !== studio.kind ||
    !board.reach ||
    !studio.reach
  )
    return;
  const { width, height, reach } = studio;
  const size = Math.min(width, height, board.width, board.height);
  const aligned = (r: IRemoval) =>
    !r.axis ||
    Math.hypot(r.axis.frame.forward[0], r.axis.frame.forward[2]) < 0.04;
  if (
    !aligned(studio) ||
    !aligned(board) ||
    size <= 0 ||
    Math.min(board.reach, reach) <= 0 ||
    distance(board.center, studio.center) > size * 0.16 ||
    Math.abs(board.reach - reach) > 0.1 * reach ||
    Math.abs(board.width - width) > 0.12 * width ||
    Math.abs(board.height - height) > 0.12 * height
  )
    return;
  const twin = pairedTwin(board, studio);
  if (twin)
    return { width: twin.width, height: twin.height, reach: twin.reach, twin };
  return { width, height, reach };
}

/** Preserve the measured plug depth and use the verified shaft center.
 * Only an unambiguous socket on the same limb and facing can claim it. */
export function fitBarrels(
  paired: readonly IRemoval[],
  seats: readonly ISeatHardpoint[],
): ISeatHardpoint[] {
  const available = paired.filter((r) => (r.axis || r.envelope) && !r.openings);
  return seats.map((seat) => {
    if (!available.length || seat.podFace || seat.emptyCover || seat.saddle)
      return seat;
    const old = seat.anchor.rest;
    const point = applyFrame(old, [0, HEEL_INSET, 0]);
    const candidates = available.filter(
      (root) =>
        root.location === seat.location &&
        root.rear === (seat.facing === HardpointFacing.REAR) &&
        distance(point, root.center) <= Math.min(root.width, root.height) / 2,
    );
    if (candidates.length !== 1) return seat;
    const root = candidates[0];
    const { axis, envelope } = root;
    const measured = axis ?? envelope?.twin;
    const { width, height, reach } = axis ?? envelope!;
    if (
      measured &&
      (measured.frame.forward[1] * old.forward[1] <= 0 ||
        distance(contact(measured), root.center) >
          Math.min(root.width, root.height) / 2)
    )
      return seat;
    if (!measured && (old.forward[0] || old.forward[2])) return seat;
    const limit = root.maxPlugScale;
    if (limit !== undefined && (!Number.isFinite(limit) || limit <= 0))
      return seat;
    available.splice(available.indexOf(root), 1);
    const scale = limit === undefined ? old.scale : Math.min(old.scale, limit);
    const center = measured ? contact(measured) : root.center;
    const pose = { ...(measured?.frame ?? old), origin: center, scale };
    const rest = { ...pose, origin: applyFrame(pose, [0, -HEEL_INSET, 0]) };
    const fitted = {
      ...seat,
      anchor: { ...seat.anchor, rest },
      barrelFit: {
        width: width / scale,
        height: height / scale,
        front: HEEL_INSET + reach / scale,
        ...(axis?.socketRadius !== undefined
          ? { socketRadius: axis.socketRadius / scale }
          : {}),
        ...(axis && root.sleeveWells && root.sleeveWells > 1
          ? { sleeveWells: root.sleeveWells }
          : {}),
        ...(axis && root.opticRim
          ? {
              rim: {
                front: HEEL_INSET + (reach + root.opticRim.extension) / scale,
                styles: root.opticRim.styles,
              },
            }
          : {}),
        ...(!axis ? { estimated: true as const } : {}),
      },
    };
    if (!axis || !root.boardRoof) return fitted;
    // The asymmetric frame projects higher than half the measured shaft.
    // Keep both the original axis and aperture depth on the reduced mesh.
    const { clearance, style } = root.boardRoof;
    const { weapons } = seatHardware(fitted, [style], MountLevel.Board);
    const local = transformByFrame(weapons[0], invertFrame(axis.frame));
    const top = groupBounds(local, seat.group).hi[2];
    const housingScale = clearance / top;
    if (!(housingScale >= MIN_HOUSING_SCALE && housingScale < 1)) return fitted;
    return {
      ...fitted,
      barrelFit: { ...fitted.barrelFit, housingScale, housingStyles: [style] },
    };
  });
}

export function matchesBarrel(
  seat: ISeatHardpoint,
  axis: IBarrelAxis,
): boolean {
  return !seat.barrelFit?.estimated && matchesBarrelFrame(seat, axis);
}

/** A twin cradle may preserve the physical frame even when the new
 * face differs. Never count that fit as a measured single barrel. */
export function matchesBarrelFrame(
  seat: ISeatHardpoint,
  axis: IBarrelAxis,
): boolean {
  const fit = seat.barrelFit;
  if (!fit) return false;
  const rest = seat.anchor.rest;
  return (
    distance(applyFrame(rest, [0, fit.front, 0]), axis.frame.origin) < 1e-5 &&
    distance(applyFrame(rest, [0, HEEL_INSET, 0]), contact(axis)) < 1e-5 &&
    distance(rest.up, axis.frame.up) < 1e-5 &&
    Math.abs(fit.width * rest.scale - axis.width) < 1e-5 &&
    Math.abs(fit.height * rest.scale - axis.height) < 1e-5
  );
}
