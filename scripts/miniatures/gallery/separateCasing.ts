/**
 * Refit only a linked gun's intersecting receiver. Keep the four original
 * barrel shells separate and require each to still touch the capped casing.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import type { ITrimPlane } from '../mounts/trimTypes';
import type { shellWitness } from './stripShellGeometry';

import { trimProtrusion } from '../mounts/trim';
import { StripEdits, stripMesh, type IStripMesh } from './stripMesh';
import { witnessedShell } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

export function separateCasing(
  source: readonly IMiniatureSurface[],
  group: IStripMesh['group'],
  barrels: readonly ReturnType<typeof shellWitness>[],
  cuts: readonly ITrimPlane[],
): readonly IMiniatureSurface[] | undefined {
  if (!barrels.length || !cuts.length || cuts.length > 2) return;
  let surfaces = source;
  for (let i = 0; i <= cuts.length; i++) {
    const mesh = stripMesh(surfaces, group);
    if (mesh.shells.length !== barrels.length + 1) return;
    // Trimming changes the welded shell ordinals, never a barrel face.
    const tubes = new Set(barrels.map((b) => witnessedShell(mesh, b)));
    if (tubes.has(undefined) || tubes.size !== barrels.length) return;
    const casing = mesh.shells.find((s) => !tubes.has(s));
    if (!casing) return;
    if (i === cuts.length) {
      const links = new ShellContacts(mesh);
      if (links.neighbors(casing.id).length === barrels.length) return surfaces;
      return;
    }
    const edits = new StripEdits(mesh);
    const cut = trimProtrusion(mesh, {
      shell: casing.id,
      plane: cuts[i],
      box: { lo: casing.lo, hi: casing.hi },
    });
    if (!edits.trim(cut)) return;
    surfaces = edits.apply(surfaces);
  }
}
