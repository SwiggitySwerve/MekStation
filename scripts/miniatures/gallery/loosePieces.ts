/**
 * Find pieces of a body that nothing holds up.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { stripMesh, type IStripMesh } from './stripMesh';
import { StripSupports } from './stripSupports';

/** After damage to this body, the loose pieces that it did not already have. */
export function newlyLoose(
  body: readonly IMiniatureSurface[],
): (after: readonly IMiniatureSurface[]) => readonly string[] {
  const before = loosePieces(body);
  return (after) => [...loosePieces(after)].filter((p) => !before.has(p));
}

/** Shells that neither touch nor sit inside the main body, directly or through
 * others. Both motion groups count together, so a hip resting on the lower
 * half is supported. The main body is the shell with the most triangles and
 * every shell longer than three tenths of the longest one. Each is named by
 * its corner points, which no other shell can share: they would be welded. */
function loosePieces(surfaces: readonly IMiniatureSurface[]): Set<string> {
  const mesh = stripMesh(
    surfaces.map((s) => ({ ...s, group: G.Upper })),
    G.Upper,
  );
  const { positions: p, indices } = mesh;
  const corners = (t: number) =>
    [0, 1, 2].map((j) => {
      const i = 3 * indices[3 * t + j];
      return pointKey(p[i], p[i + 1], p[i + 2]);
    });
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
      .map((s) => [...new Set(s.triangles.flatMap(corners))].sort().join('|')),
  );
}
