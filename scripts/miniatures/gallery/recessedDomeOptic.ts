/**
 * A curved helmet can carry a blind laser aperture inside the same
 * protected surface as the visor. Measure its parallel walls directly.
 * The dome normal would aim the gun above the actual bore.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Vector3 } from 'three';

import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';

import type { IHeadOptic } from './retainedHeadOptic';
import type { galleryEyes, IStripMesh } from './stripMesh';

import { firstHit, roundRing, type Face } from './barrelSections';
import { panelTopology } from './chestWells';
import { wellGraph } from './stripWells';

type Eye = ReturnType<typeof galleryEyes>['eye'];

export function recessedDomeOptic(
  mesh: IStripMesh,
  eye: Eye,
  height: number,
): IHeadOptic | undefined {
  if (mesh.shells.length !== 1) return;
  const data = wellGraph(mesh);
  const { points, incident } = data;
  const { corners } = panelTopology(data);
  const helmet = (f: number) => mesh.materialByTriangle[f] === M.Helmet;
  const walls: { a: Vector3; b: Vector3; dir: Vector3 }[] = [];
  // A wall runs into the forehead, above the glass, at constant elevation.
  // A triangulation diagonal cannot establish the direction of that wall.
  for (const [j, a] of points.entries()) {
    if (
      a.z <= eye.hi[2] ||
      a.y < 0 ||
      a.x < eye.lo[0] ||
      a.x > eye.hi[0] ||
      !incident[j].every(helmet)
    )
      continue;
    for (const k of new Set(incident[j].flatMap(corners))) {
      const b = points[k];
      if (
        b.y - a.y < height * 0.003 ||
        b.y - a.y > height * 0.01 ||
        Math.abs(b.z - a.z) > height * 0.00001 ||
        !incident[k].every(helmet)
      )
        continue;
      const dir = b.clone().sub(a).normalize();
      if (dir.y > 0.9) walls.push({ a, b, dir });
    }
  }
  if (walls.length < 5) return;
  const forward = walls
    .reduce((v, w) => v.add(w.dir), new Vector3())
    .setZ(0)
    .normalize();
  if (walls.some((w) => w.dir.distanceTo(forward) > 0.005)) return;
  const right = new Vector3(forward.y, -forward.x, 0);
  const across = (p: Vector3) => new Vector3(p.dot(right), p.dot(forward), p.z);
  const floor = roundRing(
    walls.map((w) => across(w.a)),
    Math.PI * 0.65,
  );
  const rim = roundRing(
    walls.map((w) => across(w.b)),
    Math.PI * 0.65,
  );
  if (!floor || !rim) return;
  const { x, z, radius } = rim;
  if (
    z - radius <= eye.hi[2] ||
    Math.hypot(x - floor.x, z - floor.z, radius - floor.radius) >
      radius * 0.01 ||
    walls.some(
      ({ a, b }) => a.distanceTo(b) < radius * 0.4 || a.distanceTo(b) > radius,
    )
  )
    return;
  // Read the floor and both shoulders at the center elevation. Around
  // a curved dome the top and bottom of the rim lie at different depths.
  const faces: Face[] = [],
    others: Face[] = [];
  for (const f of mesh.shells[0].triangles) {
    const [a, b, c] = corners(f);
    if (
      Math.max(points[a].z, points[b].z, points[c].z) < z ||
      Math.min(points[a].z, points[b].z, points[c].z) > z
    )
      continue;
    (helmet(f) ? faces : others).push([points[a], points[b], points[c]]);
  }
  const start = right
    .clone()
    .multiplyScalar(x)
    .setZ(z)
    .addScaledVector(forward, height);
  const probe = (offset: number) => {
    const ray = new Ray(
      start.clone().addScaledVector(right, offset * radius),
      forward.clone().negate(),
    );
    const hit = firstHit(ray, faces);
    return hit < firstHit(ray, others) ? hit : NaN;
  };
  const back = probe(0);
  const left = probe(-1.05),
    rightLip = probe(1.05);
  const front = (left + rightLip) / 2;
  const reach = back - front;
  if (
    !(
      reach > radius * 0.4 &&
      reach < radius * 0.8 &&
      Math.abs(left - rightLip) < radius * 0.04 &&
      [-0.8, 0.8].every((p) => Math.abs(probe(p) - back) < radius * 0.15)
    )
  )
    return;
  return {
    group: mesh.group,
    frame: {
      origin: start.addScaledVector(forward, -front).toArray(),
      forward: forward.toArray(),
      up: [0, 0, 1],
      scale: 1,
    },
    width: 2 * radius,
    height: 2 * radius,
    reach,
    recessed: true,
  };
}
