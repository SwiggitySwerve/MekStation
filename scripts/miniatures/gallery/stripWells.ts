/**
 * A recessed rack can be welded directly into a broad armor shell. Use the
 * lip plane and the complete set of equally deep blind holes as evidence.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';

import type { IStripMesh } from './stripMesh';
import type {
  IWellGraph,
  IWellPlane,
  IWellPatch,
  IWell,
} from './stripWellsPatch';

import { chestWells } from './chestWells';
import { closePlate, traceRim } from './stripWellsPatch';
import { weldedSocket } from './weldedSocket';
import { oneBank } from './wellPattern';

interface IPlaneGroup extends IWellPlane {
  readonly faces: number[];
  area: number;
  largest: number;
}

export const LIP_TOLERANCE = 0.00006;

export function wellGraph(mesh: IStripMesh): IWellGraph {
  const points = Array.from({ length: mesh.positions.length / 3 }, (_, i) =>
    new Vector3().fromArray(mesh.positions, i * 3),
  );
  const incident = points.map((): number[] => []);
  for (let i = 0; i < mesh.indices.length; i++)
    incident[mesh.indices[i]].push(Math.floor(i / 3));
  return { mesh, points, incident };
}

/** Decimation can disconnect the flat triangles between neighboring holes.
 * Bin normals and offsets once, then check each vertex against the plane of
 * the largest actual face. Never merge planes from different shells. */
export function plates(
  { mesh, points }: IWellGraph,
  sign: number,
  height: number,
): IPlaneGroup[] {
  const groups = new Map<string, IPlaneGroup>();
  const edge = new Vector3(),
    normal = new Vector3();
  for (let i = 0; i < mesh.indices.length; i += 3) {
    const face = i / 3;
    if (mesh.protectedFaces.has(face)) continue;
    const a = points[mesh.indices[i]],
      b = points[mesh.indices[i + 1]],
      c = points[mesh.indices[i + 2]];
    normal.subVectors(b, a).cross(edge.subVectors(c, a));
    const area = normal.length() / 2;
    if (area < height * height * 0.0000007 || sign * normal.y < 1.4 * area)
      continue;
    normal.normalize();
    const d = normal.dot(a),
      shell = mesh.shellByTriangle[face];
    const key = [
      shell,
      Math.round(250 * normal.x),
      Math.round(250 * normal.y),
      Math.round(250 * normal.z),
      Math.round((1800 * d) / height),
    ].join(',');
    let g = groups.get(key);
    if (!g) {
      g = {
        shell,
        normal: normal.clone(),
        d,
        faces: [],
        area: 0,
        largest: area,
      };
      groups.set(key, g);
    }
    if (area > g.largest) {
      g.normal.copy(normal);
      g.d = d;
      g.largest = area;
    }
    g.faces.push(face);
    g.area += area;
  }
  return [...groups.values()].filter(
    (g) => g.faces.length >= 4 && g.area >= height * height * 0.00008,
  );
}

/** Walk only vertices strictly behind the lip. An outer wall leads into the
 * whole body; abandon that walk as soon as it exceeds the local tube volume.
 * A walk reaching any earlier aborted region cannot be an isolated pocket. */
export function basin(
  { mesh, points, incident }: IWellGraph,
  plane: IWellPlane,
  start: number,
  seen: Set<number>,
  height: number,
  // A coplanar web can distinguish a very short seam in a sloped well
  // wall. Ordinary recessed plates still allow for decimation at the lip.
  tolerance = height * LIP_TOLERANCE,
): Omit<IWell, 'rim' | 'area'> | undefined {
  const { normal, d } = plane;
  const vertices = new Set([start]),
    faces = new Set<number>();
  seen.add(start);
  let depth = 0;
  for (const v of vertices) {
    const p = points[v];
    depth = Math.max(depth, d - normal.dot(p));
    if (
      depth > height * 0.06 ||
      p.distanceToSquared(points[start]) > (height * 0.09) ** 2
    )
      return;
    for (const face of incident[v]) {
      faces.add(face);
      for (let k = 3 * face; k < 3 * face + 3; k++) {
        const u = mesh.indices[k];
        if (vertices.has(u) || normal.dot(points[u]) >= d - tolerance) continue;
        if (seen.has(u)) return;
        seen.add(u);
        vertices.add(u);
      }
    }
  }
  if (depth < height * 0.002) return;
  const floor = new Vector3();
  let count = 0;
  for (const v of vertices)
    if (depth + normal.dot(points[v]) - d < height * 0.0002) {
      floor.add(points[v]);
      count++;
    }
  const mouth = floor.multiplyScalar(1 / count).addScaledVector(normal, depth);
  return { vertices, faces, mouth, depth };
}

export function wellsOnPlane(
  graph: IWellGraph,
  plane: Pick<IPlaneGroup, 'normal' | 'd' | 'shell' | 'faces'>,
  height: number,
  expected: number,
  measureRim: typeof traceRim = traceRim,
): IWell[] | undefined {
  const wells = wellPockets(
    graph,
    plane,
    height,
    expected,
    height * LIP_TOLERANCE,
    measureRim,
  );
  if (!wells) return;
  const depths = wells.map((w) => w.depth);
  if (Math.min(...depths) < 0.985 * Math.max(...depths)) return;
  return oneBank(wells) ? wells : undefined;
}

/** Follow the whole web with one tolerance at the lip and inside the
 * flood. Callers still need to prove the depth and layout of the bank. */
export function wellPockets(
  graph: IWellGraph,
  plane: Pick<IPlaneGroup, 'normal' | 'd' | 'shell' | 'faces'>,
  height: number,
  expected: number,
  tolerance: number,
  measureRim: typeof traceRim = traceRim,
): IWell[] | undefined {
  const { points, mesh, incident } = graph;
  const { normal, d } = plane;
  const lip = new Set<number>();
  const onFace = (v: number) => Math.abs(normal.dot(points[v]) - d) < tolerance;
  for (const f of plane.faces) {
    const a = mesh.indices[3 * f],
      b = mesh.indices[3 * f + 1],
      c = mesh.indices[3 * f + 2];
    if (onFace(a) && onFace(b) && onFace(c)) lip.add(a).add(b).add(c);
  }
  const wells: IWell[] = [],
    seen = new Set<number>();
  for (const v of lip)
    for (const f of incident[v])
      for (let k = 3 * f; k < 3 * f + 3; k++) {
        const u = mesh.indices[k];
        if (seen.has(u) || normal.dot(points[u]) >= d - tolerance) continue;
        const pocket = basin(graph, plane, u, seen, height, tolerance);
        if (!pocket) continue;
        // Invalid or extra holes disqualify this plane. Filtering them out
        // could turn a damaged six-tube rack into a convincing four-tube rack.
        if (wells.length >= expected) return;
        const rim = measureRim(graph, plane, pocket);
        if (!rim) return;
        wells.push({ ...pocket, ...rim });
      }
  if (wells.length === expected) return wells;
}

interface IFootprint {
  readonly lo: FrameVec3;
  readonly hi: FrameVec3;
}

/** Called only for a single unresolved stock launcher. Build adjacency once
 * and perform the more expensive surface repair only for one unique plate. */
export function recessedLauncher(
  mesh: IStripMesh,
  height: number,
  sign: number,
  expected: number,
  accepts: (bounds: IFootprint) => boolean,
): IWellPatch | undefined {
  const data = wellGraph(mesh);
  let match: { plane: IPlaneGroup; wells: IWell[]; bounds: Box3 } | undefined;
  const panels = plates(data, sign, height);
  for (const plane of panels) {
    const wells = wellsOnPlane(data, plane, height, expected);
    if (!wells) continue;
    const bounds = new Box3();
    for (const w of wells)
      for (const v of w.rim) bounds.expandByPoint(data.points[v]);
    if (!accepts({ lo: bounds.min.toArray(), hi: bounds.max.toArray() }))
      continue;
    if (match) return;
    match = { plane, wells, bounds };
  }
  if (!match)
    return sign > 0
      ? chestWells(data, panels, height, expected, accepts)
      : undefined;
  const { plane, wells, bounds } = match;
  const closed = closePlate(data, plane, wells, bounds, sign);
  if (!closed) return;
  return weldedSocket(data, plane, wells, closed, sign) ?? closed;
}
