/**
 * Measure the direction and exposed backing of a printed arm weapon.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { transformByFrame } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { invertFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { Face, IBarrelAxis } from './barrelAxis';
import type { IStripResult } from './types';

import { frontFace } from './stripCandidates';
import { stripMesh } from './stripMesh';

/** Rank parallel wall edges by total length, so a highly tessellated lip
 * cannot overwhelm the long walls. Use the original vectors for the axis. */
export function armWall(
  faces: readonly Face[],
  accept: (v: Vector3, length: number) => boolean,
): Vector3 | undefined {
  const bins = new Map<string, Vector3>();
  for (const face of faces)
    for (let i = 0; i < 3; i++) {
      const v = face[i].clone().sub(face[(i + 1) % 3]);
      if (v.y < 0) v.negate();
      const length = v.length();
      if (!accept(v, length)) continue;
      const key = v
        .toArray()
        .map((n) => Math.round((1000 * n) / length))
        .join(',');
      const bin = bins.get(key) ?? new Vector3();
      bins.set(key, bin.add(v));
    }
  const [best, other] = [...bins.values()].sort(
    (a, b) => b.lengthSq() - a.lengthSq(),
  );
  if (best && (!other || best.length() > other.length() * 1.5))
    return best.normalize();
}

export function armBacking(
  surfaces: IStripResult['surfaces'],
  axis: Pick<IBarrelAxis, 'frame' | 'width' | 'height'>,
): number | undefined {
  const mesh = stripMesh(
    transformByFrame(surfaces, invertFrame(axis.frame)),
    G.Upper,
  );
  const hit = frontFace(mesh, undefined, 0, 0, 1);
  if (hit.triangle === undefined || mesh.protectedFaces.has(hit.triangle))
    return;
  for (const d of [-0.25, 0.25]) {
    for (const [x, z] of [
      [d * axis.width, 0],
      [0, d * axis.height],
    ]) {
      const rim = frontFace(mesh, undefined, x, z, 1);
      if (
        rim.shell !== hit.shell ||
        Math.abs(rim.depth - hit.depth) > axis.width * 0.1
      )
        return;
    }
  }
  return -hit.depth;
}
