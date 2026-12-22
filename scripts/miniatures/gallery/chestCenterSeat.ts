/**
 * Keep the unmarked center plug below the cockpit between two measured
 * chest collars. The side grilles can look flat enough to win a generic
 * patch search, but a shared bracket there can cross a torso cut.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import {
  HardpointFacing,
  HEEL_INSET,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { fitShoulderBrackets } from './shoulderBrackets';

import { frontFace } from './stripCandidates';
import { stripMesh } from './stripMesh';

type Chest = Pick<
  Parameters<typeof fitShoulderBrackets>[0],
  'cuts' | 'surfaces' | 'paired'
>;

export function fitChestCenterSeat(
  { cuts, surfaces, paired }: Chest,
  seats: readonly ISeatHardpoint[],
): readonly ISeatHardpoint[] {
  const center = seats.filter(
    (s) => s.location === L.CENTER_TORSO && s.facing === HardpointFacing.FRONT,
  );
  const [seat] = center;
  if (
    center.length !== 1 ||
    seat.section !== S.CENTER_TORSO ||
    !seat.customOnly ||
    seat.barrelFit ||
    seat.emptyCover ||
    seat.podFace ||
    seat.saddle ||
    seat.weaponLayouts ||
    seat.allowed ||
    seat.launcherGrade !== undefined ||
    paired.some((r) => r.location === seat.location && !r.rear)
  )
    return seats;
  const rest = seat.anchor.rest;
  const head = cuts.find(
    (c) =>
      c.section === S.HEAD &&
      c.group === seat.group &&
      c.clipBounds &&
      c.plane.normal[1] === 1,
  )?.bounds;
  if (!head || rest.forward[1] !== 1 || rest.up[2] !== 1) return seats;
  const { scale } = rest;
  const x = (head.lo[0] + head.hi[0]) / 2;
  // One bracket half-height plus a tenth of a unit of head clearance.
  const z = head.lo[2] - 1.1 * scale;
  const mesh = stripMesh(surfaces, seat.group);
  const hit = frontFace(mesh, undefined, x, z, 1);
  // Sample the center and both outer shoulders of the twin bracket on
  // this detail level. A narrow ridge or a split panel cannot support it.
  const span = 1.6 * scale;
  if (x - span <= head.lo[0]) return seats;
  for (const sample of [
    hit,
    frontFace(mesh, undefined, x - span, z, 1),
    frontFace(mesh, undefined, x + span, z, 1),
  ]) {
    if (
      sample.triangle === undefined ||
      mesh.materialByTriangle[sample.triangle] !== M.Armor ||
      sample.shell !== hit.shell ||
      Math.abs(sample.depth - hit.depth) > 0.05 * scale
    )
      return seats;
  }
  const origin = [x, hit.depth - HEEL_INSET * scale, z] as const;
  return seats.map((s) =>
    s === seat
      ? { ...s, anchor: { ...s.anchor, rest: { ...rest, origin } } }
      : s,
  );
}
