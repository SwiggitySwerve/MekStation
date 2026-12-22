/**
 * Observe the small upper row of a stepped arm battery without changing
 * either of its existing cuts.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import type { ICandidate } from './stripCandidates';
import type { IStripMesh } from './stripMesh';

import {
  barrelAxis,
  barrelFaces,
  roundRing,
  seatedBarrel,
  type IBarrelAxis,
} from './barrelAxis';
import { profile } from './stripArmBore';

/** A long sleeve can bias the near-root cross sections. Measure the
 * exposed shaft at the first clean split, retaining the true collar and
 * verifying that this exact firing line meets it on the source mesh. */
export function upperBore(
  mesh: IStripMesh,
  collar: ICandidate,
  sleeve: ICandidate,
): IBarrelAxis | undefined {
  const axis = barrelAxis(mesh, sleeve, 1);
  if (!axis) return;
  const { frame, width, height } = axis;
  const tip = new Vector3(...frame.origin);
  const forward = new Vector3(...frame.forward);
  const up = new Vector3(...frame.up);
  const right = forward.clone().cross(up);
  return seatedBarrel(
    mesh,
    collar,
    barrelFaces(mesh, collar, 1),
    { middle: tip, forward, up, right, width, height },
    tip,
  );
}

function ringCenter(row: Vector3[]) {
  if (row.length < 4) return;
  const ring = roundRing(row, Math.PI * 0.85);
  if (!ring) return;
  const y = row.reduce((sum, p) => sum + p.y, 0) / row.length;
  return { center: new Vector3(ring.x, y, ring.z), radius: ring.radius };
}

/** Reduction leaves only two vertices on the projecting lip. Fit the
 * outside of the sleeve at both ends, then require a third, concentric
 * inner ring behind the lip. This evidence can corroborate a studio bore
 * but cannot identify a weapon by itself. */
export function steppedSupport(
  mesh: IStripMesh,
  c: ICandidate,
): IBarrelAxis | undefined {
  const faces = barrelFaces(mesh, c, 1);
  const points = [...new Set(faces.flat())].filter((p) => p.y > c.center[1]);
  const size = Math.max(c.width, c.height);
  const start = points.reduce((y, p) => Math.min(y, p.y), Infinity);
  const base = points.filter((p) => p.y - start < size * 0.075);
  const nose = points.filter((p) => c.hi[1] - p.y < size * 0.15);
  if (base.length < 5 || nose.length < 10) return;
  const center = new Box3().setFromPoints(nose).getCenter(new Vector3());
  const distance = (p: Vector3) => Math.hypot(p.x - center.x, p.z - center.z);
  const outer = nose.reduce((r, p) => Math.max(r, distance(p)), 0);
  const bevel = nose.filter((p) => distance(p) >= outer * 0.96);
  const rear = ringCenter(base);
  const front = ringCenter(bevel);
  if (
    !rear ||
    !front ||
    Math.abs(rear.radius - front.radius) > front.radius * 0.01
  )
    return;
  const { radius, center: middle } = front;
  const forward = middle.clone().sub(rear.center);
  if (forward.length() < 2 * radius || forward.normalize().y < 0.999) return;
  const depth = (p: Vector3) => p.dot(forward);
  const end = nose.reduce((d, p) => Math.max(d, depth(p)), -Infinity);
  const tip = middle.clone().addScaledVector(forward, end - depth(middle));
  const inner = nose.filter((p) => depth(p) < depth(middle) - radius * 0.005);
  const lip = nose.filter((p) => end - depth(p) < radius * 0.01);
  const core = ringCenter(inner);
  if (
    !core ||
    lip.length < 2 ||
    new Set([...inner, ...lip, ...bevel]).size !== nose.length ||
    inner.some((p) => bevel.includes(p)) ||
    Math.abs(core.radius / radius - 0.5) > 0.02 ||
    core.center.clone().sub(middle).cross(forward).length() > radius * 0.01 ||
    tip.distanceTo(middle) < radius * 0.06 ||
    tip.distanceTo(middle) > radius * 0.2 ||
    [base, bevel, inner].some((row) =>
      row.some((p) => Math.abs(depth(p) - depth(row[0])) > radius * 0.01),
    ) ||
    points.some(
      (p) => p.clone().sub(middle).cross(forward).length() > radius * 1.01,
    )
  )
    return;
  const up = new Vector3(0, 0, 1).projectOnPlane(forward).normalize();
  const right = forward.clone().cross(up);
  const width = radius * 2;
  const axis = seatedBarrel(
    mesh,
    c,
    faces,
    { middle, forward, up, right, width, height: width },
    tip,
  );
  if (!axis) return;
  const bore = profile(mesh, c, axis);
  if (
    bore.center > 0.05 &&
    bore.center < 0.15 &&
    bore.rim.every((d) => d < bore.center)
  )
    return axis;
}
