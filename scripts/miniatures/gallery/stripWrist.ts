/**
 * Keep the upper half of a detached knuckle out of the torso barrel scan.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { ICandidate } from './stripCandidates';
import type { IGalleryGeometry } from './types';

import { matchesWaistRims } from './moveShells';
import { touchingShells } from './repairArm';
import { stripMesh, type IStripMesh } from './stripMesh';
import { supportedFragments } from './verifyFragments';

/** A short projection on the waist plane can look like a side gun. Verify
 * the exact opposing rim on this candidate and physically connected fingers
 * beneath it. A nearby loose decoration cannot disqualify a real barrel. */
export function splitKnuckle(
  body: readonly IMiniatureSurface[],
  geometry: IGalleryGeometry,
  upper: IStripMesh,
  candidate: ICandidate,
  location: L,
  waist: number,
): boolean {
  if (
    upper.group !== G.Upper ||
    geometry.configuration !== C.BIPED ||
    (location !== L.RIGHT_TORSO && location !== L.LEFT_TORSO) ||
    candidate.kind !== 'shell' ||
    candidate.lo[2] !== waist ||
    candidate.lo[1] <= 0
  )
    return false;

  for (const { group, tree, shells } of supportedFragments(body)) {
    const { min, max } = tree.box;
    if (
      group !== G.Lower ||
      shells.length < 2 ||
      min.y <= 0 ||
      max.z !== waist ||
      (location === L.RIGHT_TORSO ? min.x <= 0 : max.x >= 0)
    )
      continue;
    const lower = stripMesh(body, G.Lower);
    const parts = shells.map((i) => lower.shells[i]);
    if (touchingShells(lower, parts, parts[0]).size !== parts.length) continue;
    if (
      parts.some(
        (s) =>
          s.hi[2] === waist &&
          matchesWaistRims(lower, new Set([s.id]), upper, waist, 1, {
            shell: candidate.shell,
          }),
      )
    )
      return true;
  }
  return false;
}
