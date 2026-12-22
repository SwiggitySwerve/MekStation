/**
 * Keep elevated shoulder plates independent of their wrist emitters.
 * Each contact must be present on the intended section of this mesh.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  HardpointFacing,
  type ISeatHardpoint,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IGalleryGeometry, IRemoval } from './types';

import { seatScene } from './seatProjection';
import { distance, makeSeat } from './seats';

export function fitTripodSeats(
  surfaces: readonly IMiniatureSurface[],
  geometry: IGalleryGeometry,
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
  sockets: readonly ISeatHardpoint[],
  reference?: readonly ISeatHardpoint[],
): ISeatHardpoint[] {
  const seats = sockets.slice();
  if (
    geometry.configuration !== C.TRIPOD ||
    paired.filter((r) => r.openings === 20 && r.face?.wells?.length === 20)
      .length !== 2
  )
    return seats;
  const scene = seatScene(surfaces, geometry, cuts);
  if (!scene) return seats;
  const view = scene.along(scene.view(false), true);
  for (const location of [
    L.LEFT_ARM,
    L.RIGHT_ARM,
    L.LEFT_TORSO,
    L.RIGHT_TORSO,
    L.CENTER_TORSO,
  ]) {
    const roots = paired
      .filter((r) => r.location === location && !r.rear)
      .sort((a, b) => Number(!!a.openings) - Number(!!b.openings));
    const here = seats.filter(
      (s) => s.location === location && s.facing === HardpointFacing.FRONT,
    );
    if (!here.length || !roots.length) continue;
    const base = here[0];
    const row: ISeatHardpoint[] = [];
    for (const [i, root] of roots.entries()) {
      const id = i ? base.id + '-' + (i + 1) : base.id;
      const contacts = view.visible.get(location) ?? [];
      const sample = contacts.reduce<(typeof contacts)[number] | undefined>(
        (best, p) =>
          !best || distance(p.at, root.center) < distance(best.at, root.center)
            ? p
            : best,
        undefined,
      );
      if (
        !sample ||
        distance(sample.at, root.center) >
          Math.min(root.width, root.height) * 0.5
      )
        break;
      const scale =
        reference?.find((s) => s.id === id)?.anchor.rest.scale ??
        Math.min(scene.height / 50, Math.min(root.width, root.height) * 0.5);
      row.push(
        makeSeat(
          { sample, scale, forward: view.forward, up: view.up, score: 0 },
          id,
        ),
      );
    }
    if (row.length !== roots.length) continue;
    for (const seat of here) seats.splice(seats.indexOf(seat), 1);
    seats.push(...row);
  }
  return seats;
}
