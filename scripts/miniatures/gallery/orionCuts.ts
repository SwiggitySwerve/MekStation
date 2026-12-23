/**
 * Orion damage cuts. Losing a leg must also take the hip block that the
 * studio mesh carries in the upper group (see orionHipBlocks). Losing an arm
 * also trims the shoulder rim flat (see orionArmBreaks).
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { legDetail } from './lightLegDetail';
import { orionArmBreaks } from './orionArmBreaks';

function hipBlocks(
  modelId: string,
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  const sides = [S.LEFT_THIGH, S.RIGHT_THIGH];
  if (cuts.some((c) => c.group === G.Upper && sides.includes(c.section)))
    return cuts;
  const [left, right] = sides.map((id) => legDetail(body, cuts, id, modelId));
  return left && right ? [...cuts, left, right] : cuts;
}

export function orionCuts(
  modelId: string,
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== 'orion-on1-k') return cuts;
  return [...hipBlocks(modelId, body, cuts), ...orionArmBreaks(body, cuts)];
}
