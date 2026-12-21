/**
 * Read the annulus around a separate, protected laser insert along the actual
 * shaft. An opening can be much smaller than the laser behind the armor.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Vector3 } from 'three';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';

import type { IBarrelAxis } from './barrelAxis';
import type { ICandidate } from './stripCandidates';
import type { IStripMesh } from './stripMesh';

import { firstHit, type Face } from './barrelSections';
import { wellGraph } from './stripWells';

export function shaftAperture(
  mesh: IStripMesh,
  seat: ICandidate,
  axis: IBarrelAxis,
  height: number,
): { width: number; front: number } | undefined {
  const { points } = wellGraph(mesh);
  const rim: Face[] = [],
    lens: Face[] = [],
    other: Face[] = [];
  for (const part of mesh.shells) {
    const faces =
      part.id === seat.shell ? lens : part.id === seat.support ? rim : other;
    for (const t of part.triangles) {
      const i = 3 * t;
      faces.push([
        points[mesh.indices[i]],
        points[mesh.indices[i + 1]],
        points[mesh.indices[i + 2]],
      ]);
    }
  }
  const { frame } = axis;
  const span = Math.min(axis.width, axis.height);
  const ray = new Ray(new Vector3(), new Vector3(...frame.forward).negate());
  const sample = (a: number, r: number) => {
    ray.origin.set(
      ...applyFrame(frame, [
        r * span * Math.cos(a),
        height,
        r * span * Math.sin(a),
      ]),
    );
    const floor = firstHit(ray, lens);
    const lip = firstHit(ray, rim);
    const obstruction = firstHit(ray, other);
    return { floor, lip, obstruction };
  };
  const at = sample(0, 0);
  if (
    !(
      at.floor < at.lip &&
      at.floor < at.obstruction &&
      Math.abs(at.floor - height) < span * 0.06
    )
  )
    return;
  let width = span,
    front = -Infinity;
  for (let j = 0; j < 16; j++) {
    const a = (Math.PI * j) / 8;
    const edge = sample(a, 0.375);
    const reach = height - edge.lip;
    if (
      !(
        edge.lip < edge.floor &&
        edge.lip < edge.obstruction &&
        reach > span * 0.15 &&
        reach < span * 0.26
      )
    )
      return;
    front = Math.max(front, reach);
    // Require a contiguous clear disk at the insert. Use the narrowest
    // visible radius across every bearing, including the reduced rim.
    let last = 0;
    for (let i = 4; i <= 12; i++) {
      const probe = sample(a, i / 40);
      if (
        !(
          probe.floor < probe.lip &&
          probe.floor < probe.obstruction &&
          Math.abs(probe.floor - height) < span * 0.13
        )
      )
        break;
      last = i;
    }
    if (last < 6 || last === 12) return;
    width = Math.min(width, (2 * span * last) / 40);
  }
  return { width, front };
}
