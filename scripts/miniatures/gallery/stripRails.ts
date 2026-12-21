/**
 * Removable longitudinal splines around a measured gun barrel.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';

import type { IBarrelAxis } from './barrelAxis';
import type { ICandidate } from './stripCandidates';
import type { IStripMesh } from './stripMesh';

import { crosses } from '../mounts/checks';
import { attachedOnlyTo, shellTree } from './stripShellGeometry';

/** Ordinary nested fittings are entirely forward of the mount. These
 * four splines start inside a shared collar behind the arm face. Require
 * a complete quarter-turn pattern and check each physical connection.
 * Never select the arm or the recessed collar itself. */
export function barrelRails(
  mesh: IStripMesh,
  gun: ICandidate,
  axis: IBarrelAxis,
): number[] {
  const { support, shell } = gun;
  const { width, height, reach, frame } = axis;
  const size = Math.min(width, height);
  if (
    gun.kind !== 'shell' ||
    support === undefined ||
    gun.insert !== undefined ||
    gun.fittings ||
    reach < 2 * size ||
    Math.max(width, height) > 1.1 * size
  )
    return [];
  const parts = mesh.shells.filter(
    (p) =>
      p.id !== shell &&
      p.id !== support &&
      p.lo.every((v, i) => v <= gun.hi[i] && p.hi[i] >= gun.lo[i]),
  );
  if (parts.length !== 5) return [];
  const inverse = invertFrame(frame);
  const point = new Vector3();
  const shape = (part: IStripMesh['shells'][number]) => {
    const bounds = new Box3();
    for (const t of part.triangles)
      for (let j = 0; j < 3; j++) {
        const i = mesh.indices[3 * t + j] * 3;
        const p = mesh.positions;
        const local = applyFrame(inverse, [p[i], p[i + 1], p[i + 2]]);
        bounds.expandByPoint(point.fromArray(local));
      }
    const { x, z } = bounds.getCenter(new Vector3());
    const span = bounds.getSize(new Vector3());
    return {
      part,
      x,
      z,
      span,
      base: bounds.min.y,
      end: bounds.max.y,
      angle: Math.atan2(z, x),
    };
  };
  const [collar, ...rails] = parts.map(shape).sort((a, b) => a.end - b.end);
  if (
    collar.end >= -reach ||
    Math.hypot(collar.x, collar.z) > size / 4 ||
    Math.min(collar.span.x, collar.span.z) <= size ||
    Math.max(collar.span.x, collar.span.z) > size * 2.5
  )
    return [];
  const eps = size * 0.02;
  const heel = shape(mesh.shells[shell]).base;
  rails.sort((a, b) => a.angle - b.angle);
  for (const [i, a] of rails.entries()) {
    const b = rails[(i + 1) % rails.length];
    const radius = Math.hypot(a.x, a.z);
    if (
      a.base <= heel ||
      a.base >= collar.end ||
      a.end < -reach / 2 ||
      a.end > -reach * 0.1 ||
      radius < size * 0.35 ||
      radius > size * 0.55 ||
      Math.max(a.span.x, a.span.z) > size * 0.4 ||
      Math.hypot(a.x - b.z, a.z + b.x) > eps ||
      Math.abs(a.base - b.base) > eps ||
      Math.abs(a.end - b.end) > eps ||
      Math.abs(a.span.x - b.span.z) > eps ||
      Math.abs(a.span.z - b.span.x) > eps ||
      a.part.triangles.some((t) => mesh.protectedFaces.has(t))
    )
      return [];
  }
  // The retained collar must stay attached without the barrel or splines.
  if (!crosses(shellTree(mesh, collar.part.id), shellTree(mesh, support)))
    return [];
  const owners = [shell, support, collar.part.id];
  if (!rails.every(({ part }) => attachedOnlyTo(mesh, part, owners))) return [];
  return rails.flatMap(({ part }) => part.triangles);
}
