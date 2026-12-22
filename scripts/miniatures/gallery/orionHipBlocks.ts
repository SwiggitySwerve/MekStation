/**
 * At studio detail the Orion's hip drums carry a block of thigh geometry in
 * the upper group; the board mesh keeps the same block in the lower group,
 * where it leaves with the thigh. Such a block sits below the waist, touches
 * no upper shell and passes only through lower shells that leave with that
 * thigh. It reaches far below the waist, so the general waist-cap rule does
 * not apply.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { crosses } from '../mounts/checks';
import { selectedShells } from './cutsShell';
import { stripMesh, type IStripMesh } from './stripMesh';
import { fragmentTree } from './stripShellGeometry';

/** `parts` are the loose, unprotected upper shells on the thigh's side.
 * Returns nothing for any other body, so the general rules decide there. */
export function orionHipBlocks(
  modelId: string | undefined,
  body: readonly IMiniatureSurface[],
  upper: IStripMesh,
  parts: readonly IStripMesh['shells'][number][],
  thigh: ISectionCut,
): IStripMesh['shells'][number][] | undefined {
  if (modelId !== 'orion-on1-k') return;
  const lower = stripMesh(body, G.Lower);
  const leaving = selectedShells(body, lower, thigh);
  const waist = Math.max(...lower.shells.map((s) => s.hi[2]));
  return parts.filter((s) => {
    if (s.hi[2] > waist) return false;
    const tree = fragmentTree(upper, [s]);
    const mating = lower.shells.filter((t) =>
      crosses(tree, fragmentTree(lower, [t])),
    );
    return mating.length > 0 && mating.every((t) => leaving.includes(t));
  });
}
