/**
 * A tapered plasma barrel above a slotted flamer. Compare sections through
 * the long shafts, away from the rounded tips and raised central bands.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { ICandidate } from './stripCandidates';
import type { IStripMesh } from './stripMesh';

import {
  barrelFaces,
  boreProbe,
  seatedBarrel,
  section,
  type IBarrelAxis,
  type Face,
} from './barrelAxis';

interface IOffsetBarrel {
  readonly axis: IBarrelAxis;
  readonly faces: readonly Face[];
}

export function offsetBarrel(
  mesh: IStripMesh,
  part: ICandidate,
  upper: boolean,
  studio: boolean,
): IOffsetBarrel | undefined {
  const faces = barrelFaces(mesh, part, 1);
  if (!faces.length || part.support === undefined) return;
  const x = new Vector3(1, 0, 0),
    y = new Vector3(0, 1, 0),
    z = new Vector3(0, 0, 1);
  const center = (fraction: number) => {
    const d = part.hi[1] - fraction * part.reach;
    const cut = section(faces, y, d, x, z);
    return cut && new Vector3(cut.x, d, cut.z);
  };
  const front = center(0.15),
    back = center(0.85);
  if (!front || !back) return;
  const forward = front.clone().sub(back).normalize();
  if (forward.y < 0.97) return;
  const up = z.projectOnPlane(forward).normalize(),
    right = forward.clone().cross(up);
  const end = faces.reduce(
    (d, f) => Math.max(d, ...f.map((p) => p.dot(forward))),
    -Infinity,
  );
  const tip = front.clone().addScaledVector(forward, end - front.dot(forward));
  const size = Math.min(part.width, part.height);
  let width = 0,
    height = 0;
  for (const t of upper ? [0.15, 0.2, 0.25] : [0.15, 0.25, 0.3, 0.4, 0.45]) {
    const s = section(faces, forward, end - t * part.reach, right, up);
    if (
      !s ||
      Math.hypot(s.x - tip.dot(right), s.z - tip.dot(up)) >
        size * (studio ? 0.01 : 0.08)
    )
      return;
    width = Math.max(width, s.width);
    height = Math.max(height, s.height);
  }
  const shaft = { forward, up, right, middle: front, width, height };
  const probe = boreProbe(faces, shaft, tip);
  const depth = probe(0, 0);
  // A broad recess on the plasma weapon, a distinctly narrower, taller
  // opening in the flamer. Both opposing edges must stand above the floor.
  if (!(depth > width * (studio ? 0.08 : 0.03) && depth < width * 0.2)) return;
  if (studio) {
    for (const sign of [-1, 1]) {
      if (
        Math.abs(probe(sign * 0.08, 0) - depth) > width * 0.005 ||
        Math.abs(probe(0, sign * 0.2) - depth) > width * 0.005 ||
        !(probe(sign * (upper ? 0.33 : 0.16), 0) < width * 0.015) ||
        !(probe(0, sign * 0.33) < depth - width * 0.06)
      )
        return;
    }
  }
  const axis = seatedBarrel(mesh, part, faces, shaft, tip);
  if (axis && axis.reach > width * 3 && axis.reach < width * 5)
    return { axis, faces };
}

/** With the precisely measured direction restored, intersect the actual
 * board socket again. Its contact plane can move as the hull simplifies. */
export function offsetContact(
  mesh: IStripMesh,
  part: ICandidate,
  faces: readonly Face[],
  original: IBarrelAxis,
  scale: number,
): IBarrelAxis | undefined {
  const tip = new Vector3(...original.frame.origin).multiplyScalar(scale);
  const forward = new Vector3(...original.frame.forward),
    up = new Vector3(...original.frame.up);
  const right = forward.clone().cross(up);
  return seatedBarrel(
    mesh,
    part,
    faces,
    {
      forward,
      up,
      right,
      middle: tip,
      width: original.width * scale,
      height: original.height * scale,
    },
    tip,
  );
}
