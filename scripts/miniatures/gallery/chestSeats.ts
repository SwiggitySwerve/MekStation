/**
 * Prefer real chest plates over a shoulder that projects inside the arm cut.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IChoice } from './seats';
import type { IRemoval } from './types';

import { backs, frontFace } from './stripCandidates';
import { stripMesh } from './stripMesh';

/** A separate shoulder can carry an arm barrel and still overlap the
 * nominal torso window. Only replace that plug if its opposite is on a
 * single center casting with a matching, independently visible panel.
 * The reflected point is a search target, never a new attachment. */
export function matchedChestPlate(
  body: readonly IMiniatureSurface[],
  roots: readonly IRemoval[],
  left: FrameVec3,
  right: FrameVec3,
  choices: (side: L) => Iterable<IChoice>,
): IChoice | undefined {
  const front = roots.filter((r) => !r.rear);
  if (
    front.some(
      (r) => r.location === L.LEFT_TORSO || r.location === L.RIGHT_TORSO,
    ) ||
    !front.some((r) => r.location === L.LEFT_ARM) ||
    !front.some((r) => r.location === L.RIGHT_ARM)
  )
    return;
  const outer = left[1] < right[1] ? left : right;
  const inner = outer === left ? right : left;
  const sign = outer === left ? -1 : 1;
  const side = sign < 0 ? L.LEFT_TORSO : L.RIGHT_TORSO;
  const arm = sign < 0 ? L.LEFT_ARM : L.RIGHT_ARM;
  const step = sign * (outer[0] + inner[0]);
  if (
    step <= 0 ||
    inner[1] - outer[1] < step / 2 ||
    Math.abs(outer[2] - inner[2]) > step / 4
  )
    return;
  const mesh = stripMesh(body, G.Upper);
  const owner = ([x, y, z]: FrameVec3) => {
    const hit = frontFace(mesh, undefined, x, z, 1);
    if (
      hit.shell !== undefined &&
      hit.triangle !== undefined &&
      !mesh.protectedFaces.has(hit.triangle) &&
      Math.abs(hit.depth - y) < 1e-4
    )
      return mesh.shells[hit.shell];
  };
  const shoulder = owner(outer),
    chest = owner(inner);
  if (
    !shoulder ||
    !chest ||
    chest.lo[0] >= 0 ||
    chest.hi[0] <= 0 ||
    (sign < 0 ? shoulder.hi[0] >= 0 : shoulder.lo[0] <= 0) ||
    !front.some(
      (r) =>
        r.location === arm && r.kind === 'shell' && backs(mesh, shoulder, r),
    )
  )
    return;
  for (const choice of choices(side)) {
    const {
      sample: { at, incidence, group },
      scale,
    } = choice;
    if (
      group === G.Upper &&
      incidence >= 0.95 &&
      step > scale &&
      Math.hypot(at[0] + inner[0], at[1] - inner[1], at[2] - inner[2]) <=
        scale * 0.01 &&
      owner(at) === chest
    )
      return choice;
  }
}
