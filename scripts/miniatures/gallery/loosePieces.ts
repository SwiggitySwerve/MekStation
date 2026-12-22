/**
 * Find pieces of a body that nothing holds up.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { stripMesh, type IStripMesh } from './stripMesh';
import { StripSupports } from './stripSupports';

/** Shells that neither touch nor sit inside the main body, directly or through
 * others. Both motion groups count together, so a hip resting on the lower
 * half is supported. The main body is the shell with the most triangles and
 * every shell longer than three tenths of the longest one. */
export function loosePieces(
  surfaces: readonly IMiniatureSurface[],
): Set<string> {
  const mesh = stripMesh(
    surfaces.map((s) => ({ ...s, group: G.Upper })),
    G.Upper,
  );
  const supports = new StripSupports(mesh),
    { shells } = mesh;
  const span = (s: IStripMesh['shells'][number]) =>
    Math.max(...s.hi.map((h, k) => h - s.lo[k]));
  const widest = Math.max(...shells.map(span));
  const most = Math.max(...shells.map((s) => s.triangles.length));
  const held = new Set(
    shells
      .filter((s) => s.triangles.length === most || span(s) > 0.3 * widest)
      .map((s) => s.id),
  );
  for (const id of held) {
    for (const next of supports.neighbors(id)) held.add(next);
    for (const other of shells)
      if (
        !held.has(other.id) &&
        (supports.embedded(id, other.id) || supports.embedded(other.id, id))
      )
        held.add(other.id);
  }
  return new Set(
    shells
      .filter((s) => !held.has(s.id))
      .map((s) => s.triangles.length + ':' + [...s.lo, ...s.hi].join(',')),
  );
}
