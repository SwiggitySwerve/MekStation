/**
 * Measure an outer stepped laser and a simplified closed PPC cap.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { ICandidate } from './stripCandidates';
import type { IStripMesh } from './stripMesh';

import {
  barrelFaces,
  boreProbe,
  roundRing,
  seatedBarrel,
  section,
  type IBarrelAxis,
} from './barrelAxis';

/** Sorted stock styles required for both the brace cut and LOD pairing. */
export const BRACED_PPC_PAIR = 'laser.er.s2/ppc.light.s1';

/** The barrel's waist is smaller than its muzzle. Independently fit the
 * cylindrical front, then require the narrow middle, flared base and
 * annular groove around a raised center lens, all on that same line. */
export function steppedLens(
  mesh: IStripMesh,
  c: ICandidate,
): IBarrelAxis | undefined {
  const faces = barrelFaces(mesh, c, 1);
  const x = new Vector3(1, 0, 0),
    y = new Vector3(0, 1, 0),
    z = new Vector3(0, 0, 1);
  const plane = (t: number) => {
    const d = c.hi[1] - t * c.reach;
    const s = section(faces, y, d, x, z);
    return s && new Vector3(s.x, d, s.z);
  };
  const a = plane(0.08),
    b = plane(0.34);
  if (!a || !b) return;
  const forward = a.clone().sub(b).normalize();
  if (forward.y < 0.95) return;
  const up = z.projectOnPlane(forward).normalize(),
    right = forward.clone().cross(up);
  const end = faces.reduce(
    (m, f) => Math.max(m, ...f.map((p) => p.dot(forward))),
    -Infinity,
  );
  const tip = a.clone().addScaledVector(forward, end - a.dot(forward));
  const slice = (t: number) =>
    section(faces, forward, end - t * c.reach, right, up);
  const front = slice(0.1);
  if (
    !front ||
    c.reach < 3 * front.width ||
    Math.abs(front.width - front.height) > 0.04 * front.width
  )
    return;
  const { width, height } = front;
  for (const [t, minimum, maximum] of [
    [0.14, 0.96, 1.04],
    [0.3, 0.96, 1.04],
    [0.58, 0.7, 0.85],
    [0.64, 0.7, 0.85],
    [0.85, 1.06, 1.2],
    [0.95, 1.06, 1.2],
  ]) {
    const s = slice(t);
    if (
      !s ||
      Math.hypot(s.x - tip.dot(right), s.z - tip.dot(up)) > 0.05 * width ||
      Math.min(s.width, s.height) < minimum * width ||
      Math.max(s.width, s.height) > maximum * width
    )
      return;
  }
  const shaft = { middle: a, forward, up, right, width, height };
  const sample = boreProbe(faces, shaft, tip);
  if (Math.abs(sample(0, 0)) > 0.01 * width) return;
  for (const [u, v] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const lip = sample(0.4 * u, 0.4 * v),
      groove = sample(0.27 * u, 0.27 * v);
    if (
      !(
        lip > 0.02 * width &&
        lip < 0.08 * width &&
        groove > lip + 0.07 * width &&
        groove < 0.35 * width
      )
    )
      return;
  }
  return seatedBarrel(mesh, c, faces, shaft, tip);
}

/** Low detail retains the plane and radius of the end disk, with no
 * aperture. Use this as support evidence only, never as a firing axis. */
export function closedPpcCap(
  mesh: IStripMesh,
  c: ICandidate,
): IBarrelAxis | undefined {
  const faces = barrelFaces(mesh, c, 1);
  const points = [...new Set(faces.flat())].filter((p) => p.y === c.hi[1]);
  if (points.length < 5) return;
  const ring = roundRing(points, Math.PI * 0.6);
  if (!ring) return;
  const { x, z, radius } = ring;
  const tip = new Vector3(x, c.hi[1], z);
  const forward = new Vector3(0, 1, 0),
    up = new Vector3(0, 0, 1),
    right = new Vector3(1, 0, 0);
  if (
    Math.hypot(x - c.center[0], z - c.center[2]) > 0.02 * radius ||
    c.reach < 8 * radius
  )
    return;
  const shaft = {
    middle: tip,
    forward,
    up,
    right,
    width: radius * 2,
    height: radius * 2,
  };
  const probe = boreProbe(faces, shaft, tip);
  for (const [u, v] of [
    [0, 0],
    [0.25, 0],
    [-0.25, 0],
    [0, 0.25],
    [0, -0.25],
  ])
    if (Math.abs(probe(u, v)) > radius * 0.001) return;
  for (const t of [0.1, 0.35, 0.6, 0.85]) {
    const s = section(faces, forward, tip.y - t * c.reach, right, up);
    if (
      !s ||
      Math.hypot(s.x - x, s.z - z) > 0.18 * radius ||
      Math.min(s.width, s.height) < 1.65 * radius ||
      Math.max(s.width, s.height) > 2.05 * radius
    )
      return;
  }
  return seatedBarrel(mesh, c, faces, shaft, tip);
}
