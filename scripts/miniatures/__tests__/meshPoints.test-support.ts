/** Corner points of indexed meshes, named so that two meshes can be compared. */
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';

/** The keys of the indexed corners in `meshes` that `include` accepts. */
export function pointsIn(
  meshes: readonly {
    readonly positions: ArrayLike<number>;
    readonly indices: Iterable<number>;
  }[],
  include: (x: number, y: number, z: number) => boolean,
): Set<string> {
  const keys = new Set<string>();
  for (const { positions: p, indices } of meshes)
    for (const i of indices) {
      const x = p[3 * i],
        y = p[3 * i + 1],
        z = p[3 * i + 2];
      if (include(x, y, z)) keys.add(pointKey(x, y, z));
    }
  return keys;
}
