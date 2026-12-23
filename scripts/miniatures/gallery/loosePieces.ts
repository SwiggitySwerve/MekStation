/**
 * Find pieces of a body that nothing holds up.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { stripMesh, type IStripMesh } from './stripMesh';
import { boxesMeet, StripSupports } from './stripSupports';

/** How a test or a gallery check reads a body. */
export interface ILooseRule {
  /** Read this motion group alone. Without it both groups count together, so
   * a hip resting on the lower half is supported. */
  readonly group?: G;
  /** Let only shells longer than three tenths of the longest hold others up.
   * Without it the shell with the most triangles counts as main body too. */
  readonly longShellsOnly?: boolean;
}

/** After damage to this body, the loose pieces that it did not already have. */
export function newlyLoose(
  body: readonly IMiniatureSurface[],
  rule: ILooseRule = {},
): (after: readonly IMiniatureSurface[]) => readonly string[] {
  // Reading a body is slow, so read the intact one only once a loose piece asks.
  let before: ReadonlySet<string> | undefined;
  return (after) =>
    [...loosePieces(after, rule)].filter(
      (p) => !(before ??= loosePieces(body, rule)).has(p),
    );
}

/** Shells that neither touch nor sit inside the main body, directly or through
 * others. Each is named by its exact corner points, which no other shell can
 * share: they would be welded. */
function loosePieces(
  surfaces: readonly IMiniatureSurface[],
  { group, longShellsOnly }: ILooseRule,
): Set<string> {
  const mesh = stripMesh(
    surfaces
      .filter((s) => group === undefined || s.group === group)
      .map((s) => ({ ...s, group: G.Upper })),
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
      .filter(
        (s) =>
          span(s) > 0.3 * widest ||
          (!longShellsOnly && s.triangles.length === most),
      )
      .map((s) => s.id),
  );
  for (const id of held) {
    // Search trees cost far more than comparing boxes, so ask what touches
    // this shell only while an unheld one reaches its box.
    if (shells.some((o) => !held.has(o.id) && boxesMeet(o, shells[id])))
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
