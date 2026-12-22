/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';

/** A nested cut must remove nothing else after its parent is severed. */
export function retainsStump(
  body: readonly IMiniatureSurface[],
  parent: ISectionCut,
  below: readonly ISectionCut[],
): boolean {
  const stump = segmentBodySurfaces(body, [parent.section], [parent]);
  const result = segmentBodySurfaces(
    stump.surfaces,
    below.map((c) => c.section),
    below,
  );
  return !result.removedTriangles && !result.capTriangles;
}
