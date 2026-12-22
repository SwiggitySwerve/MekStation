/**
 * Keep the Whitworth's inboard elbow with the arm and the Assassin's fins
 * with the back when the firing arm is lost.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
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

export function mediumArmCuts(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  const left = modelId === 'whitworth-wth-1';
  if (!left && modelId !== 'assassin-asn-21') return cuts;
  const single = (section: S) => {
    const found = cuts.filter((c) => c.section === section);
    if (
      found.length === 1 &&
      found[0].group === G.Upper &&
      found[0].mode === SectionCutMode.CLIP_AND_CAP
    )
      return found[0];
  };
  const arm = single(left ? S.LEFT_UPPER_ARM : S.RIGHT_UPPER_ARM);
  const elbow = single(left ? S.LEFT_FOREARM : S.RIGHT_FOREARM);
  const torso = single(left ? S.LEFT_TORSO : S.RIGHT_TORSO);
  const sign = left ? -1 : 1;
  if (
    !arm ||
    !torso ||
    arm.plane.normal[0] !== sign ||
    torso.plane.normal[0] !== sign ||
    !elbow?.clipBounds ||
    !elbow.bounds ||
    elbow.plane.normal[1] !== 1
  )
    return cuts;

  // On both prints the elbow and waist form separate contours at 11/16
  // of the height. The Assassin's rear fins are behind the firing arm.
  const { lo, hi, has } = groupBounds(surfaces, G.Upper);
  if (!has) return cuts;
  const layer = jumpContours(stripMesh(surfaces, G.Upper), (hi[2] * 11) / 16);
  const waist = layer.find((b) => b.min.x < 0 && b.max.x > 0);
  if (!waist) return cuts;
  const edge = left ? waist.min.x : waist.max.x;
  const inner = left
    ? Math.max(...layer.filter((b) => b.max.x < edge).map((b) => b.max.x))
    : Math.min(
        ...layer
          .filter((b) => b.min.x > edge && b.min.y > 0)
          .map((b) => b.min.x),
      );
  // The angled rifle reaches further inward than the hanging elbow.
  // Reserve enough of the gap for the cheek rack to stay on its torso.
  const x = inner + (edge - inner) * (left ? 0.25 : 0.4);
  if (
    !Number.isFinite(x) ||
    sign * x <= sign * torso.plane.point[0] ||
    sign * x >= sign * arm.plane.point[0]
  )
    return cuts;
  const cut: ISectionCut = {
    ...arm,
    plane: { point: [x, 0, 0], normal: arm.plane.normal },
    ...(!left && {
      clipBounds: true,
      bounds: { lo: [lo[0], 0, elbow.bounds.lo[2]] as const, hi },
    }),
  };
  const plan = cuts.map((c) => (c === arm ? cut : c));
  if (
    createSectionGeometryCheck(surfaces)(cut).length ||
    !retainsStump(surfaces, cut, [elbow]) ||
    !closedCascade(surfaces, plan, torso)
  )
    return cuts;
  return plan;
}
