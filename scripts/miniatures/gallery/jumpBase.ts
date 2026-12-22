/**
 * Close one strictly planar open underside for a proposed rigid jump pose.
 * All original faces, paint and normals remain in their original surfaces.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  capLoops2D,
  liveEdges,
  loopArea,
  traceLoops,
  type Uv2,
} from '@/components/gameplay/miniatureHierarchy/planarClip';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import type { IStripMesh } from './stripMesh';

export function jumpBase(mesh: IStripMesh): IMiniatureSurface | undefined {
  if (
    mesh.group !== G.Lower ||
    mesh.shells.length !== 1 ||
    mesh.shells[0].lo[2] !== 0
  )
    return;
  const { indices, positions: p } = mesh;
  const rim: [number, number][] = [];
  for (let i = 0; i < indices.length; i++) {
    const a = indices[i],
      b = indices[i % 3 === 2 ? i - 2 : i + 1];
    if (p[3 * a + 2] !== 0 || p[3 * b + 2] !== 0) continue;
    if (mesh.materialByTriangle[Math.floor(i / 3)] !== M.Frame) return;
    // Reverse each artist edge to get the outward winding of its mate.
    rim.push([b, a]);
  }
  const options = { preserveMultiplicity: true };
  const { edges } = liveEdges(rim, options);
  if (edges.length < 3 || new Set(edges.map(([a]) => a)).size !== edges.length)
    return;
  const uv = (i: number): Uv2 => [p[3 * i], -p[3 * i + 1]];
  const loops = traceLoops(edges, uv);
  if (loops.length !== 1 || loops[0].length !== edges.length) return;
  const faces = capLoops2D(loops, uv);
  if (
    faces.length !== edges.length - 2 ||
    faces.some((t) => loopArea(t, uv) <= 0)
  )
    return;
  // The patch must cancel the entire contour and every internal edge.
  const boundary: [number, number][] = edges.map(([a, b]) => [b, a]);
  for (const [a, b, c] of faces) boundary.push([a, b], [b, c], [c, a]);
  if (liveEdges(boundary, options).edges.length) return;
  const [vertices] = loops;
  const remap = new Map(vertices.map((v, i) => [v, i]));
  return {
    group: G.Lower,
    material: M.Frame,
    positions: Float32Array.from(
      vertices.flatMap((v) => [p[3 * v], p[3 * v + 1], 0]),
    ),
    normals: Float32Array.from(vertices.flatMap(() => [0, 0, -1])),
    indices: Uint32Array.from(
      faces.flatMap((t) => t.map((v) => remap.get(v)!)),
    ),
  };
}
