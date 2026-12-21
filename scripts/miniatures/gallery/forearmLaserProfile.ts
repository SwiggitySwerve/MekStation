/**
 * Locate the actual start of a short, integral arm laser. A world-aligned
 * cut can cross a paint seam and change the pitch on an angled forearm.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import {
  boreProbe,
  roundRing,
  section,
  type Face,
  type IBarrelAxis,
} from './barrelAxis';

const x = new Vector3(1, 0, 0),
  y = new Vector3(0, 1, 0),
  z = new Vector3(0, 0, 1);

/** Use widely separated points on the same shoulder. Fit the original
 * plane, then require every vertex on it, even on the simplified print. */
export function shoulderPlane(
  rim: readonly Vector3[],
  rough: Vector3,
  width: number,
): { n: Vector3; d: number } | undefined {
  if (rim.length < 6) return;
  const a = rim[0];
  const b = rim.reduce((best, p) =>
    p.distanceToSquared(a) > best.distanceToSquared(a) ? p : best,
  );
  const chord = b.clone().sub(a);
  const area = (p: Vector3) => p.clone().sub(a).cross(chord);
  const n = rim
    .map(area)
    .reduce((best, v) => (v.lengthSq() > best.lengthSq() ? v : best));
  if (n.length() < width ** 2 * 0.25) return;
  n.normalize();
  if (n.dot(rough) < 0) n.negate();
  const d = n.dot(a);
  if (
    n.distanceTo(rough) > 0.025 ||
    rim.some((p) => Math.abs(n.dot(p) - d) > width * 0.0001)
  )
    return;
  return { d, n };
}

/** A flat end plate without a bore or a convex piston without an annular
 * lens groove does not establish a muzzle. The board may lose the small
 * intermediate step, but must preserve the exposed center and outer lip. */
function hasOptic(
  faces: readonly Face[],
  axis: IBarrelAxis,
  square: boolean,
  studio: boolean,
) {
  const { width, height, frame } = axis;
  const forward = new Vector3().fromArray(frame.forward);
  const up = new Vector3().fromArray(frame.up);
  const right = forward.clone().cross(up);
  const probe = boreProbe(
    faces,
    { width, height, forward, up, right },
    new Vector3().fromArray(frame.origin),
  );
  const center = probe(0, 0) / width;
  if (square ? !(center > 0.48 && center < 0.68) : !(Math.abs(center) < 0.025))
    return false;
  for (const [u, v] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const sample = (r: number) => probe(u * r, v * r) / width;
    // On a rounded lens the outer bevel begins before the square
    // sleeve's flat rim. Probe the raised edge inside that bevel.
    const lip = sample(square ? 0.44 : 0.4);
    if (square) {
      if (!(Math.abs(lip) < 0.02 && sample(0.2) > 0.28 && sample(0.2) < center))
        return false;
      if (studio && !(sample(0.3) > 0.15 && sample(0.3) < sample(0.2) - 0.08))
        return false;
    } else {
      if (!(lip > 0.075 && lip < 0.3)) return false;
      if (studio && !(sample(0.25) > sample(0.3) + 0.06 && sample(0.3) > 0.03))
        return false;
    }
  }
  return true;
}

function measure(
  faces: readonly Face[],
  points: readonly Vector3[],
  rim: readonly Vector3[],
  rough: Vector3,
  size: number,
  square: boolean,
  studio: boolean,
): IBarrelAxis | undefined {
  const plane = shoulderPlane(rim, rough, size);
  if (!plane) return;
  const { d, n } = plane;
  const up = z.clone().projectOnPlane(n).normalize();
  const right = n.clone().cross(up);
  const end = points.reduce((m, p) => Math.max(m, n.dot(p)), -Infinity);
  const reach = end - d;
  const slice = (fraction: number) =>
    section(faces, n, d + fraction * reach, right, up);
  const rear = slice(0.1),
    front = slice(0.58),
    base = slice(-0.16);
  if (!rear || !front || !base) return;
  const { width, height } = rear;
  if (
    Math.abs(width - size) > 0.13 * size ||
    Math.abs(width - height) > 0.08 * width ||
    Math.abs(width - front.width) > 0.08 * width ||
    Math.abs(height - front.height) > 0.1 * width ||
    Math.hypot(rear.x - front.x, rear.z - front.z) > 0.04 * width ||
    Math.min(base.width, base.height) < 1.1 * width ||
    Math.max(base.width, base.height) > 1.65 * width
  )
    return;
  if (square) {
    if (n.y < 0.999999) return;
  } else if (studio) {
    const circle = roundRing(
      rim.map((p) => new Vector3(p.dot(right), d, p.dot(up))),
      Math.PI * 0.35,
    );
    if (
      !circle ||
      Math.hypot(circle.x - rear.x, circle.z - rear.z) > 0.015 * width ||
      Math.abs(circle.radius * 2 - width) > 0.02 * width
    )
      return;
  }
  const tip = n
    .clone()
    .multiplyScalar(end)
    .addScaledVector(right, rear.x)
    .addScaledVector(up, rear.z);
  const axis = {
    width,
    height,
    reach,
    frame: {
      origin: tip.toArray(),
      forward: n.toArray(),
      up: up.toArray(),
      scale: 1,
    },
  };
  return hasOptic(faces, axis, square, studio) ? axis : undefined;
}

export function forearmLaserProfile(
  faces: readonly Face[],
  end: number,
  height: number,
  studio: boolean,
): IBarrelAxis | undefined {
  const station = end - 0.028 * height;
  const front = section(faces, y, station, x, z);
  if (!front || front.width < height * 0.03 || front.width > height * 0.065)
    return;
  const size = front.width;
  const points = [...new Set(faces.flat())];
  // A square sleeve has a flat rim around its central aperture. A
  // rounded cap exposes only the crown, so follow its shaft instead.
  const square = points.filter((p) => end - p.y < 0.001 * size).length >= 8;
  const rough = y.clone();
  if (!square) {
    const gap = 0.018 * height;
    const back = section(faces, y, station - gap, x, z);
    if (!back) return;
    rough.set(front.x - back.x, gap, front.z - back.z).normalize();
    if (rough.y < 0.85 || Math.abs(rough.x) < 0.1) return;
  }
  const limit = points.reduce((m, p) => Math.max(m, rough.dot(p)), -Infinity);
  const depth = (p: Vector3) => limit - rough.dot(p);
  // Locate complete clusters of vertices at the shoulder. They are
  // distinct from the small concentric steps in the lens itself.
  const band = points
    .filter((p) => depth(p) > 0.8 * size && depth(p) < 1.48 * size)
    .sort((a, b) => depth(a) - depth(b));
  let axis: IBarrelAxis | undefined;
  for (let i = 0; i < band.length; ) {
    let j = i + 1;
    while (j < band.length && depth(band[j]) - depth(band[i]) < 0.014 * size)
      j++;
    const fit = measure(
      faces,
      points,
      band.slice(i, j),
      rough,
      size,
      square,
      studio,
    );
    if (fit) {
      if (axis) return;
      axis = fit;
    }
    i = j;
  }
  return axis;
}
