/**
 * Shared geometric checks on separate artist weapon shells.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IStripMesh } from './stripMesh';

import { crosses, meshTree } from '../mounts/checks';

type Shell = IStripMesh['shells'][number];

interface IShellWitness {
  readonly lo: Shell['lo'];
  readonly hi: Shell['hi'];
  readonly triangles: number;
}

/** Prior removals can renumber shells. A whole piece still has exactly
 * the same bounds and triangle count in the untouched source. */
export const shellWitness = ({ lo, hi, triangles }: Shell): IShellWitness => ({
  lo,
  hi,
  triangles: triangles.length,
});

export function witnessedShell(
  mesh: IStripMesh,
  witness: IShellWitness,
): Shell | undefined {
  const parts = mesh.shells.filter(
    (s) =>
      s.triangles.length === witness.triangles &&
      s.lo.every((v, i) => v === witness.lo[i] && s.hi[i] === witness.hi[i]),
  );
  if (parts.length === 1) return parts[0];
}

/** A rigid transform preserves face order. Re-welding at the new
 * coordinates may join or split shells, so verify every triangle. */
export function matchingShell(
  mesh: IStripMesh,
  part: Shell,
): Shell | undefined {
  const shell = mesh.shells[mesh.shellByTriangle[part.triangles[0]]];
  if (
    shell?.triangles.length === part.triangles.length &&
    part.triangles.every((t) => mesh.shellByTriangle[t] === shell.id)
  )
    return shell;
}

export const span = (s: Shell, i: number): number => s.hi[i] - s.lo[i];
export const tip = (s: Shell, sign: number): number =>
  sign > 0 ? s.hi[1] : -s.lo[1];

/** Give the contact tree only the selected faces. For small parts copy
 * their corners, so indexing a bolt never allocates the entire torso.
 * For larger selections reuse the welded positions and index them directly. */
export function fragmentTree(
  mesh: IStripMesh,
  members: readonly Pick<Shell, 'triangles'>[],
): ReturnType<typeof meshTree> {
  const count = members.reduce((n, s) => n + s.triangles.length * 3, 0);
  const indices = new Uint32Array(count);
  const compact = count * 3 < mesh.positions.length;
  const positions = compact ? new Float32Array(3 * count) : mesh.positions;
  let k = 0;
  for (const { triangles } of members)
    for (const t of triangles)
      for (let j = 0; j < 3; j++) {
        const v = mesh.indices[t * 3 + j];
        indices[k] = compact ? k : v;
        if (compact)
          for (let d = 0; d < 3; d++)
            positions[k * 3 + d] = mesh.positions[v * 3 + d];
        k++;
      }
  return meshTree([{ positions, indices }]);
}

const shellTrees = new WeakMap<
  IStripMesh,
  Map<number, ReturnType<typeof meshTree>>
>();

export function shellTree(
  mesh: IStripMesh,
  id: number,
  triangles?: readonly number[],
): ReturnType<typeof meshTree> {
  if (triangles) return fragmentTree(mesh, [{ triangles }]);
  let trees = shellTrees.get(mesh);
  if (!trees) shellTrees.set(mesh, (trees = new Map()));
  let tree = trees.get(id);
  if (!tree) trees.set(id, (tree = fragmentTree(mesh, [mesh.shells[id]])));
  return tree;
}

/** Verify every required physical contact and rule out connections to
 * neighboring hardware. Overlapping boxes alone do not establish contact. */
export function attachedOnlyTo(
  mesh: IStripMesh,
  part: Shell,
  required: readonly number[],
): boolean {
  const fitting = shellTree(mesh, part.id);
  if (!required.every((id) => crosses(fitting, shellTree(mesh, id))))
    return false;
  return !mesh.shells.some(
    (s) =>
      s.id !== part.id &&
      !required.includes(s.id) &&
      s.lo.every((v, i) => v <= part.hi[i] && s.hi[i] >= part.lo[i]) &&
      crosses(fitting, shellTree(mesh, s.id)),
  );
}

/** Distinguish a tapering insert or brace from a second, boxy bore.
 * The tip must narrow in both dimensions. */
export function tapered(mesh: IStripMesh, rail: Shell, sign: number): boolean {
  const end = tip(rail, sign) - span(rail, 1) * 0.04;
  const points = new Set<number>();
  for (const face of rail.triangles)
    for (let k = 0; k < 3; k++) {
      const p = mesh.indices[face * 3 + k] * 3;
      if (sign * mesh.positions[p + 1] >= end) points.add(p);
    }
  if (points.size < 3) return false;
  return [0, 2].every((i) => {
    const values = Array.from(points, (p) => mesh.positions[p + i]);
    const extent = Math.max(...values) - Math.min(...values);
    return extent > 0 && extent < span(rail, i) * 0.65;
  });
}
