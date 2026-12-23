/**
 * Preserve cross-shell support when removing entire weapon assemblies.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Triangle, Vector3 } from 'three';

import type { IStripMesh } from './stripMesh';

import { crosses } from '../mounts/checks';
import { shellTree } from './stripShellGeometry';

type Tree = ReturnType<typeof shellTree>;

// Avoid casting along axis-aligned seams on the simplified meshes.
const directions = [
  new Vector3(1, 0.234, 0.0167),
  new Vector3(0.0177, 1, -0.221),
  new Vector3(-0.239, -0.024, 1),
].flatMap((v) => [v.normalize(), v.clone().negate()]);

/** An entry cancels an exit. The signed sum has the same parity as the
 * unsigned crossing count, including when a face is wound backwards. */
function crossings(tree: Tree, ray: Ray, hit: Vector3): number {
  if (!ray.intersectsBox(tree.box)) return 0;
  if (!tree.items)
    return crossings(tree.l!, ray, hit) + crossings(tree.r!, ray, hit);
  let count = 0;
  for (const { pts } of tree.items)
    if (ray.intersectTriangle(...pts, false, hit))
      count += Triangle.isFrontFacing(...pts, ray.direction) ? -1 : 1;
  return count;
}

type Box = Pick<IStripMesh['shells'][number], 'lo' | 'hi'>;

/** Boxes that overlap or just touch. Shells whose boxes don't meet can't be
 * in contact, so callers may skip the search for them on this test alone. */
export function boxesMeet(a: Box, b: Box): boolean {
  return a.lo.every((v, i) => v <= b.hi[i] && a.hi[i] >= b.lo[i]);
}

/** Many passes ask the same welded mesh which shells touch. */
const contacts = new WeakMap<IStripMesh, Map<number, readonly number[]>>();

/** Check only the neighborhood of a proposed whole-shell removal. A loose
 * ornament already disconnected in the print cannot invalidate a safe edit.
 * Partial trims and caps are checked separately against their cut contours. */
export class ShellContacts {
  private readonly contacts: Map<number, readonly number[]>;

  constructor(protected readonly mesh: IStripMesh) {
    let known = contacts.get(mesh);
    if (!known) contacts.set(mesh, (known = new Map()));
    this.contacts = known;
  }

  neighbors(id: number): readonly number[] {
    const prior = this.contacts.get(id);
    if (prior) return prior;
    const part = this.mesh.shells[id];
    const result: number[] = [];
    for (const other of this.mesh.shells) {
      if (
        other.id !== id &&
        boxesMeet(other, part) &&
        crosses(shellTree(this.mesh, id), shellTree(this.mesh, other.id))
      )
        result.push(other.id);
    }
    this.contacts.set(id, result);
    return result;
  }
}

export class StripSupports extends ShellContacts {
  private readonly gone = new Set<number>();

  /** With no surface intersection, a connected insert can be completely
   * buried in its retained housing. A hollow socket does not support it
   * just because its bounding box surrounds the insert. */
  embedded(inner: number, outer: number): boolean {
    const a = this.mesh.shells[inner],
      b = this.mesh.shells[outer];
    if (!b.lo.every((v, i) => v < a.lo[i] && b.hi[i] > a.hi[i])) return false;
    const ray = new Ray(),
      hit = new Vector3();
    const first = this.mesh.indices[3 * a.triangles[0]];
    ray.origin.fromArray(this.mesh.positions, 3 * first);
    const tree = shellTree(this.mesh, outer);
    const cast = (v: Vector3) => {
      ray.direction.copy(v);
      return crossings(tree, ray, hit);
    };
    const sample = directions.map(cast);
    if (sample.every((n) => Math.abs(n) % 2 === 1)) return true;

    // Two overlapping layers of the same casing can both face outward.
    // Distinguish that from an empty tube by requiring one or two net
    // exits along every ray from every vertex of the connected insert.
    const outward = (n: number) => n === 1 || n === 2;
    if (!sample.every(outward)) return false;
    const seen = new Set([first]);
    for (const t of a.triangles) {
      for (let k = 0; k < 3; k++) {
        const vertex = this.mesh.indices[3 * t + k];
        if (seen.has(vertex)) continue;
        seen.add(vertex);
        ray.origin.fromArray(this.mesh.positions, 3 * vertex);
        if (!directions.every((v) => outward(cast(v)))) return false;
      }
    }
    return true;
  }

  /** Every retained neighbor of a connected group of removed pieces must
   * still be reachable from the others through retained shells alone. */
  private connected(
    neighbors: Set<number>,
    removed: ReadonlySet<number>,
  ): boolean {
    if (neighbors.size < 2) return true;
    const groups: Set<number>[] = [];
    for (const start of neighbors) {
      const reached = new Set([start]);
      for (const id of reached) {
        neighbors.delete(id);
        if (!neighbors.size && !groups.length) return true;
        for (const other of this.neighbors(id))
          if (!this.gone.has(other) && !removed.has(other)) reached.add(other);
      }
      groups.push(reached);
    }
    // A buried collar can be the first shell in the file. Test the whole
    // connected housing, including neighbors that never touched the gun.
    const joined = new Set([groups[0]]);
    for (const group of joined) {
      for (const other of groups) {
        if (joined.has(other)) continue;
        if (this.overlap(group, other)) joined.add(other);
      }
    }
    return joined.size === groups.length;
  }

  private overlap(a: ReadonlySet<number>, b: ReadonlySet<number>): boolean {
    for (const i of a)
      for (const j of b)
        if (this.embedded(i, j) || this.embedded(j, i)) return true;
    return false;
  }

  accept(triangles: readonly number[]): boolean {
    const faces = new Set(triangles);
    const removed = new Set(triangles.map((t) => this.mesh.shellByTriangle[t]));
    for (const id of removed)
      if (!this.mesh.shells[id].triangles.every((t) => faces.has(t)))
        removed.delete(id);
    if (!removed.size) return true;

    const visited = new Set<number>();
    for (const first of removed) {
      if (visited.has(first)) continue;
      const group = new Set([first]);
      const retained = new Set<number>();
      for (const id of group) {
        visited.add(id);
        for (const other of this.neighbors(id))
          if (removed.has(other)) group.add(other);
          else if (!this.gone.has(other)) retained.add(other);
      }
      if (!this.connected(retained, removed)) return false;
    }
    for (const id of removed) this.gone.add(id);
    return true;
  }
}
