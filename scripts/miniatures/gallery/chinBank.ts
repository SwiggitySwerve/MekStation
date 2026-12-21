/**
 * A curved chest plate has no single coplanar lip. Each blind bore still
 * has a flat floor, and the surrounding panel has a closed outer border.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import { loopArea } from '@/components/gameplay/miniatureHierarchy/planarClip';
import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';

import type { IProtrusion } from './stripCandidates';
import type { IStripMesh, galleryEyes } from './stripMesh';
import type { IWell, IWellGraph, IWellPatch } from './stripWellsPatch';

import { panelLoops, panelTopology } from './chestWells';
import { frontFace } from './stripCandidates';
import { basin, wellGraph } from './stripWells';
import { diskRim, wellDepthFits } from './stripWellsPatch';
import { insetSocket } from './weldedSocket';
import { oneBank } from './wellPattern';

type Eye = ReturnType<typeof galleryEyes>['eye'];

interface IBore extends IWell {
  readonly shell: number;
  readonly reversed: boolean;
}

const forward = new Vector3(0, 1, 0);

/** Use a plane between the floor and the shallowest point of the lip
 * only for the flood. The actual support depth comes from the mouth. */
function floorBores(data: IWellGraph, eye: Eye, height: number) {
  const { mesh, points, incident } = data;
  const { corners } = panelTopology(data);
  const seen = new Set<number>();
  const bores: IBore[] = [];
  const axis = (eye.lo[0] + eye.hi[0]) / 2;
  for (const [v, p] of points.entries()) {
    const gap = eye.lo[2] - p.z;
    if (
      seen.has(v) ||
      gap <= 0 ||
      gap > height * 0.18 ||
      Math.abs(p.x - axis) > height * 0.1 ||
      p.y <= 0
    )
      continue;
    if (incident[v].some((f) => corners(f).some((i) => points[i].y < p.y)))
      continue;
    const shell = mesh.shellByTriangle[incident[v][0]];
    const plane = { shell, normal: forward, d: p.y + height * 0.012 };
    const floor = basin(data, plane, v, seen, height);
    if (!floor || floor.vertices.size < 3) continue;
    const { faces, vertices } = floor;
    if ([...vertices].some((i) => Math.abs(points[i].y - p.y) > height * 0.001))
      continue;
    const [loop, extra] = panelLoops(data, faces);
    if (
      !loop ||
      extra ||
      faces.size !== 2 * vertices.size + loop.length - 2 ||
      loop.some((i) => vertices.has(i) || points[i].y - p.y > height * 0.035)
    )
      continue;
    const mouth = new Box3()
      .setFromPoints(loop.map((i) => points[i]))
      .getCenter(new Vector3());
    const depth = mouth.y - p.y;
    const radius = Math.max(...loop.map((i) => mouth.distanceTo(points[i])));
    if (!wellDepthFits(depth, radius)) continue;
    const hit = frontFace(mesh, undefined, mouth.x, mouth.z, 1);
    if (
      hit.triangle === undefined ||
      !faces.has(hit.triangle) ||
      Math.abs(hit.depth - p.y) > height * 0.001
    )
      continue;
    const area = loopArea(loop, (i) => [points[i].x, points[i].z]);
    const reversed = area > 0;
    bores.push({
      shell,
      faces,
      vertices,
      depth,
      mouth,
      area: Math.abs(area),
      reversed,
      rim: reversed ? loop.reverse() : loop,
    });
  }
  return bores;
}

function staggered(bores: readonly IBore[], depth: number) {
  if (!oneBank(bores)) return false;
  const rows = bores.map((w) => w.mouth).sort((a, b) => a.z - b.z);
  const [low, mid, high] = [rows.slice(0, 3), rows.slice(3, 7), rows.slice(7)];
  for (const row of [low, mid, high]) {
    if (row.at(-1)!.z - row[0].z > depth * 0.2) return false;
    row.sort((a, b) => a.x - b.x);
  }
  return low.every(
    (p, i) =>
      Math.abs(p.x - high[i].x) < depth * 0.2 &&
      Math.abs(p.x - (mid[i].x + mid[i + 1].x) / 2) < depth * 0.2 &&
      Math.abs(mid[i].z - (p.z + high[i].z) / 2) < depth * 0.2,
  );
}

/** A mirrored panel can be inward-wound within one closed seam. Follow
 * ordinary opposite edges only. Never cross the seam or reorient a face
 * on the retained body. The normalized indices are for diskRim only. */
function panel(data: IWellGraph, bores: readonly IBore[], depth: number) {
  const { mesh, points } = data;
  const { corners, edges, at } = panelTopology(data);
  const first = bores
    .find((w) => w.reversed)
    ?.faces.values()
    .next().value;
  if (first === undefined || bores.every((w) => w.reversed)) return;
  const box = new Box3()
    .setFromPoints(bores.flatMap((w) => w.rim.map((v) => points[v])))
    .expandByScalar(depth);
  const inside = new Set([first]);
  for (const f of inside) {
    if (
      mesh.protectedFaces.has(f) ||
      mesh.materialByTriangle[f] !== M.Armor ||
      mesh.shellByTriangle[f] !== bores[0].shell ||
      corners(f).some((v) => !box.containsPoint(points[v]))
    )
      return;
    for (const [a, b] of edges(f)) {
      const pair = at(a, b);
      if (pair.length !== 2) return;
      const other = pair[0] === f ? pair[1] : pair[0];
      const tri = corners(other);
      if (tri[(tri.indexOf(b) + 1) % 3] === a) inside.add(other);
    }
  }
  if (bores.some((w) => [...w.faces].some((f) => inside.has(f) !== w.reversed)))
    return;
  const [loop, extra] = panelLoops(data, inside);
  if (!loop || extra) return;
  const bounds = new Box3().setFromPoints(loop.map((v) => points[v]));
  const indices = mesh.indices.slice();
  for (const f of inside) {
    const i = 3 * f;
    [indices[i], indices[i + 1]] = [indices[i + 1], indices[i]];
  }
  return { inside, bounds, graph: { ...data, mesh: { ...mesh, indices } } };
}

export function chinBank(
  mesh: IStripMesh,
  height: number,
  eye: Eye,
  accepts: (piece: Pick<IProtrusion, 'lo' | 'hi'>) => boolean,
): IWellPatch | undefined {
  if (!eye.has) return;
  const data = wellGraph(mesh);
  const bores = floorBores(data, eye, height);
  if (bores.length !== 10 || bores.some((w) => w.shell !== bores[0].shell))
    return;
  const depths = bores.map((w) => w.depth);
  const reach = Math.min(...depths);
  if (reach < 0.75 * Math.max(...depths) || !staggered(bores, reach)) return;
  const bank = panel(data, bores, reach);
  if (!bank) return;
  const { inside, bounds, graph } = bank;
  const { points } = graph;
  const { corners, edges, at } = panelTopology(graph);
  const { min, max } = bounds;
  const plane = { normal: forward, d: max.y, shell: bores[0].shell };
  // Follow the actual top and bottom rails across to the other side of
  // the chin. Every border vertex must belong to one of those two rails.
  const pad = reach * 0.02;
  const half = Math.max(Math.abs(min.x), Math.abs(max.x));
  const drops = new Set(bores.flatMap((w) => [...w.faces]));
  for (const f of drops) {
    for (const [a, b] of edges(f))
      for (const t of at(a, b)) {
        if (drops.has(t) || mesh.materialByTriangle[t] !== M.Armor) continue;
        if (
          corners(t).every((v) => {
            const { x, y, z } = points[v];
            return (
              Math.abs(x) <= half + pad &&
              z >= min.z - pad &&
              z <= max.z + pad &&
              y > max.y - reach &&
              y <= max.y + pad
            );
          })
        )
          drops.add(t);
      }
  }
  if ([...inside].some((f) => !drops.has(f))) return;
  const support = new Set<number>();
  const rim = diskRim(graph, plane, drops, reach, support);
  if (
    !rim ||
    rim.some(
      (v) =>
        Math.min(Math.abs(points[v].z - min.z), Math.abs(points[v].z - max.z)) >
        pad,
    )
  )
    return;
  const span = new Box3().setFromPoints(rim.map((v) => points[v]));
  if (
    span.max.z >= eye.lo[2] ||
    !accepts({ lo: span.min.toArray(), hi: span.max.toArray() })
  )
    return;
  const center = span.getCenter(new Vector3());
  if (Math.abs(center.x) > reach * 0.2) return;
  const closed = {
    center: center.toArray(),
    width: span.max.x - span.min.x,
    height: span.max.z - span.min.z,
    patch: { material: M.Armor },
  };
  return insetSocket(graph, plane, bores, closed, 1, {
    rim,
    drops,
    support,
    reach,
  });
}
