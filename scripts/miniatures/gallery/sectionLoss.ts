/**
 * Lose sections of a bare body exactly as the app does.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import type { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  resolveOmittedSections,
  type SectionId,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

export interface ISectionLoss {
  /** The lost sections and everything that leaves with them. */
  readonly omitted: readonly SectionId[];
  /** The cuts that these losses use, for checking their seams. */
  readonly selected: readonly ISectionCut[];
  readonly after: readonly IMiniatureSurface[];
}

/** Pass the cutter the whole table, not only the cuts that match. It falls
 * back to generic cuts when it is given none, so a loss without a cut of its
 * own would otherwise change a body that the app leaves alone. An empty table
 * is refused: the generic cuts are not in `selected`, so their open seams
 * would pass unseen. */
export function loseSections(
  surfaces: readonly IMiniatureSurface[],
  lost: readonly SectionId[],
  cuts: readonly ISectionCut[],
  configuration?: MechConfiguration,
): ISectionLoss {
  if (!cuts.length) throw Error('Cannot lose a section without section cuts');
  const omitted = resolveOmittedSections(lost, configuration);
  return {
    omitted,
    selected: cuts.filter((c) => omitted.includes(c.section)),
    after: segmentBodySurfaces(surfaces, omitted, cuts).surfaces,
  };
}
