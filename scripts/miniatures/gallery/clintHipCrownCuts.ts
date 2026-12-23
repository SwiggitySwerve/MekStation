/**
 * A Clint thigh reaches the waist beside the pelvis, with a thin crown plate
 * on it in the upper group. A flat or sloped cut below the waist leaves the
 * top of the lost thigh on the hip, so hinge each thigh cut on the measured
 * hip wall at the waist, then take the crown standing on that thigh.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { bipedLegs, hingedThighPlane, solePelvis } from './bipedLegCuts';
import { CLINT_CHASSIS, clintHipCrown } from './clintHipCrown';
import { jointGap } from './mediumLegCuts';
import { stripMesh } from './stripMesh';
import { replaceThighRoots } from './thighRoots';
import { createSectionGeometryCheck } from './verifySections';

export function clintHipCrownCuts(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== CLINT_CHASSIS) return cuts;
  const found = bipedLegs(surfaces, cuts);
  if (!found) return cuts;
  const { waist, center } = found;
  const gap = jointGap(stripMesh(surfaces, G.Lower), found);
  if (!gap) return cuts;
  const changes = replaceThighRoots(
    surfaces,
    found,
    [-1, 1].map((sign) => {
      const wall = center + sign * gap.halfWidth;
      return { wall, plane: hingedThighPlane(sign > 0, wall, waist) };
    }),
  );
  if (!changes) return cuts;
  const whole = cuts.map((c) => changes.get(c) ?? c);
  const crowns = [...changes.values()].flatMap(
    (c) => clintHipCrown(surfaces, whole, c.section) ?? [],
  );
  const check = createSectionGeometryCheck(surfaces);
  if (crowns.length !== changes.size || crowns.some((c) => check(c).length))
    return cuts;
  // Both legs together must leave one closed pelvis between the walls.
  if (!solePelvis(surfaces, [...changes.values(), ...crowns])) return cuts;
  return [...whole, ...crowns];
}
