/**
 * Cut a projected laser out of its own optical sleeve. The buried end
 * can cross the visor paint mask. Never discard the whole sleeve.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Line3, Vector3 } from 'three';

import { edgeSplits } from '@/components/gameplay/miniatureHierarchy/clipEdgeSplits';
import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IHeadOptic } from './retainedHeadOptic';
import type { IStripMesh } from './stripMesh';
import type { IStripResult } from './types';

import { panelTopology } from './chestWells';
import { trimLaserSleeve } from './forearmLaser';
import { frontFace } from './stripCandidates';
import { galleryEyes, stripMesh } from './stripMesh';
import { shellWitness, witnessedShell } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { wellGraph } from './stripWells';

type Shell = IStripMesh['shells'][number];

/** Simplification can leave a long edge opposite two collinear edges.
 * Only complete the triangle at an existing interior vertex, within one
 * float32 rounding step. Never bridge an opening or move an endpoint. */
function divideCollarEdge(
  mesh: IStripMesh,
  surfaces: IStripResult['surfaces'],
  shell: Shell,
  depth: (p: Vector3) => number,
) {
  const graph = wellGraph(mesh);
  const { points } = graph;
  const { at, border } = panelTopology(graph);
  const edges = border(new Set(shell.triangles));
  const open = edges.filter(
    ([a, b]) => Math.max(depth(points[a]), depth(points[b])) > 0,
  );
  if (!open.length) return { mesh, surfaces, shell };
  if (open.length !== 2) return;
  const split = edgeSplits();
  for (const [i, j] of open) {
    if (depth(points[i]) >= 0 || depth(points[j]) <= 0) continue;
    const k = open.find(([a]) => a === j)?.[1];
    if (k === undefined || !edges.some(([a, b]) => a === k && b === i)) return;
    for (const [a, b] of [
      [i, j],
      [j, k],
      [k, i],
    ]) {
      const faces = at(a, b);
      if (faces.length !== 1 || mesh.materialByTriangle[faces[0]] !== M.Helmet)
        return;
    }
    const a = points[i],
      b = points[j],
      c = points[k];
    const line = new Line3(a, b);
    const t = line.closestPointToPointParameter(c, false);
    const largest = Math.max(...c.toArray().map(Math.abs));
    const tolerance = 2 ** (Math.floor(Math.log2(largest)) - 23);
    if (
      !(t > 0 && t < 1 && line.at(t, new Vector3()).distanceTo(c) <= tolerance)
    )
      return;
    split.record(a.toArray(), b.toArray(), c.toArray());
    const body = surfaces.map((s) =>
      s.group === mesh.group && s.material === M.Helmet ? split.stitch(s) : s,
    );
    const next = stripMesh(body, mesh.group);
    const part = witnessedShell(next, {
      ...shellWitness(shell),
      triangles: shell.triangles.length + 1,
    });
    if (part && next.indices.length === mesh.indices.length + 3)
      return { mesh: next, surfaces: body, shell: part };
  }
}

export function trimChinSleeve(
  strip: IStripResult,
  optic: IHeadOptic,
): ReturnType<typeof trimLaserSleeve> {
  const { group, frame, width, height } = optic;
  const { eye } = galleryEyes(strip.surfaces, group);
  const [x, , z] = frame.origin;
  if (!eye.has || z + height / 2 >= eye.lo[2]) return;
  const mesh = stripMesh(strip.surfaces, group);
  const { shell: id } = frontFace(mesh, undefined, x, z, 1);
  if (id === undefined) return;
  const sleeve = mesh.shells[id];
  const contacts = new ShellContacts(mesh).neighbors(id);
  const glass = (s: Shell) =>
    s.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye);
  if (
    contacts.length !== 1 ||
    !glass(sleeve) ||
    !glass(mesh.shells[contacts[0]])
  )
    return;
  // Leave a thin collar proud of the backing instead of a coplanar cap.
  // Its center must still be the first surface hit by the replacement.
  const reach = optic.reach - width * 0.0001;
  if (reach <= 0) return;
  const forward = new Vector3(...frame.forward);
  const zero = new Vector3(...frame.origin).dot(forward) - reach;
  const depth = (p: Vector3) => p.dot(forward) - zero;
  const cut = divideCollarEdge(mesh, strip.surfaces, sleeve, depth);
  if (!cut) return;
  const view = cut.mesh;
  const protectedFaces = new Set(view.protectedFaces);
  const p = new Vector3();
  for (const t of cut.shell.triangles) {
    const material = view.materialByTriangle[t];
    for (let j = 0; j < 3; j++) {
      p.fromArray(view.positions, 3 * view.indices[3 * t + j]);
      if (depth(p) <= 0) continue;
      if (material !== M.Helmet || p.z >= eye.lo[2] || p.y <= eye.hi[1]) return;
      protectedFaces.delete(t);
    }
  }
  return trimLaserSleeve(
    { ...view, protectedFaces },
    cut.surfaces,
    L.HEAD,
    cut.shell,
    { frame, width, height, reach },
  );
}
