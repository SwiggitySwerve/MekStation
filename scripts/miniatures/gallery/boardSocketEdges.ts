/**
 * Retain any pre-existing source boundaries. A simplifier can leave a long
 * edge opposite two short ones. Split it at the original vertex before
 * applying relief so the two sides follow exactly the same bevel.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Line3, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  edgeSplits,
  liveEdges,
  pointKey,
} from '@/components/gameplay/miniatureHierarchy/clipEdgeSplits';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import type { IStripResult } from './types';

import { recessSurface, type ISocketPatch } from './boardSocketPatch';
import { stripMesh } from './stripMesh';

type Mesh = IStripResult['surfaces'];

function boundary(body: Mesh) {
  const { indices, positions } = stripMesh(body, G.Upper);
  const pairs: [number, number][] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i],
      b = indices[i + 1],
      c = indices[i + 2];
    pairs.push([a, b], [b, c], [c, a]);
  }
  const { edges } = liveEdges(pairs, { preserveMultiplicity: true });
  const point = (i: number) => new Vector3().fromArray(positions, 3 * i);
  const key = (i: number) => pointKey(...point(i).toArray());
  const counts = new Map<string, number>();
  for (const [a, b] of edges) {
    const k = key(a) + '>' + key(b);
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return { edges, point, counts };
}

function localSplits(
  { edges, point }: ReturnType<typeof boundary>,
  patch: ISocketPatch,
) {
  const splits = edgeSplits();
  const out = new Map<number, Set<number>>();
  for (const [a, b] of edges) {
    if (!out.has(a)) out.set(a, new Set());
    out.get(a)!.add(b);
  }
  for (const [a, b] of edges) {
    for (const c of out.get(b) ?? []) {
      if (!out.get(c)?.has(a)) continue;
      const p = point(c),
        local = p.clone().sub(patch.origin);
      if (
        local.dot(patch.forward) >= 0 ||
        patch.planes.some((h) => h.gradient.dot(local) + h.offset <= 0)
      )
        continue;
      const edge = new Line3(point(a), point(b));
      const t = edge.closestPointToPointParameter(p, false);
      if (t > 0 && t < 1 && edge.at(t, new Vector3()).distanceTo(p) < 1e-5)
        splits.record(edge.start.toArray(), edge.end.toArray(), p.toArray());
    }
  }
  return splits;
}

function editable(s: IMiniatureSurface) {
  return (
    s.material === M.Armor || s.material === M.Trim || s.material === M.Frame
  );
}

/** Reject any new directed open edge, including a change in multiplicity.
 * Touching a protected detail invalidates the whole proposed patch. */
export function patchSocket(body: Mesh, patch: ISocketPatch): Mesh | undefined {
  const before = boundary(body),
    splits = localSplits(before, patch);
  const result: IMiniatureSurface[] = [];
  for (const s of body) {
    if (s.group !== G.Upper) {
      result.push(s);
      continue;
    }
    const next = recessSurface(splits.stitch(s), patch);
    if (!next || (next !== s && !editable(s))) return;
    result.push(next);
  }
  for (const [key, n] of boundary(result).counts)
    if (n > (before.counts.get(key) ?? 0)) return;
  return result;
}
