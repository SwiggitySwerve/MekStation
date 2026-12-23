/**
 * Geometric measurements shared by barrel shafts, muzzle lips and inserts.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Vector3 } from 'three';

export type Face = readonly [Vector3, Vector3, Vector3];
export interface IBarrelShaft {
  readonly middle: Vector3;
  readonly forward: Vector3;
  readonly up: Vector3;
  readonly right: Vector3;
  readonly width: number;
  readonly height: number;
}

export interface ISection {
  readonly x: number;
  readonly z: number;
  readonly width: number;
  readonly height: number;
}

/** Intersect the original triangles, including long walls with vertices
 * only at the ends. No dependence on tessellation density or centroids. */
export function section(
  faces: readonly Face[],
  normal: Vector3,
  depth: number,
  right: Vector3,
  up: Vector3,
  contour?: [number, number][],
): ISection | undefined {
  let x0 = Infinity,
    x1 = -Infinity,
    z0 = Infinity,
    z1 = -Infinity;
  const { max, min } = Math;
  const p = new Vector3();
  for (const face of faces) {
    const u = normal.dot(face[0]) - depth,
      v = normal.dot(face[1]) - depth,
      w = normal.dot(face[2]) - depth;
    if (u > 0 === v > 0 && v > 0 === w > 0) continue;
    for (let j = 0; j < 3; j++) {
      const a = face[j],
        b = face[(j + 1) % 3],
        da = j === 0 ? u : j === 1 ? v : w,
        db = j === 0 ? v : j === 1 ? w : u;
      if (da > 0 === db > 0) continue;
      p.lerpVectors(a, b, da / (da - db));
      const x = p.dot(right),
        z = p.dot(up);
      contour?.push([x, z]);
      x0 = min(x0, x);
      x1 = max(x1, x);
      z0 = min(z0, z);
      z1 = max(z1, z);
    }
  }
  if (x1 > x0 && z1 > z0)
    return {
      x: (x0 + x1) / 2,
      z: (z0 + z1) / 2,
      width: x1 - x0,
      height: z1 - z0,
    };
  return undefined;
}

export function firstHit(ray: Ray, faces: readonly Face[]): number {
  const hit = new Vector3();
  let best = Infinity;
  for (const face of faces)
    if (ray.intersectTriangle(...face, false, hit))
      best = Math.min(best, ray.origin.distanceTo(hit));
  return best;
}

export function boreProbe(
  faces: readonly Face[],
  s: Omit<IBarrelShaft, 'middle'>,
  center: Vector3,
): (dx: number, dz: number) => number {
  const { forward, right, up, width, height } = s;
  const clearance = Math.min(width, height) * 0.1;
  const ray = new Ray(new Vector3(), forward.clone().negate());
  return (dx: number, dz: number) => {
    ray.origin
      .copy(center)
      .addScaledVector(forward, clearance)
      .addScaledVector(right, dx * width)
      .addScaledVector(up, dz * height);
    return firstHit(ray, faces) - clearance;
  };
}

export interface ITransverseCircle {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly distance: (p: Vector3) => number;
}

/** Check every gap in a circular sample, including the wrap at ±π. */
export function coversCircle(angles: number[], maxGap: number): boolean {
  if (angles.length < 3) return false;
  angles.sort((a, b) => a - b);
  angles.push(angles[0] + 2 * Math.PI);
  return !angles.some((a, i) => i > 0 && a - angles[i - 1] > maxGap);
}

/** Fit a circle in a transverse plane. The center of the projected box
 * shifts toward whichever vertices survived simplification. The radial
 * residual and angular coverage are both required for a usable ring. */
export function roundRing(
  points: readonly Vector3[],
  maxGap: number,
): ITransverseCircle | undefined {
  if (points.length < 3) return;
  const mean = new Vector3();
  for (const p of points) mean.add(p);
  mean.divideScalar(points.length);
  let xx = 0,
    xz = 0,
    zz = 0,
    xr = 0,
    zr = 0;
  for (const p of points) {
    const x = p.x - mean.x,
      z = p.z - mean.z;
    const square = x * x + z * z;
    xx += x * x;
    zz += z * z;
    xz += x * z;
    xr += x * square;
    zr += z * square;
  }
  const det = 2 * (xx * zz - xz * xz);
  if (!(det > 0)) return;
  const x = mean.x + (xr * zz - zr * xz) / det;
  const z = mean.z + (zr * xx - xr * xz) / det;
  const distance = (p: Vector3) => Math.hypot(p.x - x, p.z - z);
  const radius =
    points.reduce((sum, p) => sum + distance(p), 0) / points.length;
  if (points.some((p) => Math.abs(distance(p) - radius) > radius * 0.01))
    return;
  if (
    !coversCircle(
      points.map((p) => Math.atan2(p.z - z, p.x - x)),
      maxGap,
    )
  )
    return;
  return { x, z, radius, distance };
}
