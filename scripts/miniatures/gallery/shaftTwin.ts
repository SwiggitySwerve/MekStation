/**
 * Verify that a painted shaft repeats an independent unpainted insert.
 * This only checks shape. The caller must still prove the weapon, contacts,
 * section and exact faces that may be edited on both meshes.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { IStripMesh } from './stripMesh';

import { shellSkin } from './shellSkin';
import { winding } from './shellWinding';
import { span } from './stripShellGeometry';

type Shell = IStripMesh['shells'][number];

/** A paint boundary can subdivide the triangles. Sample the interior
 * and all edge midpoints too, so matching vertices cannot hide a bridge. */
function follows(
  mesh: IStripMesh,
  from: Shell,
  to: Shell,
  shift: Vector3,
  limit: number,
  paintLimit: number,
) {
  const touches = shellSkin(mesh, to);
  const point = new Vector3();
  const corners = [new Vector3(), new Vector3(), new Vector3()];
  for (const t of from.triangles) {
    const tolerance = mesh.protectedFaces.has(t) ? paintLimit : limit;
    for (let j = 0; j < 3; j++) {
      const p = corners[j]
        .fromArray(mesh.positions, 3 * mesh.indices[t * 3 + j])
        .add(shift);
      if (!touches(p, tolerance)) return false;
    }
    for (let j = 0; j < 3; j++)
      if (
        !touches(
          point.lerpVectors(corners[j], corners[(j + 1) % 3], 0.5),
          tolerance,
        )
      )
        return false;
    point
      .addVectors(corners[0], corners[1])
      .add(corners[2])
      .multiplyScalar(1 / 3);
    if (!touches(point, tolerance)) return false;
  }
  return true;
}

export function matchesShaftTwin(
  mesh: IStripMesh,
  shaft: Shell,
  unpainted: Shell,
  studio: boolean,
): boolean {
  if (
    shaft === unpainted ||
    mesh.shells[shaft.id] !== shaft ||
    mesh.shells[unpainted.id] !== unpainted ||
    unpainted.triangles.some((t) => mesh.protectedFaces.has(t))
  )
    return false;
  const width = Math.min(span(unpainted, 0), span(unpainted, 2));
  if (
    !(width > 0) ||
    [0, 1, 2].some(
      (i) =>
        Math.abs(span(unpainted, i) - span(shaft, i)) >
        width * (studio ? 0.01 : 0.05),
    )
  )
    return false;
  const ref = winding(mesh, unpainted);
  const part = winding(mesh, shaft);
  if (
    !ref.closed ||
    !(ref.volume > 0 && part.volume > 0) ||
    Math.abs(part.volume - ref.volume) > ref.volume * (studio ? 0.005 : 0.02)
  )
    return false;
  // No rotation, stretching or per-face alignment. The board mesh can
  // lose a bevel but cannot serve as an independent studio witness.
  const center = (s: Shell) =>
    new Vector3(...s.lo).lerp(new Vector3(...s.hi), 0.5);
  const shift = center(unpainted).sub(center(shaft));
  const limit = width * (studio ? 0.02 : 0.09);
  const paintLimit = width * (studio ? 0.01 : 0.075);
  return (
    follows(mesh, shaft, unpainted, shift, limit, paintLimit) &&
    follows(mesh, unpainted, shaft, shift.negate(), limit, paintLimit)
  );
}
