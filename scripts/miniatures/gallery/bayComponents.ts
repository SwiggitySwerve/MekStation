/**
 * A deep launch cassette can share a corner with its carrier. Follow
 * ordinary two-face edges to find its walls. A four-face seam is a
 * boundary between castings, never permission to cut the carrier open.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3 } from 'three';

import type { IStripMesh } from './stripMesh';
import type { IWellGraph } from './stripWellsPatch';

import { wellGraph } from './stripWells';
import { along } from './stripWellsPatch';

interface IIsland {
  readonly box: Box3;
  readonly vertices: ReadonlySet<number>;
  readonly triangles: number[];
}

export function components(data: IWellGraph): IIsland[] {
  const { indices } = data.mesh;
  const seen = new Uint8Array(indices.length / 3);
  const parts: IIsland[] = [];
  for (let start = 0; start < seen.length; start++) {
    if (seen[start]) continue;
    const faces = new Set([start]);
    const box = new Box3(),
      vertices = new Set<number>();
    for (const t of faces) {
      seen[t] = 1;
      for (let j = 0; j < 3; j++) {
        const a = indices[3 * t + j],
          b = indices[3 * t + ((j + 1) % 3)];
        vertices.add(a);
        box.expandByPoint(data.points[a]);
        const list = along(data, a, b);
        if (list.length === 2) faces.add(list[0] === t ? list[1] : list[0]);
      }
    }
    parts.push({ vertices, box, triangles: [...faces] });
  }
  return parts;
}

/** Every edge of a retained wall formerly shared with hardware must
 * have exactly two retained faces, wound opposite to one another. */
export function intact(data: IWellGraph, removed: Set<number>): boolean {
  const { indices } = data.mesh;
  for (const t of removed)
    for (let j = 0; j < 3; j++) {
      const a = indices[3 * t + j],
        b = indices[3 * t + ((j + 1) % 3)];
      const kept = along(data, a, b).filter((f) => !removed.has(f));
      if (!kept.length) continue;
      if (kept.length !== 2) return false;
      const forward = kept.filter((f) =>
        [0, 1, 2].some(
          (k) =>
            indices[f * 3 + k] === a && indices[f * 3 + ((k + 1) % 3)] === b,
        ),
      );
      if (forward.length !== 1) return false;
    }
  return true;
}

interface IBays {
  readonly mesh: IStripMesh;
  readonly ids: readonly number[];
}

/** Four upright, deep inserts above the waist. Short accessories and
 * through-hull castings must not be mistaken for an extra cassette. */
export function bayComponents(
  source: IStripMesh,
  waist: number,
): IBays | undefined {
  const data = wellGraph(source);
  const parts = components(data);
  const bays = parts.filter(({ box: { min, max }, triangles }) => {
    const h = max.z - min.z;
    return (
      min.z > waist &&
      min.x * max.x > 0 &&
      min.y < 0 &&
      max.y > 0 &&
      max.y - min.y > 1.8 * h &&
      h > max.x - min.x &&
      triangles.length >= 24
    );
  });
  if (bays.length !== 4) return;
  // Simplified faces can double back on a non-manifold edge. Rejoin a
  // fragment only within a single bay, sharing at least two of its vertices.
  for (const part of parts) {
    if (bays.includes(part)) continue;
    const owners = bays.filter(
      (b) =>
        b.box.containsBox(part.box) &&
        [...part.vertices].filter((v) => b.vertices.has(v)).length >= 2,
    );
    if (!owners.length) continue;
    if (owners.length !== 1 || part.triangles.length > 8) return;
    owners[0].triangles.push(...part.triangles);
    part.triangles.length = 0;
  }
  const removed = new Set(bays.flatMap((b) => b.triangles));
  if (!intact(data, removed)) return;
  const shellByTriangle = new Uint32Array(source.shellByTriangle.length);
  const ids: number[] = [];
  const shells = parts
    .filter((p) => p.triangles.length)
    .map((part, id) => {
      if (bays.includes(part)) ids.push(id);
      const { box, triangles } = part;
      for (const t of triangles) shellByTriangle[t] = id;
      return {
        id,
        lo: box.min.toArray(),
        hi: box.max.toArray(),
        triangles: triangles.sort((a, b) => a - b),
      };
    });
  return { mesh: { ...source, shells, shellByTriangle }, ids };
}
