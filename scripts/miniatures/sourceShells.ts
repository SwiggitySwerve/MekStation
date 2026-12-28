/**
 * Enumerate shells without loading gallery recipes. Procedural builders
 * measure their own meshes before those recipes can be evaluated.
 * @spec docs/miniature-weapon-mounts.md
 */
import type { V3 } from '@/components/gameplay/tabletop/mechMeshGround';

import { connectedVertices } from './articulation';

export interface ISourceShell {
  readonly id: number;
  /** Triangle ordinals in the decoded print, ascending. */
  readonly triangles: readonly number[];
  readonly lo: V3;
  readonly hi: V3;
}

/** Group triangles into vertex-connected shells. */
export function enumerateShells(
  positions: Float32Array,
  indices: Uint32Array,
): ISourceShell[] {
  const min = Math.min,
    max = Math.max;
  const count = positions.length / 3;
  const root = connectedVertices(count, indices);
  // Shell ordinals follow each shell's first triangle, whatever its root is.
  const ordinal = new Int32Array(count);
  const triangles: number[][] = [];
  const bounds: number[][] = [];
  for (let j = 0; j < indices.length; j += 3) {
    const key = root(indices[j]);
    let id = ordinal[key] - 1;
    if (id < 0) {
      id = triangles.length;
      ordinal[key] = id + 1;
      triangles.push([]);
      bounds.push([
        Infinity,
        Infinity,
        Infinity,
        -Infinity,
        -Infinity,
        -Infinity,
      ]);
    }
    triangles[id].push(j / 3);
    const box = bounds[id];
    for (let k = 0; k < 3; k++) {
      const at = 3 * indices[j + k];
      const x = positions[at],
        y = positions[at + 1],
        z = positions[at + 2];
      box[0] = min(box[0], x);
      box[1] = min(box[1], y);
      box[2] = min(box[2], z);
      box[3] = max(box[3], x);
      box[4] = max(box[4], y);
      box[5] = max(box[5], z);
    }
  }
  return triangles.map((list, id) => {
    const box = bounds[id];
    return {
      id,
      triangles: list,
      lo: [box[0], box[1], box[2]],
      hi: [box[3], box[4], box[5]],
    };
  });
}
