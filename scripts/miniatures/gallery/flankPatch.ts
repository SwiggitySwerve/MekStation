/**
 * Match an open fold of torso armor hidden in the pelvis bounds. The
 * conversion can split the fold below the horizontal waist plane.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  liveEdges,
  pointKey,
} from '@/components/gameplay/miniatureHierarchy/clipEdgeSplits';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { IFragment } from './verifyFragments';

import { stripMesh, type IStripMesh } from './stripMesh';
import { shellTree } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

/** Restrict this second look to a single side patch reaching the waist
 * within a grounded, center-spanning pelvis. A genuine leg contact vetoes
 * a transfer even if the patch also touches the upper body. */
export function flankPatch(
  body: readonly IMiniatureSurface[],
): IFragment | undefined {
  const { lo, hi } = groupBounds(body, G.Lower);
  const lower = stripMesh(body, G.Lower);
  const pelvis = lower.shells.find(
    (s) => s.lo[0] < 0 && s.hi[0] > 0 && s.lo[2] === lo[2] && s.hi[2] === hi[2],
  );
  if (!pelvis) return;
  const patches = lower.shells.filter(
    (s) =>
      (s.hi[0] < 0 || s.lo[0] > 0) &&
      s.lo[2] > lo[2] &&
      s.hi[2] === hi[2] &&
      [0, 1].every((i) => s.lo[i] > pelvis.lo[i] && s.hi[i] < pelvis.hi[i]),
  );
  if (!patches.length) return;
  // Closed waist caps can share these bounds. Only an open fold with a
  // complete opposing rim qualifies. Never break a tie by shell order.
  const upper = stripMesh(body, G.Upper);
  let id: number | undefined;
  for (const patch of patches) {
    if (!matchesFlankPatch(lower, new Set([patch.id]), upper)) continue;
    if (id !== undefined) return;
    id = patch.id;
  }
  if (id === undefined) return;
  if (new ShellContacts(lower).neighbors(id).length) return;
  return {
    group: G.Lower,
    shells: [id],
    label: 'lower[' + id + ']',
    tree: shellTree(lower, id),
  };
}

/** Every directed boundary edge of the fold must have one and only
 * one opposite edge on the same central casting. A vertex match alone
 * cannot establish ownership, nor can a completely closed island. */
export function matchesFlankPatch(
  lower: IStripMesh,
  ids: ReadonlySet<number>,
  upper: IStripMesh,
): boolean {
  if (ids.size !== 1) return false;
  const patch = lower.shells[Array.from(ids)[0]];
  const pairs: [number, number][] = [];
  for (const t of patch.triangles) {
    const [a, b, c] = lower.indices.subarray(t * 3, t * 3 + 3);
    pairs.push([a, b], [b, c], [c, a]);
  }
  const { edges } = liveEdges(pairs, { preserveMultiplicity: true });
  if (edges.length < 3) return false;
  const key = (m: IStripMesh, i: number) =>
    pointKey(
      m.positions[i * 3],
      m.positions[i * 3 + 1],
      m.positions[i * 3 + 2],
    );
  const rim = new Map(edges.flat().map((i) => [key(lower, i), i]));
  const wanted = new Set(edges.map(([a, b]) => b + '>' + a));
  const seen = new Set<string>(),
    vertices = new Map<number, number>();
  for (let i = 0; i < upper.positions.length / 3; i++) {
    const v = rim.get(key(upper, i));
    if (v !== undefined) vertices.set(i, v);
  }
  let owner: number | undefined;
  for (let k = 0; k < upper.indices.length; k += 3) {
    for (let j = 0; j < 3; j++) {
      const a = vertices.get(upper.indices[k + j]);
      const b = vertices.get(upper.indices[k + ((j + 1) % 3)]);
      if (a === undefined || b === undefined) continue;
      if (wanted.has(b + '>' + a)) return false;
      const edge = a + '>' + b;
      if (!wanted.has(edge)) continue;
      const current = upper.shellByTriangle[k / 3];
      if (seen.has(edge) || (owner !== undefined && current !== owner))
        return false;
      owner = current;
      seen.add(edge);
    }
  }
  if (owner === undefined || seen.size !== edges.length) return false;
  const shell = upper.shells[owner];
  return shell.lo[0] < 0 && shell.hi[0] > 0 && shell.hi[2] > patch.hi[2];
}
