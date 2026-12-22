/**
 * Preserve the launcher on a flank with two independently measured waist
 * inserts. Their stepped contacts are much closer than whole pod sockets.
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

import { distance, makeSeat, seatContact } from './seats';

/** A single splayed launcher above two forward-facing laser inserts.
 * The full width of each stepped shell must clear the center bearing. */
function beltBank(roots: readonly IRemoval[], edge: number) {
  if (roots.length !== 3) return;
  const [rack, top, lower] = roots.toSorted(
    (a, b) => b.center[2] - a.center[2],
  );
  if (rack.location !== L.LEFT_TORSO && rack.location !== L.RIGHT_TORSO) return;
  const sign = rack.location === L.LEFT_TORSO ? -1 : 1;
  if (
    rack.openings !== 15 ||
    rack.axis ||
    rack.face?.wells?.length !== rack.openings ||
    rack.face.frame.forward[2] <= 0 ||
    sign * rack.face.frame.forward[0] <= 0 ||
    roots.some(
      (r) => r.location !== rack.location || r.rear || r.kind !== 'shell',
    )
  )
    return;
  if (
    [top, lower].some(
      (r) =>
        !r.axis ||
        r.openings ||
        r.axis.frame.forward[1] < 0.999 ||
        r.axis.reach <= 0 ||
        r.axis.reach >= r.height ||
        r.center[1] <= rack.center[1] ||
        Math.abs(r.center[0] - rack.center[0]) > r.height * 0.08 ||
        r.center[2] >= rack.center[2] - rack.height / 2 ||
        sign * r.center[0] - r.width / 2 <= edge ||
        sign * r.axis.frame.origin[0] - r.axis.width / 2 <= edge,
    )
  )
    return;
  if (
    top.center[1] <= lower.center[1] ||
    top.center[2] - lower.center[2] <= (top.height + lower.height) / 2
  )
    return;
  return [rack, top, lower] as const;
}

export function beltRacks(
  roots: readonly IRemoval[],
  edge = 0,
): IRemoval[] | undefined {
  if (roots.length !== 6) return;
  const left = beltBank(
    roots.filter((r) => r.location === L.LEFT_TORSO),
    edge,
  );
  const right = beltBank(
    roots.filter((r) => r.location === L.RIGHT_TORSO),
    edge,
  );
  if (left && right) return [left[0], right[0]];
}

/** Limit the clearance trial to the upper of two aligned, short bores
 * directly below a canted plate. The lower bore stays full size. */
export function belowBeltRack(
  seat: ISeatHardpoint,
  peer: ISeatHardpoint,
  seats: readonly ISeatHardpoint[],
): boolean {
  if (
    seat.facing !== HardpointFacing.FRONT ||
    (seat.location !== L.LEFT_TORSO && seat.location !== L.RIGHT_TORSO) ||
    peer.podFace?.profile?.wells?.length !== 15 ||
    peer.anchor.rest.forward[2] <= 0
  )
    return false;
  const row = seats.filter(
    (s) =>
      s.location === seat.location &&
      s.facing === seat.facing &&
      s.section === seat.section &&
      s.group === seat.group,
  );
  if (row.length !== 3 || !row.includes(peer) || !row.includes(seat))
    return false;
  const lower = row.find((s) => s !== peer && s !== seat);
  if (
    !lower ||
    ![seat, lower].every(
      (s) =>
        s.barrelFit &&
        !s.barrelFit.estimated &&
        s.anchor.rest.forward[1] > 0.999 &&
        s.barrelFit.front < s.barrelFit.height,
    )
  )
    return false;
  const [x, y, z] = seatContact(seat),
    [u, v, w] = seatContact(lower),
    [a, b, c] = seatContact(peer);
  const h = seat.barrelFit!.height * seat.anchor.rest.scale;
  return (
    Math.abs(x - u) < h / 10 &&
    Math.abs(a - x) < h / 10 &&
    y > v &&
    v > b &&
    z > w + h &&
    z < c
  );
}

export function seatBeltGuns(
  scene: ISeatScene,
  roots: readonly IRemoval[],
  seat: ISeatHardpoint,
  result: ISeatHardpoint[],
): boolean {
  if (seat.facing !== HardpointFacing.FRONT) return false;
  const bank = beltBank(roots, 0);
  if (!bank) return false;
  const placed: ISeatHardpoint[] = [];
  for (const [i, root] of bank.entries()) {
    const frame = root.axis?.frame ?? root.face!.frame;
    const { forward, up } = frame;
    const at = root.axis
      ? applyFrame(frame, [0, -root.axis.reach, 0])
      : root.center;
    const view = scene.along(frame, true);
    const sample = view.visible
      .get(seat.location)
      ?.find(
        (p) =>
          p.group === seat.group &&
          p.section === seat.section &&
          p.incidence > 0.5 &&
          distance(p.at, at) < 1 / view.density,
      );
    if (!sample) return false;
    // Keep the heel within the short visible tube. A full-size coupling
    // extends through the sloping plate directly above the upper laser.
    const scale = root.axis
      ? Math.min(root.axis.width, root.axis.height) / 4
      : scene.height / 50;
    placed.push(
      makeSeat(
        { sample: { ...sample, at }, score: 0, forward, up, scale },
        seat.id + (i ? '-' + (i + 1) : ''),
      ),
    );
  }
  result[result.indexOf(seat)] = placed[0];
  result.push(...placed.slice(1));
  return true;
}
