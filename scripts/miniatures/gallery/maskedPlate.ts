/**
 * A partially covered launcher has more molded pockets than visible tubes.
 * Preserve the cover and its supporting web. Close only exposed recesses.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Ray, Vector3 } from 'three';

import { loopArea } from '@/components/gameplay/miniatureHierarchy/planarClip';

import type { ILauncherOutline } from './launcherOutline';
import type { IStripMesh } from './stripMesh';
import type {
  IWell,
  IWellGraph,
  IWellPlane,
  IWellPatch,
} from './stripWellsPatch';

import { barrelFaces, firstHit } from './barrelAxis';
import { panelTopology } from './chestWells';
import { launcherOutline, weldedOutline } from './launcherOutline';
import { perimeter } from './rackLip';
import { webBorder } from './slopedBankWeb';
import { launcherFace, launcherPositions } from './stripLaunchers';
import { ShellContacts } from './stripSupports';
import { basin, wellGraph } from './stripWells';
import { closePlate, wellDepthFits } from './stripWellsPatch';

type Pocket = Omit<IWell, 'rim' | 'area'>;
type Shell = IStripMesh['shells'][number];

/** Decimation can pinch a bore into a single shared edge behind an intact
 * web. Accept only a closed pocket with precisely that one attachment.
 * The two surviving web triangles must use the edge in opposite directions.
 * Remove the six interior faces without opening or recapping the web. */
function pinched(graph: IWellGraph, plane: IWellPlane, part: Pocket) {
  const { vertices, faces } = part;
  const { border, corners, at, edges } = panelTopology(graph);
  if (vertices.size !== 3 || faces.size !== 6 || border(faces).length)
    return false;
  const edge = [
    ...new Set([...faces].flatMap(corners).filter((i) => !vertices.has(i))),
  ];
  if (
    edge.length !== 2 ||
    [...vertices].some((i) => graph.incident[i].some((f) => !faces.has(f)))
  )
    return false;
  const [a, b] = edge;
  const both = at(a, b);
  const kept = both.filter((f) => !faces.has(f));
  const along = (f: number) => edges(f).some(([u, v]) => u === a && v === b);
  if (
    both.length !== 4 ||
    kept.length !== 2 ||
    along(kept[0]) === along(kept[1]) ||
    both.some((f) => graph.mesh.shellByTriangle[f] !== plane.shell)
  )
    return false;
  // The web can bevel down just beyond the shared edge. Each floor
  // corner and the bore center must still be behind these two faces.
  const web = kept.map((f) => {
    const [u, v, w] = corners(f).map((i) => graph.points[i]);
    return [u, v, w] as const;
  });
  const { normal, d } = plane;
  return [part.mouth, ...[...vertices].map((i) => graph.points[i])].every(
    (p) => {
      const origin = p
        .clone()
        .addScaledVector(normal, d - normal.dot(p) + part.depth);
      return (
        firstHit(new Ray(origin, normal.clone().negate()), web) <
        part.depth * 1.25
      );
    },
  );
}

function cover(mesh: IStripMesh, plate: Shell) {
  const contacts = new ShellContacts(mesh);
  const masks = contacts
    .neighbors(plate.id)
    .map((i) => mesh.shells[i])
    .filter(
      (s) =>
        [0, 2].every((i) => s.lo[i] > plate.lo[i] && s.hi[i] < plate.hi[i]) &&
        !s.triangles.some((f) => mesh.protectedFaces.has(f)) &&
        contacts.neighbors(s.id).length === 1,
    );
  if (masks.length === 1) return masks[0];
}

interface ICell {
  readonly mouth: Vector3;
  readonly depth: number;
  readonly covered: boolean;
  readonly well?: IWell;
}

function pockets(
  graph: IWellGraph,
  plane: IWellPlane,
  vertices: number[],
  lid: Shell | undefined,
  height: number,
) {
  const { mesh, points } = graph;
  const { normal, d } = plane,
    tolerance = height * 0.0005;
  const mask = lid && barrelFaces(mesh, { kind: 'shell', shell: lid.id }, 1);
  const seen = new Set<number>(),
    cells: ICell[] = [],
    open: IWell[] = [],
    sealed: number[] = [];
  for (const i of vertices) {
    if (seen.has(i) || points[i].dot(normal) >= d - tolerance) continue;
    const part = basin(graph, plane, i, seen, height, tolerance);
    if (!part) continue;
    const { depth, mouth, faces } = part;
    const rim = webBorder(
      graph,
      plane,
      faces,
      (j) => Math.abs(points[j].dot(normal) - d) < depth * 0.2,
    );
    if (!rim) {
      if (!lid || !pinched(graph, plane, part)) return;
      const ray = new Ray(
        mouth.clone().addScaledVector(normal, height),
        normal.clone().negate(),
      );
      if (!mask || firstHit(ray, mask) < height + tolerance) return;
      sealed.push(...faces);
      cells.push({ mouth, depth, covered: false });
      continue;
    }
    const area = loopArea(rim, (j) => [points[j].x, -points[j].z]) / normal.y;
    if (!wellDepthFits(depth, Math.sqrt(area / Math.PI))) return;
    const center = rim
      .reduce((p, j) => p.add(points[j]), new Vector3())
      .divideScalar(rim.length);
    const ray = new Ray(
      center.addScaledVector(normal, height),
      normal.clone().negate(),
    );
    const covered = !!mask && firstHit(ray, mask) < height + tolerance;
    const well = { ...part, rim, area };
    cells.push({ mouth, depth, covered, well });
    if (!covered) open.push(well);
  }
  const depths = cells.map((c) => c.depth);
  if (
    cells.length !== (lid ? 20 : 4) ||
    cells.filter((c) => c.covered).length !== (lid ? 5 : 0) ||
    Math.min(...depths) < 0.98 * Math.max(...depths)
  )
    return;
  return { cells, open, sealed };
}

interface IMaskedPlate {
  readonly cells: readonly ICell[];
  readonly normal: Vector3;
  readonly patch: IWellPatch;
  readonly clearance: number;
  readonly shield?: readonly Vector3[];
  outline(): ILauncherOutline | undefined;
}

export function maskedPlate(
  mesh: IStripMesh,
  plate: Shell,
  height: number,
  lower = false,
): IMaskedPlate | undefined {
  if (plate.triangles.some((f) => mesh.protectedFaces.has(f))) return;
  const lid = lower ? undefined : cover(mesh, plate);
  if (!lower && !lid) return;
  const lip = lower ? launcherOutline(mesh, plate.id, 1, 4) : undefined;
  if (lower && lip?.wells?.length !== 4) return;
  const normal = lip
    ? new Vector3(...lip.frame.forward)
    : launcherFace(launcherPositions(mesh, plate.id), 1)?.normal;
  if (!normal || normal.y < 0.8 || (!lower && normal.z < 0.1)) return;
  const graph = wellGraph(mesh),
    { points } = graph;
  const { corners } = panelTopology(graph);
  const vertices = [...new Set(plate.triangles.flatMap(corners))];
  const d = lip
    ? normal.dot(new Vector3(...lip.frame.origin))
    : vertices.reduce((m, i) => Math.max(m, points[i].dot(normal)), -Infinity);
  const plane = { normal, d, shell: plate.id };
  const bank = pockets(graph, plane, vertices, lid, height);
  if (!bank) return;
  const { cells, open, sealed } = bank;
  const rims = open.map((w) => w.rim),
    edge = rims.flat();
  const bounds = new Box3().setFromPoints(edge.map((i) => points[i]));
  const cap = closePlate(graph, plane, open, bounds, 1);
  if (
    !cap ||
    sealed.some((f) => cap.support.includes(f) || cap.removed.includes(f))
  )
    return;
  const patch = { ...cap, removed: [...cap.removed, ...sealed] };
  const coverPoints = (lid ?? plate).triangles
    .flatMap(corners)
    .map((i) => points[i]);
  const coverDepth = coverPoints.reduce(
    (m, point) => Math.max(m, point.dot(normal)),
    d,
  );
  const clearance = coverDepth - d + cells[0].depth / 5;
  // Follow the exposed mouths along the diagonal boundary of the shield.
  // The replacement lip clears the shield without enlarging the bank.
  const outline = () =>
    lip
      ? {
          ...lip,
          frame: {
            ...lip.frame,
            origin: new Vector3(...lip.frame.origin)
              .addScaledVector(normal, clearance)
              .toArray(),
          },
        }
      : weldedOutline(
          points,
          perimeter(points, edge, normal),
          rims,
          normal.clone().multiplyScalar(d + clearance),
          normal,
          Math.max(patch.width, patch.height),
        );
  return {
    cells,
    normal,
    patch,
    clearance,
    outline,
    shield: lid && coverPoints,
  };
}

/** Match the actual blind floors, including the one closed by simplification.
 * A visible tube in one mesh cannot match a covered tube in the other. */
export function commonMaskedLip(
  high: IMaskedPlate,
  low: IMaskedPlate,
): ILauncherOutline | undefined {
  if (
    high.normal.distanceTo(low.normal) > 0.005 ||
    high.cells.some((c) => !c.well) ||
    low.cells.filter((c) => !c.well).length !==
      (high.cells.length === 20 ? 1 : 0)
  )
    return;
  const remaining = new Set(low.cells);
  for (const cell of high.cells) {
    const radius = Math.sqrt(cell.well!.area / Math.PI);
    const matches = [...remaining].filter(
      (other) =>
        other.covered === cell.covered &&
        Math.abs(cell.depth - other.depth) < cell.depth * 0.03 &&
        other.mouth.distanceTo(cell.mouth) < radius / 2,
    );
    if (matches.length !== 1) return;
    remaining.delete(matches[0]);
  }
  if (remaining.size || !!high.shield !== !!low.shield) return;
  const lip = high.outline();
  if (!lip || !high.shield || !low.shield) return lip;
  // The coarse mesh can flatten the shield. Both layouts use the same
  // studio lip, so measure the nearest shield point in that frame.
  const front = high.normal.dot(new Vector3(...lip.frame.origin));
  const shieldClearance = [...high.shield, ...low.shield].reduce(
    (gap, p) => Math.min(gap, front - p.dot(high.normal)),
    Infinity,
  );
  if (shieldClearance > 0 && Number.isFinite(shieldClearance))
    return { ...lip, shieldClearance };
}
