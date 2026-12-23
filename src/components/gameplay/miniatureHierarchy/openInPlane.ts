/**
 * How much of a finished cut is open, read from the mesh itself.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '../miniatureAssets/format';
import type { ISectionCut } from './hardpoints';
import type { Uv2 } from './planarClip';

import { planeTolerance, signedDist } from './bodySegmentationClip';
import { uncappedLength } from './capCoverage';
import { pointKey } from './clipEdgeSplits';
import { planeFrame, planeUv } from './planarClip';

/** Length of the edges in the plane of the cut that no other face closes, and
 * that were not open `before` it. */
export function openInPlane(
  before: readonly IMiniatureSurface[],
  after: readonly IMiniatureSurface[],
  cut: ISectionCut,
): number {
  const frame = planeFrame(cut.plane.point, cut.plane.normal);
  const tolerance = planeTolerance(before.filter((s) => s.group === cut.group));
  const nodes = new Map<string, number>();
  const uvs: Uv2[] = [];
  const edgesOf = (mesh: readonly IMiniatureSurface[]) => {
    const edges: (readonly [number, number])[] = [];
    for (const { group, positions: p, indices } of mesh) {
      if (group !== cut.group) continue;
      const node = (v: number) => {
        const [x, y, z] = [p[3 * v], p[3 * v + 1], p[3 * v + 2]];
        if (Math.abs(signedDist(x, y, z, frame)) > tolerance) return;
        const key = pointKey(x, y, z);
        let id = nodes.get(key);
        if (id === undefined) {
          id = uvs.length;
          nodes.set(key, id);
          uvs.push(planeUv(frame, [x, y, z]));
        }
        return id;
      };
      for (let i = 0; i < indices.length; i += 3) {
        const corners = [0, 1, 2].map((k) => node(indices[i + k]));
        corners.forEach((a, k) => {
          const b = corners[(k + 1) % 3];
          if (a !== undefined && b !== undefined) edges.push([a, b]);
        });
      }
    }
    return edges;
  };
  const [had, has] = [before, after].map(edgesOf);
  return uncappedLength(has, [], (id) => uvs[id], had);
}
