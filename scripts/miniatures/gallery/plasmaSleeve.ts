/**
 * A tapered plasma rifle has a raised band across the middle of its
 * shaft. The two shoulders of that band survive a simplified muzzle.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Triangle, Vector3 } from 'three';

import type { IStripMesh } from './stripMesh';
import type { IRemoval, IStripResult } from './types';

import { armBacking } from './armShaft';
import {
  barrelFaces,
  boreProbe,
  roundRing,
  seatedBarrel,
  type IBarrelAxis,
} from './barrelAxis';
import { frontFace } from './stripCandidates';
import {
  attachedOnlyTo,
  shellWitness,
  witnessedShell,
} from './stripShellGeometry';

/** Each end of the raised band must fit a circle in a plane parallel
 * to the actual socket. Reject a fin, an off-center band or a bent shaft. */
function band(points: Vector3[], front: number, reach: number, width: number) {
  const middle = points
    .filter((p) => front - p.y > reach * 0.3 && front - p.y < reach * 0.7)
    .sort((a, b) => a.y - b.y);
  const layers: Vector3[][] = [];
  for (const p of middle) {
    const last = layers.at(-1);
    if (last && p.y - last[0].y < width * 0.002) last.push(p);
    else layers.push([p]);
  }
  const rings = layers.flatMap((layer) => {
    const ring = layer.length >= 5 && roundRing(layer, Math.PI * 0.85);
    return ring && ring.radius > width * 0.45
      ? [{ ...ring, at: layer[0].y }]
      : [];
  });
  const [rear, nose] = rings;
  if (
    rings.length !== 2 ||
    nose.at - rear.at < reach * 0.2 ||
    rear.radius <= nose.radius ||
    Math.hypot(nose.x - rear.x, nose.z - rear.z) > width * 0.01
  )
    return;
  return nose;
}

export function plasmaSleeve(
  mesh: IStripMesh,
  bare: IStripMesh,
  gun: IStripMesh['shells'][number],
  root: IRemoval,
  surfaces: IStripResult['surfaces'],
): IBarrelAxis | undefined {
  const rough = root.axis ?? root.supportAxis;
  if (!rough || !root.reach || root.rear || root.kind !== 'shell') return;
  const [x, y, z] = root.center;
  const hit = frontFace(bare, undefined, x, z, 1);
  const { triangle } = hit;
  if (
    triangle === undefined ||
    hit.shell === undefined ||
    bare.protectedFaces.has(triangle) ||
    Math.abs(hit.depth - y) > root.width * 1e-4
  )
    return;
  const support = witnessedShell(mesh, shellWitness(bare.shells[hit.shell]));
  if (!support || !attachedOnlyTo(mesh, gun, [support.id])) return;
  const vertex = (i: number) =>
    new Vector3().fromArray(bare.positions, 3 * bare.indices[triangle * 3 + i]);
  const forward = Triangle.getNormal(
    vertex(0),
    vertex(1),
    vertex(2),
    new Vector3(),
  );
  if (
    forward.y < 0.95 ||
    forward.distanceTo(new Vector3(...rough.frame.forward)) > 0.04
  )
    return;
  const up = new Vector3(0, 0, 1).projectOnPlane(forward).normalize();
  const right = forward.clone().cross(up);
  const part = {
    center: root.center,
    width: root.width,
    height: root.height,
    kind: 'shell' as const,
    shell: gun.id,
    support: support.id,
    lo: gun.lo,
    hi: gun.hi,
    reach: root.reach,
  };
  const faces = barrelFaces(mesh, part, 1);
  if (!faces.length) return;
  const points = [...new Set(faces.flat())].map(
    (p) => new Vector3(p.dot(right), p.dot(forward), p.dot(up)),
  );
  const box = new Box3().setFromPoints(points);
  const { x: width, z: height } = box.getSize(new Vector3());
  const end = box.max.y;
  const ring = band(points, end, root.reach, width);
  if (!ring) return;
  const tip = forward
    .clone()
    .multiplyScalar(end)
    .addScaledVector(right, ring.x)
    .addScaledVector(up, ring.z);
  if (tip.distanceTo(new Vector3(...rough.frame.origin)) > width * 0.05) return;
  const shaft = { middle: tip, forward, right, up, width, height };
  const sample = boreProbe(faces, shaft, tip);
  const depth = sample(0, 0);
  if (!(depth > width * 0.05 && depth < width * 0.2)) return;
  // The fine muzzle has a flat recessed floor and a projecting rim.
  // The reduced shell may retain only a sloped floor between the lips.
  if (root.axis) {
    for (const sign of [-1, 1]) {
      if (
        Math.abs(sample(sign * 0.1, 0) - depth) > width * 0.005 ||
        Math.abs(sample(0, sign * 0.1) - depth) > width * 0.005 ||
        !(sample(sign * 0.25, 0) < depth - width * 0.04) ||
        !(sample(0, sign * 0.25) < depth - width * 0.04)
      )
        return;
    }
  }
  const axis = seatedBarrel(mesh, part, faces, shaft, tip);
  if (!axis || axis.reach < 3 * width) return;
  const backing = armBacking(surfaces, axis);
  if (backing !== undefined && Math.abs(backing - axis.reach) < width * 0.001)
    return axis;
}
