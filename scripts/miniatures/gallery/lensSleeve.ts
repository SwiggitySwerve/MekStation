/**
 * A worn sleeve can confirm the axis of a separately measured studio lens.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { ICandidate } from './stripCandidates';
import type { IStripMesh } from './stripMesh';

import {
  barrelFaces,
  seatedBarrel,
  section,
  type IBarrelAxis,
} from './barrelAxis';
import { visibleLens } from './stripChin';
import { matchesLensShaft } from './stripPairedLenses';

export function visibleInsert(mesh: IStripMesh, lens: ICandidate): boolean {
  if (lens.insert === undefined) return false;
  const insert = mesh.shells[lens.insert];
  return (
    !insert.triangles.some((t) => mesh.protectedFaces.has(t)) &&
    insert.lo.every((v, i) => v > lens.lo[i] && insert.hi[i] < lens.hi[i]) &&
    visibleLens(
      mesh,
      { ...lens, shell: insert.id, hi: insert.hi },
      undefined,
      [0.1, 0.16],
    )
  );
}

/** Fit the simplified shaft through two independent sections. This can
 * only corroborate an actual studio bore via pairedBarrel. */
export function sleeveSupport(
  mesh: IStripMesh,
  lens: ICandidate,
): IBarrelAxis | undefined {
  const faces = barrelFaces(mesh, lens, 1);
  const x = new Vector3(1, 0, 0),
    y = new Vector3(0, 1, 0),
    z = new Vector3(0, 0, 1);
  const at = (t: number) => {
    const d = lens.lo[1] + t * (lens.hi[1] - lens.lo[1]);
    const cut = section(faces, y, d, x, z);
    if (cut) return new Vector3(cut.x, d, cut.z);
  };
  const back = at(0.2),
    front = at(0.8);
  if (!front || !back) return;
  const forward = front.clone().sub(back).normalize();
  if (forward.y < 0.997) return;
  const mid = section(faces, y, (lens.lo[1] + lens.hi[1]) / 2, x, z);
  if (!mid) return;
  const up = z.projectOnPlane(forward).normalize(),
    right = forward.clone().cross(up);
  const tip = front.addScaledVector(
    forward,
    (lens.hi[1] - front.y) / forward.y,
  );
  const axis = seatedBarrel(
    mesh,
    lens,
    faces,
    { middle: tip, forward, up, right, width: mid.width, height: mid.height },
    tip,
  );
  if (axis && matchesLensShaft(mesh, lens, axis)) return axis;
}
