/**
 * A matched pair of outboard pods can hang beside the forearms. Reconstruct
 * the full shell depth only when both upper inboard brackets are present.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { HardpointFacing } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { rimClearance } from '@/components/gameplay/miniatureHierarchy/podProfile';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ILauncherOutline } from './launcherOutline';
import type { ISeatScene } from './seatProjection';
import type { IRemoval } from './types';

import { printedFaces } from './printedInsert';
import { distance, seatContact } from './seats';
import { stripMesh } from './stripMesh';

interface IPodSupport {
  readonly root: IRemoval;
  readonly depth: number;
}

function mirror(left: ILauncherOutline, right: ILauncherOutline) {
  if (
    !left.wells ||
    !right.wells ||
    left.wells.length !== right.wells.length ||
    Math.abs(left.frame.origin[0] + right.frame.origin[0]) >
      left.width * 0.01 ||
    Math.abs(left.width - right.width) > left.width * 0.01 ||
    Math.abs(left.height - right.height) > left.height * 0.01
  )
    return false;
  return left.wells.every((w) =>
    right.wells!.some(
      (p) =>
        Math.hypot(w.x + p.x, w.z - p.z, w.radius - p.radius) < w.radius * 0.1,
    ),
  );
}

/** Find a continuous area on the inboard half. A central post or a patch
 * behind just one corner cannot carry an overhanging launcher. */
function bracket(
  scene: ISeatScene,
  seat: ISeatHardpoint,
  face: ILauncherOutline,
  sign: number,
) {
  const view = scene.along(face.frame, true);
  const local = invertFrame(face.frame);
  const { width, height, outline } = face;
  const patch = new Set<number>();
  for (const sample of view.visible.get(seat.location) ?? []) {
    if (sample.group !== seat.group) continue;
    const [x, y, z] = applyFrame(local, sample.at);
    if (y >= 0 || y < -width / 4 || !rimClearance(outline, x, z)) continue;
    const u = (-sign * x) / width,
      v = z / height;
    if (u >= 0 && u < 0.375 && v >= 0 && v < 0.375)
      patch.add(Math.floor(u * 8) + 3 * Math.floor(v * 8));
  }
  return patch.size === 9;
}

export function armPodContacts(
  original: readonly IMiniatureSurface[],
  scene: ISeatScene,
  paired: readonly IRemoval[],
  seats: readonly ISeatHardpoint[],
): ReadonlyMap<ISeatHardpoint, IPodSupport> | undefined {
  const pods = new Map<ISeatHardpoint, IPodSupport>();
  let mesh: ReturnType<typeof stripMesh> | undefined;
  let other: ILauncherOutline | undefined;
  for (const [arm, sign] of [
    [L.LEFT_ARM, -1],
    [L.RIGHT_ARM, 1],
  ] as const) {
    const roots = paired.filter((r) => r.location === arm && !r.rear);
    const rack = roots.find((r) => r.openings);
    const barrel = roots.find((r) => r.axis);
    const face = rack?.face;
    if (
      roots.length !== 2 ||
      !rack ||
      !barrel?.axis ||
      !face?.wells ||
      face.wells.length < 5 ||
      face.wells.length !== rack.openings ||
      face.projected ||
      face.ramp ||
      face.wells.some((w) => w.extension) ||
      rack.kind !== 'shell' ||
      rack.capTriangles ||
      !rack.reach ||
      rack.reach > face.width / 2 ||
      distance(barrel.axis.frame.forward, face.frame.forward) > 0.03 ||
      sign * (face.frame.origin[0] - barrel.center[0]) < face.width / 2 ||
      (other && !mirror(other, face))
    )
      return;
    const sockets = seats.filter(
      (s) =>
        s.group === G.Upper &&
        s.location === arm &&
        s.facing === HardpointFacing.FRONT,
    );
    const matched = sockets.filter(
      (s) => distance(seatContact(s), rack.center) < face.width / 4,
    );
    if (
      sockets.length !== 2 ||
      matched.length !== 1 ||
      !bracket(scene, matched[0], face, sign)
    )
      return;
    mesh ??= stripMesh(original, G.Upper);
    const faces = printedFaces(mesh, rack);
    if (!faces) return;
    const local = invertFrame(face.frame);
    let depth = 0;
    for (const tri of faces)
      for (const p of tri)
        depth = Math.max(depth, -applyFrame(local, p.toArray())[1]);
    if (
      depth < face.width ||
      depth > face.height * 1.4 ||
      [...pods.values()].some(
        (p) => Math.abs(p.depth - depth) > face.width * 0.01,
      )
    )
      return;
    pods.set(matched[0], { root: rack, depth });
    other = face;
  }
  return pods;
}
