/**
 * Check the height of a stepped artist rack against the original triangles.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Vector3 } from 'three';

import type { raisedWells } from './stripLaunchers';
import type { IStripMesh } from './stripMesh';

import { barrelFaces, firstHit } from './barrelAxis';

type Bank = NonNullable<ReturnType<typeof raisedWells>>;

/** The two depth maps locate each opening. For a protruding tube, verify
 * independently that even its recessed end lies above the surrounding
 * plate. Read the lip around that end, discarding isolated bevels and the
 * occasional sample on the wall of an even higher neighboring tube. */
export function wellDepths(
  mesh: IStripMesh,
  shell: number,
  sign: number,
  bank: Bank,
  span: number,
): number[] | undefined {
  const { normal, face, wells } = bank;
  const faces = barrelFaces(mesh, { kind: 'shell', shell }, sign);
  const inward = normal.clone().negate();
  const up = new Vector3(0, 0, 1).projectOnPlane(normal).normalize();
  const right = normal.clone().cross(up);
  const heights: number[] = [];
  for (const { point, radius } of wells) {
    const depth = point.dot(normal) - face;
    const ray = new Ray(point, inward);
    const bottom = depth - firstHit(ray, faces);
    if (!Number.isFinite(bottom) || depth < -span * 0.03) return;
    if (depth <= span * 0.03) {
      if (bottom >= 0) return;
      heights.push(0);
      continue;
    }
    if (bottom <= 0) return;
    const samples = [];
    for (let i = 0; i < 16; i++) {
      const angle = (i * Math.PI) / 8;
      const from = point
        .clone()
        .addScaledVector(normal, span)
        .addScaledVector(right, 1.18 * radius * Math.cos(angle))
        .addScaledVector(up, 1.18 * radius * Math.sin(angle));
      samples.push(depth + span - firstHit(new Ray(from, inward), faces));
    }
    samples.sort((a, b) => a - b);
    const height = (samples[7] + samples[8]) / 2;
    if (
      samples[4] <= bottom + radius * 0.25 ||
      height < depth ||
      height > depth + radius * 0.6
    )
      return;
    heights.push(height);
  }
  return heights.some((h) => h > 0) ? heights : undefined;
}
