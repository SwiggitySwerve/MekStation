/**
 * A round drum has a small central spindle and a ring of raised tubes.
 * Confirm each mouth against the artist mesh before trimming the end.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import type { IShoulderCut } from './shoulderBore';
import type { IProtrusion } from './stripCandidates';
import type { IStripMesh } from './stripMesh';

import { panelLoops } from './chestWells';
import { weldedOutline, type ILauncherOutline } from './launcherOutline';
import { clearTrimBox, frontFace, sliceHardware } from './stripCandidates';
import { plates, wellGraph } from './stripWells';

type Plane = ReturnType<typeof plates>[number];

function raisedDrum(
  graph: ReturnType<typeof wellGraph>,
  p: Plane,
  count: number,
  height: number,
): ILauncherOutline | undefined {
  const { mesh, points } = graph;
  const [rim, spindle, ...holes] = panelLoops(graph, new Set(p.faces));
  if (!rim || rim.length < 12 || !spindle || holes.length !== count) return;
  const box = new Box3().setFromPoints(rim.map((v) => points[v]));
  const center = box.getCenter(new Vector3());
  const radii = rim.map((v) => points[v].distanceTo(center));
  const radius = Math.max(...radii);
  // The central recess extends into the drum. It cannot count as a tube.
  if (
    Math.min(...radii) < radius * 0.93 ||
    radius > height * 0.11 ||
    spindle.some((v) => points[v].distanceTo(center) > radius * 0.17) ||
    frontFace(mesh, undefined, center.x, center.z, 1).depth > p.d - radius
  )
    return;
  const face = weldedOutline(
    points,
    rim,
    holes.map((h) => h.reverse()),
    center,
    p.normal,
    radius * 2,
  );
  if (!face?.wells) return;
  const [x, , z] = face.frame.origin;
  const tips: number[] = [];
  for (const w of face.wells) {
    const rho = Math.hypot(w.x, w.z);
    if (rho < radius * 0.54 || rho > radius * 0.8) return;
    const hit = (dx: number, dz: number) =>
      frontFace(mesh, undefined, x + w.x + dx, z + w.z + dz, 1);
    const floor = hit(0, 0);
    if (floor.shell !== p.shell || floor.depth <= p.d) return;
    const half = w.radius / 2;
    const edges = [hit(half, 0), hit(-half, 0), hit(0, half), hit(0, -half)];
    if (
      edges.some(
        (q) =>
          q.shell !== p.shell ||
          q.depth < floor.depth + 0.2 * w.radius ||
          q.depth > p.d + w.radius * 1.4,
      )
    )
      return;
    tips.push(Math.max(...edges.map((q) => q.depth)));
  }
  // All mouths end in the same measured plane, with no stepped row.
  const tip = Math.max(...tips);
  if (tip - Math.min(...tips) > radius * 0.015) return;
  return { ...face, frame: { ...face.frame, origin: [x, tip, z] } };
}

export function shoulderDrum(
  mesh: IStripMesh,
  height: number,
  count: number,
  accepts: (p: Pick<IProtrusion, 'lo' | 'hi'>) => boolean,
): IShoulderCut | undefined {
  const graph = wellGraph(mesh);
  const drums = plates(graph, 1, height).flatMap((p) => {
    if (p.normal.x || p.normal.z || p.d <= 0 || p.faces.length < count * 5)
      return [];
    const face = raisedDrum(graph, p, count, height);
    if (!face) return [];
    const [x, tip, z] = face.frame.origin;
    const size = Math.min(face.width, face.height);
    const depth = p.d - size / 7;
    const eligible = new Uint8Array(mesh.shells.length);
    eligible[p.shell] = 1;
    const layer = sliceHardware(mesh, depth, 1, eligible);
    const pieces = layer.filter(
      (s) =>
        !s.protected &&
        s.crossings >= 6 &&
        accepts(s) &&
        Math.abs(s.hi[1] - tip) < size * 0.01 &&
        Math.abs((s.lo[0] + s.hi[0]) / 2 - x) < size * 0.025 &&
        Math.abs((s.lo[2] + s.hi[2]) / 2 - z) < size * 0.025 &&
        [0, 2].every(
          (i) =>
            s.ring.hi[i] - s.ring.lo[i] >= size * 0.97 &&
            s.hi[i] - s.lo[i] < size * 1.15,
        ) &&
        clearTrimBox(s, layer),
    );
    if (pieces.length !== 1) return [];
    // Seat on the annulus beside the spindle. The face remains centered
    // on the original cylinder and its full circular pattern.
    const point = [x + size / 8, depth, z] as const;
    return [{ part: pieces[0], face, point, reach: tip - depth }];
  });
  return drums.length === 1 ? drums[0] : undefined;
}
