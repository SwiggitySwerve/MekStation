/**
 * Find artist details that belong to one motion group but have their only
 * supporting armor in the other. Never alter the artist surfaces here.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { crosses } from '../mounts/checks';
import { selectedShells } from './cutsShell';
import { stripMesh, type IStripMesh } from './stripMesh';
import { fragmentTree } from './stripShellGeometry';

type Tree = ReturnType<typeof fragmentTree>;
type Shell = IStripMesh['shells'][number];
export interface IFragment {
  readonly group: G;
  readonly shells: readonly number[];
  readonly label: string;
  readonly tree: Tree;
}

/** Only the small attachment needs a tree. Test intersecting hull triangles
 * in place, without rebuilding a spatial index for every damage state. */
export function attached(
  tree: Tree,
  group: G,
  hull: readonly IMiniatureSurface[],
): boolean {
  const box = new Box3();
  const pts = [new Vector3(), new Vector3(), new Vector3()] as const;
  const leaf = { box, items: [{ box, pts }] };
  const { min, max } = Math;
  const near = [...tree.box.min.toArray(), ...tree.box.max.toArray()];
  const clear = (p: Float32Array, a: number, b: number, c: number) => {
    for (let d = 0; d < 3; d++)
      if (
        max(p[a + d], p[b + d], p[c + d]) < near[d] ||
        min(p[a + d], p[b + d], p[c + d]) > near[d + 3]
      )
        return true;
    return false;
  };
  for (const { group: owner, positions, indices } of hull) {
    if (owner !== group) continue;
    for (let i = 0; i < indices.length; i += 3) {
      // Most of the hull is nowhere near the attachment.
      const a = 3 * indices[i],
        b = 3 * indices[i + 1],
        c = 3 * indices[i + 2];
      if (clear(positions, a, b, c)) continue;
      for (let j = 0; j < 3; j++)
        pts[j].fromArray(positions, 3 * indices[i + j]);
      box
        .makeEmpty()
        .expandByPoint(pts[0])
        .expandByPoint(pts[1])
        .expandByPoint(pts[2]);
      if (crosses(tree, leaf)) return true;
    }
  }
  return false;
}

/** Treat nearby shells conservatively as one piece. Sweep on X and join
 * overlapping pairs transitively, without filling the gaps in an L shape. */
function clusters(shells: readonly Shell[]) {
  const ordered = shells.slice().sort((a, b) => a.lo[0] - b.lo[0]);
  const owner = shells.map((shell) => [shell]);
  for (const [i, a] of ordered.entries()) {
    for (
      let j = i + 1;
      j < ordered.length && ordered[j].lo[0] <= a.hi[0];
      j++
    ) {
      const b = ordered[j];
      const first = owner[a.id],
        second = owner[b.id];
      if (
        first === second ||
        a.hi[1] < b.lo[1] ||
        a.lo[1] > b.hi[1] ||
        a.hi[2] < b.lo[2] ||
        a.lo[2] > b.hi[2]
      )
        continue;
      const [large, small] =
        first.length >= second.length ? [first, second] : [second, first];
      for (const shell of small) {
        large.push(shell);
        owner[shell.id] = large;
      }
    }
  }
  return Array.from(new Set(owner), (members) => {
    const box = new Box3();
    for (const { lo, hi } of members)
      box.expandByPoint(new Vector3(...lo)).expandByPoint(new Vector3(...hi));
    return { members, box, span: box.getSize(new Vector3()).lengthSq() };
  });
}

export { fragmentTree };

/** A supplementary shell cut takes only the selected pieces. Other upper
 * details still need a connection to the surviving lower body. */
export function survivingFragment(
  body: readonly IMiniatureSurface[],
  fragment: IFragment,
  cuts: readonly ISectionCut[],
): Tree | undefined {
  const own = cuts.filter((c) => c.group === fragment.group);
  if (!own.length) return fragment.tree;
  if (
    fragment.group !== G.Upper ||
    own.some((c) => c.mode !== SectionCutMode.REMOVE_SHELLS)
  )
    return;
  const mesh = stripMesh(body, fragment.group);
  const removed = new Set(own.flatMap((c) => selectedShells(body, mesh, c)));
  const kept = fragment.shells
    .map((id) => mesh.shells[id])
    .filter((s) => !removed.has(s));
  if (kept.length === fragment.shells.length) return fragment.tree;
  if (kept.length) return fragmentTree(mesh, kept);
}

const cache = new WeakMap<readonly IMiniatureSurface[], readonly IFragment[]>();

/** Weld the intact artist mesh just once across all cuts and seat retries.
 * Exclude the core (including ties), grounded feet and already-loose detail.
 * Overlapping boxes alone cannot prove a contact with the opposite group. */
export function supportedFragments(
  body: readonly IMiniatureSurface[],
): readonly IFragment[] {
  const previous = cache.get(body);
  if (previous) return previous;
  const result: IFragment[] = [];
  const groups = [G.Lower, G.Upper];
  if (groups.some((g) => !body.some((s) => s.group === g && s.indices.length)))
    return result;
  for (const group of groups) {
    const other = group === G.Lower ? G.Upper : G.Lower;
    const mesh = stripMesh(body, group);
    const pieces = clusters(mesh.shells);
    if (pieces.length < 2) continue;
    const largest = pieces.reduce((n, c) => Math.max(n, c.span), 0);
    const floor = pieces.reduce((z, c) => Math.min(z, c.box.min.z), Infinity);
    for (const { members, box, span } of pieces) {
      if (span === largest || (group === G.Lower && box.min.z === floor))
        continue;
      const tree = fragmentTree(mesh, members);
      if (!attached(tree, other, body)) continue;
      const ids = members.map((s) => s.id).sort((a, b) => a - b);
      result.push({
        group,
        shells: ids,
        label: group + '[' + ids.join(',') + ']',
        tree,
      });
    }
  }
  cache.set(body, result);
  return result;
}
