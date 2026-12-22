/**
 * A short blind socket next to a much longer arm barrel. Keep the housing,
 * including its raised edges where the cylinder meets the armor.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';

import type { StripEdits } from './stripMesh';
import type { IWellGraph } from './stripWellsPatch';
import type { IRemoval } from './types';

import { roundRing } from './barrelAxis';
import { frontFace, sliceHardware } from './stripCandidates';
import { diskRim, patchSurface } from './stripWellsPatch';
import { supportingPoint } from './stripWellsSupport';

export function recessedArmBarrel(
  data: IWellGraph,
  edits: StripEdits,
  main: IRemoval,
): IRemoval | undefined {
  const { mesh, points, incident } = data;
  const { axis, location, center } = main;
  if (!axis || axis.reach < axis.width * 4 || axis.frame.forward[1] < 0.99)
    return;
  const side = Math.sign(center[0]);
  const eligible = new Uint8Array(mesh.shells.length).fill(1);
  const candidates = sliceHardware(
    mesh,
    center[1] - 0.4 * axis.width,
    1,
    eligible,
  ).filter(
    (p) =>
      (side * (p.lo[0] + p.hi[0])) / 2 > Math.abs(center[0]) &&
      p.hi[0] - p.lo[0] < axis.width &&
      p.hi[2] - p.lo[2] < axis.width,
  );
  if (candidates.length !== 1) return;
  const [{ shell, lo, hi, protected: shield }] = candidates;
  const w = hi[0] - lo[0],
    x = (lo[0] + hi[0]) / 2,
    z = (lo[2] + hi[2]) / 2,
    end = hi[1];
  const offset = side * (x - center[0]);
  if (
    shield ||
    w < axis.width * 0.6 ||
    Math.abs(hi[2] - lo[2] - w) > w * 0.08 ||
    offset < axis.width ||
    offset > axis.width * 1.5 ||
    Math.abs(z - center[2]) > 0.2 * w
  )
    return;
  const hit = frontFace(mesh, undefined, x, z, 1);
  const depth = end - hit.depth;
  if (hit.shell !== shell || depth < w * 0.3 || depth > w * 0.6) return;
  // Both the studio lip and the simplified lip must independently
  // contain two closed circles and a coaxial floor of the inner size.
  const radius = (p: Vector3) => Math.hypot(p.x - x, p.z - z);
  const ids = new Set<number>();
  for (const [i, p] of points.entries())
    if (p.y >= hit.depth - w * 0.001 && radius(p) < w * 0.55) ids.add(i);
  const vertices = Array.from(ids, (i) => points[i]);
  const ring = (y: number, inner: boolean) =>
    roundRing(
      vertices.filter(
        (p) => Math.abs(p.y - y) < w * 0.001 && radius(p) < w * 0.35 === inner,
      ),
      Math.PI * 0.85,
    );
  const outer = ring(end, false),
    bore = ring(end, true),
    floor = ring(hit.depth, true);
  if (
    !outer ||
    !bore ||
    !floor ||
    bore.radius < outer.radius * 0.4 ||
    bore.radius > outer.radius * 0.6 ||
    Math.abs(floor.radius - bore.radius) > w * 0.005 ||
    [bore, floor].some(
      (r) => Math.hypot(r.x - outer.x, r.z - outer.z) > w * 0.005,
    )
  )
    return;
  const faces = new Set<number>();
  for (const v of ids)
    for (const f of incident[v])
      if ([0, 1, 2].every((i) => ids.has(mesh.indices[f * 3 + i])))
        faces.add(f);
  if ([...faces].some((f) => mesh.materialByTriangle[f] !== M.Weapon)) return;
  const normal = new Vector3(0, 1, 0);
  const plane = { shell, normal, d: hit.depth };
  const support = new Set<number>();
  const rim = diskRim(data, plane, faces, depth * 0.25, support);
  if (
    !rim ||
    rim.some(
      (i) => Math.abs(outer.distance(points[i]) - outer.radius) > w * 0.01,
    )
  )
    return;
  // The rear edge of the sleeve follows a raised bevel. Fan the retained
  // perimeter back to the original floor and check every new triangle.
  const middle = new Vector3(outer.x, hit.depth, outer.z);
  const graph = { ...data, points: [...points, middle] };
  const caps = rim.map((v, i): [number, number, number] => [
    v,
    rim[(i + 1) % rim.length],
    points.length,
  ]);
  const patch = patchSurface(graph, M.Frame, caps);
  for (let j = 1; j < patch.normals.length; j += 3)
    if (!(patch.normals[j] > 0.8)) return;
  const bounds = new Box3().setFromPoints(rim.map((i) => points[i]));
  const mouth = middle.clone().setY(end);
  if (
    !supportingPoint(
      graph,
      plane,
      [{ mouth, depth }],
      bounds,
      1,
      faces,
      caps,
      support,
    ) ||
    !edits.closeWells([...faces], patch, [...support])
  )
    return;
  const width = outer.radius * 2;
  return {
    location,
    rear: false,
    kind: 'wells',
    center: middle.toArray(),
    width,
    height: width,
    reach: depth,
    axis: {
      frame: {
        origin: mouth.toArray(),
        forward: normal.toArray(),
        up: [0, 0, 1],
        scale: 1,
      },
      width,
      height: width,
      reach: depth,
    },
    removedTriangles: faces.size,
    capTriangles: caps.length,
  };
}
