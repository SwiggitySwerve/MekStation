/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';

import type { IStripMesh } from '../gallery/stripMesh';

/** A clip may subdivide a retained face while preserving every source vertex. */
export function vertices(
  mesh: IStripMesh,
  triangles?: readonly number[],
): Set<string> {
  const point = (i: number) =>
    pointKey(
      mesh.positions[3 * i],
      mesh.positions[3 * i + 1],
      mesh.positions[3 * i + 2],
    );
  return new Set(
    triangles
      ? triangles.flatMap((t) =>
          [0, 1, 2].map((i) => point(mesh.indices[3 * t + i])),
        )
      : Array.from(mesh.indices, point),
  );
}
