/**
 * A stepped arm shroud can be much taller at its heel than at its muzzle.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Vector3 } from 'three';

import type { ITrimResult } from '../mounts/trimTypes';
import type { ICandidate } from './stripCandidates';
import type { IStripMesh } from './stripMesh';
import type { IRemoval } from './types';

import {
  boreProbe,
  exposedPlanes,
  roundRing,
  type IShroudSections,
  seatedBarrel,
} from './barrelAxis';

/** The shaft can be offset inside the outer heel. Check that its line
 * actually hits one of the new triangles closing that heel. */
function hitsCap(trim: ITrimResult, tip: Vector3, forward: Vector3) {
  const ray = new Ray(tip, forward.clone().negate());
  const vertex = (i: number) =>
    new Vector3().fromArray(trim.positions, trim.indices[i] * 3);
  const hit = new Vector3();
  for (let i = 0; i < trim.origin.length; i++) {
    if (trim.origin[i] !== -1) continue;
    const t = i * 3;
    if (
      ray.intersectTriangle(vertex(t), vertex(t + 1), vertex(t + 2), false, hit)
    )
      return true;
  }
  return false;
}

/** Check the same three exterior slices used for containment. They must
 * agree on the barrel dimensions and direction. The separate inner rim
 * locates the firing line, which must also reach the core at the cut. */
export function shroudedAxis(
  mesh: IStripMesh,
  shroud: ICandidate,
  trim: ITrimResult,
  { sleeve, inside, sign, reach }: IShroudSections,
): Pick<IRemoval, 'axis' | 'supportAxis'> | undefined {
  const shaft = sleeve[1];
  const { width, height } = shaft;
  const size = Math.min(width, height);
  if (
    reach < 4 * Math.max(width, height) ||
    sleeve.some(
      (p) =>
        Math.abs(p.width - width) > size * 0.01 ||
        Math.abs(p.height - height) > size * 0.01 ||
        Math.hypot(p.x - shaft.x, p.z - shaft.z) > size * 0.01,
    )
  )
    return;
  const end = sign * shroud.center[1] + reach;
  const points = new Set(inside.flat());
  const planes = exposedPlanes(points, shroud, sign);
  const rims = Array.from(planes).flatMap(([d, row]) => {
    if (row.length < 4 || end - d < size * 0.05 || end - d > size * 0.12)
      return [];
    const ring = roundRing(row, Math.PI * 0.85);
    return ring && ring.radius > size * 0.15 && ring.radius < size * 0.25
      ? [ring]
      : [];
  });
  if (rims.length !== 1) return;
  const [{ x, z, radius, distance }] = rims;
  if (Math.hypot(x - shaft.x, z - shaft.z) > size * 0.1) return;
  const forward = new Vector3(0, sign, 0);
  const up = new Vector3(0, 0, 1);
  const right = forward.clone().cross(up);
  const tip = new Vector3(x, sign * end, z);
  if (!hitsCap(trim, tip, forward)) return;
  const axis = seatedBarrel(
    mesh,
    { ...shroud, center: [x, shroud.center[1], z] },
    inside,
    { width, height, middle: tip, forward, right, up },
    tip,
  );
  if (!axis) return;
  const probe = boreProbe(
    inside,
    { forward, right, up, width: radius, height: radius },
    tip,
  );
  const depth = probe(0, 0);
  if (!(depth > radius * 0.45 && depth < radius * 0.9)) return;
  const nose = [...points].filter((p) => end - sign * p.y < radius * 0.001);
  // The reduced mesh can retain two outer lip vertices and a shallow
  // chord across the opening. Only a real bore on the other mesh can
  // turn this observation into an axis.
  if (
    nose.length === 2 &&
    nose.every((p) => Math.abs(distance(p) - radius) < radius * 0.01) &&
    nose[0].distanceTo(nose[1]) > radius * 0.8
  )
    return { supportAxis: axis };
  if (nose.length < 8) return;
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4;
    const at = (r: number) => probe(r * Math.cos(angle), r * Math.sin(angle));
    const bevel = at(1.1);
    if (
      Math.abs(at(0.5) - depth) > radius * 0.005 ||
      Math.abs(at(0.9)) > radius * 0.005 ||
      !(bevel > radius * 0.1 && bevel < depth)
    )
      return;
  }
  return { axis };
}
