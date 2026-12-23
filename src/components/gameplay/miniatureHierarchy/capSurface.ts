/**
 * Add the triangles of a cap to the mesh.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '../miniatureAssets/format';
import type { FrameVec3 } from './frames';
import type { IPlaneFrame } from './planarClip';

import { MechPartGroup, MechPartMaterial } from '../tabletop/mechKitParts';

export function appendCapTriangles(
  out: IMiniatureSurface[],
  group: MechPartGroup,
  frame: IPlaneFrame,
  planePts: readonly FrameVec3[],
  tris: readonly (readonly [number, number, number])[],
  separate = false,
): void {
  const nodeMap = new Map<number, number>();
  const pos: number[] = [];
  const norm: number[] = [];
  const idx: number[] = [];
  const capVert = (n: number) => {
    let v = nodeMap.get(n);
    if (v === undefined) {
      v = pos.length / 3;
      nodeMap.set(n, v);
      pos.push(...planePts[n]);
      norm.push(...frame.normal);
    }
    return v;
  };
  for (const [a, b, c] of tris) idx.push(capVert(a), capVert(b), capVert(c));

  const existing = separate
    ? -1
    : out.findIndex(
        (s) => s.group === group && s.material === MechPartMaterial.Frame,
      );
  if (existing < 0) {
    out.push({
      group,
      material: MechPartMaterial.Frame,
      positions: new Float32Array(pos),
      normals: new Float32Array(norm),
      indices: new Uint32Array(idx),
    });
    return;
  }
  const prev = out[existing];
  const vOff = prev.positions.length / 3;
  const mergedPos = new Float32Array(prev.positions.length + pos.length);
  const mergedNorm = new Float32Array(prev.normals.length + norm.length);
  const mergedIdx = new Uint32Array(prev.indices.length + idx.length);
  mergedPos.set(prev.positions);
  mergedPos.set(pos, prev.positions.length);
  mergedNorm.set(prev.normals);
  mergedNorm.set(norm, prev.normals.length);
  mergedIdx.set(prev.indices);
  for (let k = 0; k < idx.length; k++) {
    mergedIdx[prev.indices.length + k] = idx[k] + vOff;
  }
  out[existing] = {
    group: prev.group,
    material: prev.material,
    positions: mergedPos,
    normals: mergedNorm,
    indices: mergedIdx,
  };
}
