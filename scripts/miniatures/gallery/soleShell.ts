/**
 * What a loss must leave of the lower group: a single shell with every new
 * seam closed. A closed seam alone can hide a loose fragment beside it.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { stripMesh, type IStripMesh } from './stripMesh';
import { countOpenSeams } from './verifySeams';

/** `after` is `body` segmented by `cuts`. */
export function soleLowerShell(
  body: readonly IMiniatureSurface[],
  after: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): IStripMesh | undefined {
  if (countOpenSeams(body, after, cuts)) return;
  const mesh = stripMesh(after, G.Lower);
  if (mesh.shells.length === 1) return mesh;
}
