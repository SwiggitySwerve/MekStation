/**
 * Fit a circular lip in its own plane, including an unevenly reduced ring.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import {
  boreProbe,
  roundRing,
  section,
  type Face,
  type IBarrelShaft as Shaft,
} from './barrelSections';

interface ITiltedRing {
  readonly normal: Vector3;
  readonly center: Vector3;
  readonly radius: number;
  readonly up: Vector3;
  readonly right: Vector3;
}

/** Recover a circle in its own plane. A simplified chord changes the box
 * center, but five surviving vertices still constrain the plane and radius. */
export function tiltedRing(
  points: readonly Vector3[],
  s: Shaft,
): ITiltedRing | undefined {
  if (points.length < 5) return;
  const mid = points
    .reduce((v, p) => v.add(p), new Vector3())
    .divideScalar(points.length);
  const relative = points.map((v) => v.clone().sub(mid));
  const angle = (v: Vector3) => Math.atan2(v.dot(s.up), v.dot(s.right));
  relative.sort((a, b) => angle(a) - angle(b));
  const normal = new Vector3();
  for (const [i, v] of relative.entries())
    normal.add(relative[(i + 1) % relative.length].clone().cross(v));
  normal.normalize();
  if (normal.distanceTo(s.forward) > 0.04) return;
  const up = new Vector3(0, 0, 1).projectOnPlane(normal).normalize();
  const right = normal.clone().cross(up);
  const ring = roundRing(
    relative.map((v) => new Vector3(v.dot(right), 0, v.dot(up))),
    Math.PI * 0.85,
  );
  if (
    !ring ||
    relative.some((v) => Math.abs(v.dot(normal)) > ring.radius * 0.001)
  )
    return;
  const center = mid.addScaledVector(right, ring.x).addScaledVector(up, ring.z);
  return { normal, center, radius: ring.radius, up, right };
}

/** A raised collar can tilt the line through the sleeve's section centers.
 * Require a complete inclined lip that agrees with the straight forward
 * shaft and surrounds a recess, even where the board lost the inner ring. */
export function raisedCollarLip(
  faces: readonly Face[],
  s: Shaft,
): { shaft: Shaft; tip: Vector3 } | undefined {
  const { forward, right, up, width, height } = s;
  const size = Math.min(width, height);
  const points = [...new Set(faces.flat())];
  const end = points.reduce((d, p) => Math.max(d, p.dot(forward)), -Infinity);
  const plane = end - size * 0.035;
  const rim = section(faces, forward, plane, right, up);
  if (!rim) return;
  const near = points.filter((p) => p.dot(forward) > plane);
  const radial = (p: Vector3) =>
    Math.hypot(p.dot(right) - rim.x, p.dot(up) - rim.z);
  const outer = near.reduce((r, p) => Math.max(r, radial(p)), 0);
  const ring = tiltedRing(
    near.filter((p) => radial(p) > outer * 0.9),
    s,
  );
  if (!ring || ring.radius < size * 0.3 || ring.radius > size * 0.45) return;

  const { center: tip, normal, radius } = ring;
  const shaft = { ...s, forward: normal, up: ring.up, right: ring.right };
  const probe = boreProbe(
    faces,
    { ...shaft, width: radius, height: radius },
    tip,
  );
  const depth = probe(0, 0);
  if (!(depth > size * 0.04 && depth < size * 0.2)) return;
  for (let i = 0; i < 12; i++) {
    const angle = (Math.PI * i) / 6;
    const lip = probe(0.9 * Math.cos(angle), 0.9 * Math.sin(angle));
    if (!(Math.abs(lip) < depth * 0.6)) return;
  }
  return { shaft, tip };
}
