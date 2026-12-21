/**
 * A turned shoulder and its staggered waist row occupy distinct contact
 * patches. Keep the launcher first for stock and custom loadout assignment.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointFacing,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ISeatScene } from './seatProjection';
import type { IRemoval } from './types';

import { distance, makeSeat, type IChoice } from './seats';

export function seatTurnedBays(
  scene: ISeatScene,
  roots: readonly IRemoval[],
  seat: ISeatHardpoint,
  result: ISeatHardpoint[],
): boolean {
  if (
    roots.length !== 4 ||
    seat.facing !== HardpointFacing.FRONT ||
    (seat.location !== L.LEFT_TORSO && seat.location !== L.RIGHT_TORSO)
  )
    return false;
  const tray = roots.find((r) => r.openings === 6);
  const guns = roots
    .filter((r) => r.axis)
    .sort((a, b) => a.center[2] - b.center[2]);
  const face = tray?.face;
  if (
    !tray?.reach ||
    face?.wells?.length !== 6 ||
    face.frame.forward[0] < 0.2 ||
    guns.length !== 3 ||
    guns.some(
      (g) =>
        distance(g.axis!.frame.forward, face.frame.forward) > 0.001 ||
        g.center[2] > tray.center[2] - face.height,
    )
  )
    return false;
  const local: ISeatHardpoint[] = [];
  for (const [i, root] of [tray, ...guns].entries()) {
    const frame = root.axis?.frame ?? face.frame;
    const at = applyFrame(frame, [0, -(root.axis?.reach ?? tray.reach), 0]);
    const size = root.axis?.width ?? Math.min(face.width, face.height);
    let best: IChoice | undefined;
    for (const sample of scene.along(frame, true).visible.get(seat.location) ??
      []) {
      const d = distance(at, sample.at);
      if (d > size * 0.2 || (best && best.score >= -d)) continue;
      best = {
        sample,
        forward: frame.forward,
        up: frame.up,
        score: -d,
        scale: size * (root.axis ? 0.38 : 0.25),
      };
    }
    if (!best) return false;
    local.push(makeSeat(best, i ? seat.id + '-' + (i + 1) : seat.id));
  }
  result[result.indexOf(seat)] = local[0];
  result.push(...local.slice(1));
  return true;
}

/** Heel depths change along the diagonal. Permit a staggered clearance
 * trial only for three real shafts below a common six-bore shoulder. */
export function staggeredWaist(
  seat: ISeatHardpoint,
  seats: readonly ISeatHardpoint[],
): boolean {
  if (
    seat.facing !== HardpointFacing.FRONT ||
    seat.anchor.rest.forward[0] < 0.2 ||
    (seat.location !== L.LEFT_TORSO && seat.location !== L.RIGHT_TORSO)
  )
    return false;
  const row = seats.filter(
    (s) =>
      s.section === seat.section &&
      s.location === seat.location &&
      s.facing === seat.facing,
  );
  const rack = row.find((s) => s.podFace?.profile?.wells?.length === 6);
  if (row.length !== 4 || !rack) return false;
  return row.every(
    (s) =>
      s === rack ||
      (s.barrelFit &&
        !s.barrelFit.estimated &&
        s.anchor.rest.origin[2] < rack.anchor.rest.origin[2] &&
        distance(s.anchor.rest.forward, rack.anchor.rest.forward) < 0.001),
  );
}
