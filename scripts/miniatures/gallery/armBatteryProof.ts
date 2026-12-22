/**
 * Shared evidence for independently replaceable weapons on the arms.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { rosterStatus } from './rosters';
import type { IRemoval, IStripResult } from './types';

import { pairedBarrel } from './barrels';
import { pairedRemovals } from './registration';
import { frontFace } from './stripCandidates';
import { stripMesh } from './stripMesh';

export const batteryArms: readonly L[] = [L.LEFT_ARM, L.RIGHT_ARM];
export interface IArmStrips {
  readonly high: IStripResult;
  readonly low: IStripResult;
}

/** Assignment follows stock order. A reversed side would put the larger
 * weapon into the smaller socket even with a perfect geometric match. */
export function frontArmPair(
  status: ReturnType<typeof rosterStatus>,
): readonly [ModuleStyle, ModuleStyle] | undefined {
  if (status.issues) return;
  const [left, right] = batteryArms.map((arm) =>
    status.weapons.filter((w) => w.location === arm),
  );
  if (
    left.length !== 2 ||
    right.length !== 2 ||
    left.some(
      (w, i) =>
        w.isRearMounted !== false ||
        right[i].isRearMounted !== false ||
        w.style !== right[i].style,
    )
  )
    return;
  return [left[0].style, left[1].style];
}

type ArmCounts = readonly [left: number, right: number];

/** Test cap contact in the source mesh's own coordinate system. */
export function supportedArmRoots(
  { surfaces, removals }: IStripResult,
  counts: ArmCounts,
): readonly IRemoval[] | undefined {
  const roots = removals.filter((r) => batteryArms.includes(r.location));
  if (
    !roots.length ||
    batteryArms.some(
      (arm, i) => roots.filter((r) => r.location === arm).length !== counts[i],
    )
  )
    return;
  const capped = stripMesh(surfaces, G.Upper);
  for (const root of roots) {
    const [x, y, z] = root.center;
    const hit = frontFace(capped, undefined, x, z, 1);
    if (
      hit.triangle === undefined ||
      capped.protectedFaces.has(hit.triangle) ||
      Math.abs(hit.depth - y) > root.width * 0.01
    )
      return;
  }
  return roots;
}

/** A supported root and corresponding measured bore must survive every
 * edit on both meshes, including any work on the neighboring socket. */
export function confirmedArmStrips(
  high: IStripResult,
  low: IStripResult,
  counts: ArmCounts = [2, 2],
): IArmStrips | undefined {
  const studio = supportedArmRoots(high, counts);
  const board = studio && supportedArmRoots(low, counts);
  if (!board || !studio) return;
  const pairs = pairedRemovals(studio, board);
  if (
    pairs.size !== studio.length ||
    [...pairs].some(([b, a]) => !pairedBarrel(b, a))
  )
    return;
  return { high, low };
}
