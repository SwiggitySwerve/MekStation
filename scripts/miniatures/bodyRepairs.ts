/**
 * Repairs for pinned unarmed sculptures, before vertex compaction.
 * @spec docs/miniature-weapon-mounts.md
 */
import type { IBoardPart } from './boardParts';
import type { ISculptedBody } from './bodies/sculpted';
import type { IIndexedMesh } from './stl';

import { enclosesVolume } from './bodies/measure';
import {
  areaVector,
  dot,
  fromIndexed,
  sub,
  type Triangle,
} from './bodies/mesh';
import { tallyEdges } from './gallery/edgeTally';
import { enumerateShells } from './sourceShells';

interface IRepairSource extends IIndexedMesh {
  readonly faceParts: readonly string[];
  readonly restore: ReadonlySet<string>;
  readonly lock: ReadonlySet<string>;
}

const hasNoArea = (face: Triangle) => Math.hypot(...areaVector(face)) === 0;

/** A zero-area face [a,b,m] closes an edge split at m. Partition would
 * discard it and open the shell. Split its neighbor [b,a,c] into two real
 * faces with the same boundary, winding and paint. Never move a vertex. */
function splitEdges(
  raw: IIndexedMesh,
  names: readonly string[],
  parts: readonly string[],
): Uint32Array {
  const pending = new Set(parts);
  const mesh = fromIndexed(raw);
  const edges = tallyEdges(raw.indices, mesh.keys(), raw.positions.length / 3);
  const result = raw.indices.slice();
  const used = new Set<number>();
  for (const [face, tri] of mesh.entries()) {
    const name = names[face];
    if (!parts.includes(name) || !hasNoArea(tri)) continue;
    const error = () =>
      Error('Invalid split edge in ' + name + ' at face ' + face);
    const middle = tri.findIndex(
      (p, k) => dot(sub(tri[(k + 1) % 3], p), sub(tri[(k + 2) % 3], p)) < 0,
    );
    if (middle < 0) throw error();
    const ids = raw.indices.subarray(3 * face, 3 * face + 3);
    const m = ids[middle],
      a = ids[(middle + 1) % 3],
      b = ids[(middle + 2) % 3];
    const edge = edges.find(
      ({ ends: [lo, hi] }) => lo === Math.min(a, b) && hi === Math.max(a, b),
    );
    if (!edge || edge.faces.length !== 2 || edge.balance !== 0) throw error();
    const other = edge.faces.find((i) => i !== face);
    if (
      other === undefined ||
      names[other] !== name ||
      used.has(other) ||
      hasNoArea(mesh[other])
    )
      throw error();
    const neighbor = raw.indices.subarray(3 * other, 3 * other + 3);
    const c = neighbor[(neighbor.indexOf(b) + 2) % 3];
    result.set([b, m, c], 3 * face);
    result.set([m, a, c], 3 * other);
    used.add(other);
    pending.delete(name);
  }
  if (pending.size)
    throw Error('Missing split edge in ' + [...pending].join(', '));
  return result;
}

export function repairSource(
  raw: IIndexedMesh,
  plan: NonNullable<ISculptedBody['repairs']>,
): IRepairSource {
  const faceParts = plan.parts.flatMap(([name, count]) =>
    Array<string>(count).fill(name),
  );
  if (faceParts.length * 3 !== raw.indices.length)
    throw Error('Repair parts do not match source triangles');
  return {
    positions: raw.positions,
    indices: plan.splitEdges?.length
      ? splitEdges(raw, faceParts, plan.splitEdges)
      : raw.indices,
    faceParts,
    restore: new Set(plan.restore),
    lock: new Set(plan.lock),
  };
}

/** The first pass can reorder triangles or drop an entire small shell.
 * Group by source vertex, in order of the first source face. A single
 * paint name can cover several independent shells. */
export function repairedBoardParts(
  source: IRepairSource,
  reduced: Uint32Array,
  keepFaces?: ReadonlySet<number>,
): IBoardPart[] {
  const { positions, indices } = source;
  const shells = enumerateShells(positions, indices);
  const owner = new Int32Array(positions.length / 3).fill(-1);
  const groups = shells.map(({ id, triangles }): number[] => {
    for (const face of triangles)
      for (let j = 3 * face; j < 3 * face + 3; j++) owner[indices[j]] = id;
    return [];
  });
  for (let i = 0; i < reduced.length; i += 3) {
    const id = owner[reduced[i]];
    if (
      !groups[id] ||
      owner[reduced[i + 1]] !== id ||
      owner[reduced[i + 2]] !== id
    )
      throw Error('Reduced triangle crosses source shells');
    groups[id].push(reduced[i], reduced[i + 1], reduced[i + 2]);
  }
  return shells.map(({ id, triangles }) => {
    const corners = Uint32Array.from(groups[id]);
    const mesh = fromIndexed({ positions, indices: corners });
    const names = [...new Set(triangles.map((t) => source.faceParts[t]))];
    const locked = names.some((name) => source.lock.has(name));
    const restore =
      locked ||
      names.some((name) => source.restore.has(name)) ||
      !enclosesVolume(mesh) ||
      mesh.some(hasNoArea);
    // Keep intact head details at their first-pass shape. Further collapses
    // can move a surrounding rim over a pane without damaging either shell.
    const fixed =
      locked ||
      triangles.some((t) => keepFaces?.has(t)) ||
      (!restore && names.some((name) => name.startsWith('hd-')));
    if (!restore) return { corners, fixed };
    const original = new Uint32Array(3 * triangles.length);
    triangles.forEach((face, i) =>
      original.set(indices.subarray(3 * face, 3 * face + 3), 3 * i),
    );
    return { corners: original, fixed };
  });
}
