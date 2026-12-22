/**
 * A small launcher can have two raised sleeves inside one torso opening.
 * Keep the housing and cut only the sleeves just behind their blind bores.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import type { IProtrusion } from './stripCandidates';
import type { IStripMesh } from './stripMesh';
import type { IWell, IWellPatch } from './stripWellsPatch';

import { trimProtrusion } from '../mounts/trim';
import { isTrimError } from '../mounts/trimTypes';
import { sleeveBay } from './launcherOutline';
import { frontFace, sliceHardware } from './stripCandidates';
import { launcherPositions } from './stripLaunchers';
import { plates, wellGraph, wellsOnPlane } from './stripWells';

type Accepts = (bounds: Pick<IProtrusion, 'lo' | 'hi'>) => boolean;

/** The coarse plane bins can combine a flat detail across the torso with
 * one tube lip. Compare only genuinely coplanar, front-facing triangles. */
function pair(mesh: IStripMesh, height: number, accepts: Accepts) {
  const graph = wellGraph(mesh);
  const { points } = graph;
  let match: { shell: number; wells: IWell[] } | undefined;
  for (const plane of plates(graph, 1, height)) {
    if (plane.normal.x || plane.normal.z) continue;
    const levels = new Map<number, number[]>();
    for (const f of plane.faces) {
      const y = points[mesh.indices[3 * f]].y;
      if (
        points[mesh.indices[3 * f + 1]].y !== y ||
        points[mesh.indices[3 * f + 2]].y !== y
      )
        continue;
      const group = levels.get(y) ?? [];
      group.push(f);
      levels.set(y, group);
    }
    for (const [d, faces] of levels) {
      if (faces.length < 4) continue;
      const wells = wellsOnPlane(graph, { ...plane, d, faces }, height, 2);
      if (!wells) continue;
      const bounds = new Box3().setFromPoints(
        wells.flatMap((w) => w.rim.map((i) => points[i])),
      );
      if (!accepts({ lo: bounds.min.toArray(), hi: bounds.max.toArray() }))
        continue;
      if (match) return;
      match = { shell: plane.shell, wells };
    }
  }
  return match;
}

type TwinSleeves = Required<
  Pick<IWellPatch, 'trim' | 'face' | 'reach' | 'center'>
>;

export function twinSleeves(
  mesh: IStripMesh,
  height: number,
  accepts: Accepts,
): TwinSleeves | undefined {
  const found = pair(mesh, height, accepts);
  if (!found) return;
  const { shell, wells } = found;
  const [a, b] = wells.map((w) => w.mouth);
  const depth = Math.max(...wells.map((w) => w.depth));
  const gap = Math.abs(a.x - b.x);
  if (Math.abs(a.z - b.z) > depth / 4 || gap < 2 * depth || gap > 6 * depth)
    return;
  for (const well of wells) {
    const { x, y, z } = well.mouth;
    const hit = frontFace(mesh, undefined, x, z, 1);
    if (
      hit.shell !== shell ||
      hit.triangle === undefined ||
      !well.faces.has(hit.triangle) ||
      Math.abs(y - hit.depth - well.depth) > depth * 0.01
    )
      return;
  }
  const middle = a.clone().lerp(b, 0.5);
  const base = frontFace(mesh, undefined, middle.x, middle.z, 1);
  const reach = middle.y - base.depth;
  if (
    base.shell !== shell ||
    base.triangle === undefined ||
    mesh.protectedFaces.has(base.triangle) ||
    reach <= depth ||
    reach > 3 * depth
  )
    return;
  const face = sleeveBay(launcherPositions(mesh, shell), a, b, depth);
  if (
    !face?.wells ||
    face.width > 3 * gap ||
    face.height > gap ||
    face.height < 2 * depth
  )
    return;
  const tolerance = depth * 0.001;
  const cut = middle.y - depth - 2 * tolerance;
  const eligible = new Uint8Array(mesh.shells.length);
  eligible[shell] = 1;
  const tubes = sliceHardware(mesh, cut, 1, eligible).filter(
    (p) =>
      Math.abs(p.hi[1] - middle.y) <= tolerance &&
      wells.some(
        ({ mouth }) =>
          p.lo[0] < mouth.x &&
          p.hi[0] > mouth.x &&
          p.lo[2] < mouth.z &&
          p.hi[2] > mouth.z,
      ),
  );
  if (
    tubes.length !== 2 ||
    tubes.some(
      (p) =>
        p.protected ||
        p.crossings < 3 ||
        p.hi[0] - p.lo[0] >= gap ||
        p.hi[2] - p.lo[2] >= face.height,
    )
  )
    return;
  const bounds = new Box3()
    .setFromPoints(
      tubes.flatMap((p) => [new Vector3(...p.lo), new Vector3(...p.hi)]),
    )
    .expandByScalar(4 * tolerance);
  const box = { lo: bounds.min.toArray(), hi: bounds.max.toArray() };
  if (!accepts(box)) return;
  try {
    const trim = trimProtrusion(mesh, {
      shell,
      plane: { point: [middle.x, cut, middle.z], normal: [0, 1, 0] },
      box,
      tolerance,
    });
    if (
      trim.caps.length !== 2 ||
      trim.caps.some((c) => c.loops !== 1) ||
      trim.pieces.filter((p) => p.removed).length !== 2 ||
      wells.some((w) => [...w.faces].some((f) => !trim.removed.includes(f)))
    )
      return;
    return { trim, face, reach, center: middle.setY(base.depth).toArray() };
  } catch (error) {
    if (!isTrimError(error)) throw error;
  }
}
