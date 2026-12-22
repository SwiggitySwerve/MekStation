/**
 * Read a damaged miniature the way a player sees it: loose pieces, visor glass
 * and helmet armor left standing over the stump. Shared by the tests that
 * prove what a head loss removes.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCutBounds } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import {
  type MechPartGroup,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { type IStripMesh, stripMesh } from '../gallery/stripMesh';
import { StripSupports } from '../gallery/stripSupports';

type Mesh = readonly IMiniatureSurface[];
type Shell = IStripMesh['shells'][number];

const span = (s: Shell): number => Math.max(...s.hi.map((h, k) => h - s.lo[k]));
const shellKey = (s: Shell): string =>
  [s.triangles.length, ...s.lo, ...s.hi].map((n) => n.toFixed(2)).join();

/** Connected pieces that reach no large part of the hull through touching or
 * nested pieces. Some prints already carry a few, so compare two states. */
export function loosePieces(mesh: Mesh, group: MechPartGroup): Set<string> {
  const parts = stripMesh(mesh, group);
  const contacts = new StripSupports(parts);
  const widest = Math.max(...parts.shells.map(span));
  const held = new Set(
    parts.shells.filter((s) => span(s) > 0.3 * widest).map((s) => s.id),
  );
  for (const id of held) {
    for (const next of contacts.neighbors(id)) held.add(next);
    for (const { id: other } of parts.shells) {
      if (held.has(other)) continue;
      if (contacts.embedded(other, id) || contacts.embedded(id, other))
        held.add(other);
    }
  }
  return new Set(parts.shells.filter((s) => !held.has(s.id)).map(shellKey));
}

/** Triangles of the cockpit glass around the head. A released model has its
 * weapons fused in, and their lenses use the same material as the visor. */
export function visorTriangles(mesh: Mesh, head: ISectionCutBounds): number {
  const near = (x: number, k: number) =>
    x > head.lo[k] - 1 && x < head.hi[k] + 1;
  let count = 0;
  for (const { material, positions, indices } of mesh) {
    if (material !== M.Eye) continue;
    for (let i = 0; i < indices.length; i += 3)
      if ([0, 1, 2].every((k) => near(positions[3 * indices[i] + k], k)))
        count += 1;
  }
  return count;
}

/** How far any surface inside a column stands above a ceiling that depends
 * only on depth, or 0 when nothing does. */
export function heightOver(
  mesh: Mesh,
  group: MechPartGroup,
  column: ISectionCutBounds,
  ceiling: (y: number) => number,
): number {
  let over = 0;
  for (const s of mesh) {
    if (s.group !== group) continue;
    for (const v of s.indices) {
      const p = [0, 1, 2].map((k) => s.positions[3 * v + k]);
      if (p.every((x, k) => x > column.lo[k] && x < column.hi[k]))
        over = Math.max(over, p[2] - ceiling(p[1]));
    }
  }
  return over;
}
