/**
 * Remove the outstretched OTT-7J arm at the shoulder while leaving the
 * rear exhaust and the mast on the torso.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { retainsStump } from './cutsNested';
import { jumpContours } from './jumpCuts';
import { stripMesh } from './stripMesh';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

export function jumpArmCuts(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== 'ostscout-mid-jump') return cuts;
  const upper = cuts.filter((c) => c.section === S.RIGHT_UPPER_ARM);
  const arm = upper[0];
  const torso = cuts.find((c) => c.section === S.RIGHT_TORSO);
  const distal = cuts.filter(
    (c) => c.section === S.RIGHT_FOREARM || c.section === S.RIGHT_HAND,
  );
  if (
    upper.length !== 1 ||
    !torso ||
    distal.length !== 2 ||
    arm.group !== G.Lower ||
    arm.mode !== SectionCutMode.CLIP_AND_CAP ||
    !arm.clipBounds ||
    !arm.bounds ||
    arm.plane.normal[0] !== 1
  )
    return cuts;
  const mesh = stripMesh(surfaces, G.Lower);
  if (mesh.shells.length !== 1) return cuts;
  const unit = mesh.shells[0].hi[2] / 100;
  // At the wrist height the rear plume and extended fist are disjoint.
  // The grille over the shoulder flares outward below the mast. Keep
  // both contours inside the shoulder plane with a small clearance.
  const plume = jumpContours(mesh, 60 * unit).find(
    (b) => b.min.y < 0 && b.max.x > 0,
  );
  const grille = jumpContours(mesh, 85 * unit).filter((b) => b.max.x > 0);
  if (!plume || !grille.length) return cuts;
  const x = Math.max(plume.max.x, ...grille.map((b) => b.max.x)) + unit / 8;
  if (x >= arm.plane.point[0] || x <= torso.plane.point[0]) return cuts;
  const cut: ISectionCut = {
    ...arm,
    plane: { ...arm.plane, point: [x, 0, 0] },
  };
  const plan = cuts.map((c) => (c === arm ? cut : c));
  if (
    createSectionGeometryCheck(surfaces)(cut).length ||
    !retainsStump(surfaces, cut, distal) ||
    !closedCascade(surfaces, plan, torso)
  )
    return cuts;
  return plan;
}
