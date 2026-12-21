/**
 * A shoulder shroud and an inset liner can share the same blind wells.
 * Trace both outer seams before removing the joined tube walls.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  loopArea,
  traceLoops,
} from '@/components/gameplay/miniatureHierarchy/planarClip';

import type { IWellGraph, IWellPlane, IWellPatch } from './stripWellsPatch';

import { crosses } from '../mounts/checks';
import { panelLoops, panelTopology } from './chestWells';
import { weldedOutline } from './launcherOutline';
import { shellTree } from './stripShellGeometry';
import { patchSurface } from './stripWellsPatch';
import { supportingPoint } from './stripWellsSupport';

type Face = readonly [number, number, number];

function edges(loop: readonly number[]) {
  return loop.map((a, i) => [a, loop[(i + 1) % loop.length]] as const);
}

/** A shared tube can have four triangles along an interior edge. Only
 * edges with an opposite face on the retained casing require a new cap.
 * Reject an open seam, a third surround or a branched retained edge. */
function plateEdges(
  data: IWellGraph,
  web: ReadonlySet<number>,
  rim: readonly number[],
  depth: (v: number) => number,
  limit: number,
) {
  const { mesh, points } = data;
  const topology = panelTopology(data);
  const { corners, at } = topology;
  const border = new Map(edges(rim));
  const drops = new Set(web);
  for (const t of drops) {
    if (mesh.protectedFaces.has(t)) return;
    for (const [a, b] of topology.edges(t)) {
      if (border.get(a) === b) continue;
      for (const f of at(a, b))
        if (corners(f).every((v) => depth(v) < limit)) drops.add(f);
    }
  }
  const support = new Set<number>();
  const boundary = topology.border(drops);
  const attached = [];
  const outer = new Set<number>();
  for (const [a, b] of boundary) {
    const kept = at(a, b).filter((f) => !drops.has(f));
    if (!kept.length) continue;
    const [f] = kept;
    if (
      kept.length !== 1 ||
      mesh.protectedFaces.has(f) ||
      !topology.edges(f).some(([u, v]) => u === b && v === a)
    )
      return;
    support.add(f);
    if (border.get(a) === b) outer.add(a);
    else attached.push([a, b] as const);
  }
  if (outer.size !== rim.length) return;
  const uv = (v: number): [number, number] => [points[v].x, points[v].z];
  const loops = traceLoops(attached, uv);
  const [liner] = loops;
  if (
    loops.length !== 1 ||
    liner.length !== attached.length ||
    new Set(liner).size !== liner.length ||
    liner.some((v) => border.has(v))
  )
    return;
  const area = loopArea(liner, uv) / loopArea(rim, uv);
  if (area < 0.75 || area > 1) return;
  const gap = Math.min(...liner.map(depth));
  if (
    gap < limit / 8 ||
    gap > limit / 2 ||
    liner.some((v) => depth(v) > 3 * gap)
  )
    return;
  return { drops, support, liner, gap };
}

export function towerPlate(
  data: IWellGraph,
  plane: IWellPlane,
  height: number,
  count: number,
):
  | (Pick<IWellPatch, 'removed' | 'support' | 'patch' | 'center'> &
      Required<Pick<IWellPatch, 'face' | 'reach'>>)
  | undefined {
  const { mesh } = data;
  const { shell, normal, d } = plane;
  const part = mesh.shells[shell];
  const tolerance = height * 0.000013;
  const depth = (v: number) => d - normal.dot(data.points[v]);
  const web = new Set<number>();
  for (const t of part.triangles) {
    const ds = [0, 1, 2].map((j) => depth(mesh.indices[3 * t + j]));
    if (Math.min(...ds) < -tolerance) return;
    if (Math.max(...ds) < tolerance) web.add(t);
  }
  const [rim, ...holes] = panelLoops(data, web);
  if (!rim || holes.length !== count) return;
  const points = data.points.slice();
  const bounds = new Box3().setFromPoints(rim.map((v) => points[v]));
  const pivot = bounds.getCenter(new Vector3());
  const face = weldedOutline(
    points,
    rim,
    holes.map((h) => h.slice().reverse()),
    pivot,
    normal,
    height,
  );
  if (!face?.wells) return;
  const limit = Math.min(face.width, face.height) / 4;
  const measured = plateEdges(data, web, rim, depth, limit);
  if (!measured) return;
  const { liner, gap, drops, support } = measured;
  // Recess the front seat halfway to the actual liner. A narrow bevel
  // preserves the casing vertices, including paint splits at the lip.
  const reach = gap / 2;
  const floor = points.push(pivot.clone().addScaledVector(normal, -reach)) - 1;
  const inset = new Map(
    rim.map((v) => [
      v,
      points.push(
        points[v].clone().lerp(pivot, 0.06).addScaledVector(normal, -reach),
      ) - 1,
    ]),
  );
  const caps: Face[] = [];
  for (const [a, b] of edges(rim)) {
    const x = inset.get(a)!,
      y = inset.get(b)!;
    caps.push([a, b, y], [a, y, x], [x, y, floor]);
  }
  const graph = { ...data, points };
  const mouths = face.wells.map((w) => ({
    mouth: new Vector3(...applyFrame(face.frame, [w.x, -reach, w.z])),
    depth: reach,
  }));
  const seat = { ...plane, d: d - reach };
  const center = supportingPoint(
    graph,
    seat,
    mouths,
    bounds,
    1,
    drops,
    caps,
    support,
  );
  if (!center) return;
  const back = points.push(pivot.clone().addScaledVector(normal, -gap)) - 1;
  for (const [a, b] of edges(liner)) caps.push([a, b, back]);
  // Decimated shroud corners can already intersect the inner casting.
  // Allow only those same unpainted contacts on the hidden liner. The
  // front seat above was checked against every retained triangle.
  const behind = [...drops].filter((t) =>
    [0, 1, 2].every((j) => depth(mesh.indices[3 * t + j]) >= gap - tolerance),
  );
  if (!behind.length) return;
  const old = shellTree(mesh, shell, behind);
  const prior = new Set(drops);
  for (const t of part.triangles) {
    if (
      !drops.has(t) &&
      !mesh.protectedFaces.has(t) &&
      [0, 1, 2].some((j) => depth(mesh.indices[3 * t + j]) < gap - tolerance) &&
      crosses(shellTree(mesh, shell, [t]), old)
    )
      prior.add(t);
  }
  if (!supportingPoint(graph, seat, mouths, bounds, 1, prior, caps, support))
    return;
  const removed = [...drops];
  const patch = patchSurface(graph, mesh.materialByTriangle[removed[0]], caps);
  return { removed, support: [...support], patch, center, face, reach };
}
