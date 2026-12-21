/**
 * Register an arm casting by its painted surface area. An outer plate
 * or shoulder ball independently verifies the fitted frame.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Matrix3, Triangle, Vector3 } from 'three';

import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  applyFrame,
  frameErrors,
  invertFrame,
  moduleToParent,
  type IFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';

import type { IStripMesh } from './stripMesh';

import { shellSkin } from './shellSkin';
import { span } from './stripShellGeometry';

type Shell = IStripMesh['shells'][number];

export interface ICuffSurface {
  readonly mesh: IStripMesh;
  readonly cuff: Shell;
  readonly plate: Shell;
}

/** Sampling the three edge midpoints with equal weight integrates all
 * quadratic moments of a triangle exactly. Splitting a face into smaller
 * triangles therefore cannot change its contribution to the axes. */
function cuffFrame(
  { mesh, cuff, plate }: ICuffSurface,
  upright: boolean,
): IFrame | undefined {
  const samples: { point: Vector3; weight: number }[] = [];
  const center = new Vector3(),
    face = new Triangle();
  let area = 0;
  for (const t of cuff.triangles) {
    const points = [0, 1, 2].map((i) =>
      new Vector3().fromArray(mesh.positions, mesh.indices[3 * t + i] * 3),
    );
    const weight = face.set(points[0], points[1], points[2]).getArea() / 3;
    if (!weight) continue;
    area += 3 * weight;
    for (let i = 0; i < 3; i++) {
      const point = points[i].clone().lerp(points[(i + 1) % 3], 0.5);
      samples.push({ point, weight });
      center.addScaledVector(point, weight);
    }
  }
  if (!(area > 0)) return;
  center.multiplyScalar(1 / area);
  const covariance = new Matrix3().multiplyScalar(0);
  for (const { point, weight } of samples) {
    const v = point.sub(center).toArray();
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++)
        covariance.elements[i + 3 * j] += (weight / area) * v[i] * v[j];
  }
  // Power iteration with deflation. The posed hand faces forward and the
  // broad side of the guard points up. Reject an ambiguous transverse axis.
  function principal(axis: Vector3, exclude?: Vector3) {
    for (let i = 0; i < 128; i++) {
      const prior = axis.clone();
      axis.applyMatrix3(covariance);
      if (exclude) axis.addScaledVector(exclude, -exclude.dot(axis));
      axis.normalize();
      if (axis.distanceToSquared(prior) < 1e-24) break;
    }
    return axis;
  }
  // An upper arm slopes toward the shoulder. The ball selects the
  // sign of its long axis even when the entire arm is pitched forward.
  const along = upright
    ? new Vector3(...plate.lo)
        .lerp(new Vector3(...plate.hi), 0.5)
        .sub(center)
        .normalize()
    : new Vector3(0, 1, 0);
  if (upright && along.z <= 0.5) return;
  const across = upright ? new Vector3(0, -1, 0) : new Vector3(0, 0, 1);
  const forward = principal(along.clone());
  const up = principal(across.clone(), forward);
  const right = forward.clone().cross(up);
  const variance = (a: Vector3) => a.dot(a.clone().applyMatrix3(covariance));
  if (
    forward.dot(along) <= 0.8 ||
    up.dot(across) <= 0.5 ||
    variance(up) <= 1.05 * variance(right)
  )
    return;
  const frame = {
    origin: center.toArray(),
    forward: forward.toArray(),
    up: up.toArray(),
    scale: Math.sqrt(area),
  };
  if (!frameErrors(frame).length) return frame;
}

/** Every transformed vertex must land on the other print's triangle skin.
 * A few corners move farther on the simplified board mesh. Bound those
 * individually as well as requiring a tight fit on most of the surface. */
function onSurface(
  from: ICuffSurface,
  to: ICuffSurface,
  frame: IFrame,
  level: MountLevel,
  axis?: IFrame['forward'],
) {
  // A suspended arm may lean in all three axes. Use the span along
  // its fitted length, so tilting the print does not change tolerance.
  let length = span(to.cuff, 1);
  if (axis) {
    const p = new Vector3(),
      direction = new Vector3(...axis);
    let lo = Infinity,
      hi = -Infinity;
    for (const t of to.cuff.triangles)
      for (let i = 0; i < 3; i++) {
        const d = p
          .fromArray(to.mesh.positions, to.mesh.indices[t * 3 + i] * 3)
          .dot(direction);
        lo = Math.min(lo, d);
        hi = Math.max(hi, d);
      }
    length = hi - lo;
  }
  const tolerance = length * (level === MountLevel.Studio ? 0.0008 : 0.01);
  for (const key of ['cuff', 'plate'] as const) {
    const touches = shellSkin(to.mesh, to[key]);
    const seen = new Set<number>();
    let outliers = 0;
    for (const t of from[key].triangles)
      for (let i = 0; i < 3; i++) {
        const id = from.mesh.indices[3 * t + i];
        if (seen.has(id)) continue;
        seen.add(id);
        const p = new Vector3().fromArray(from.mesh.positions, id * 3);
        const projected = new Vector3(...applyFrame(frame, p.toArray()));
        if (!touches(projected, tolerance)) {
          if (!touches(projected, 2.5 * tolerance)) return false;
          outliers++;
        }
      }
    if (!seen.size || outliers > seen.size * 0.05) return false;
  }
  return true;
}

export function registerCuff(
  source: ICuffSurface,
  target: ICuffSurface,
  level: MountLevel,
  kind: 'forearm' | 'upper-arm' = 'forearm',
): IFrame | undefined {
  const upright = kind === 'upper-arm';
  const from = cuffFrame(source, upright),
    to = cuffFrame(target, upright);
  if (!from || !to) return;
  const transform = moduleToParent(to, from);
  if (
    !frameErrors(transform).length &&
    onSurface(
      source,
      target,
      transform,
      level,
      upright ? to.forward : undefined,
    ) &&
    onSurface(
      target,
      source,
      invertFrame(transform),
      level,
      upright ? from.forward : undefined,
    )
  )
    return transform;
}
