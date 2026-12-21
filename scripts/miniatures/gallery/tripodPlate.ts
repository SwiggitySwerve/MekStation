/**
 * The shoulder casing projects past a rolled 8 + 4 + 8 deck. Preserve
 * both side braces, including the recessed transverse bar on each side.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import {
  applyFrame,
  type FrameVec3,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  capLoops2D,
  liveEdges,
  loopArea,
  traceLoops,
  type Uv2,
} from '@/components/gameplay/miniatureHierarchy/planarClip';
import { isPodProfile } from '@/components/gameplay/miniatureHierarchy/podProfile';

import type { IWellGraph, IWellPatch, IWell } from './stripWellsPatch';

import { weldedOutline, type ILauncherOutline } from './launcherOutline';
import { plateRoll } from './pods';
import { layer, perimeter } from './rackLip';
import { basin, LIP_TOLERANCE, plates, wellsOnPlane } from './stripWells';
import { closePlate, patchSurface } from './stripWellsPatch';

type Plane = ReturnType<typeof plates>[number];

export interface IShoulderDeck {
  readonly patch: IWellPatch;
  readonly face: ILauncherOutline;
  readonly reach: number;
  readonly depth: number;
  readonly roll: number;
}

function surround(graph: IWellGraph, p: Plane, height: number, depth: number) {
  const { points, mesh } = graph;
  const vertices = new Set(
    mesh.shells[p.shell].triangles.flatMap((f) =>
      [0, 1, 2].map((i) => mesh.indices[f * 3 + i]),
    ),
  );
  const lip = layer(
    [...vertices]
      .map((vertex) => ({ vertex, depth: points[vertex].y }))
      .filter((v) => v.depth > p.d + depth * 0.5 && v.depth < p.d + depth)
      .sort((a, b) => a.depth - b.depth),
    height,
  );
  if (!lip) return;
  const rim = perimeter(points, lip.vertices, p.normal);
  const roll = plateRoll(rim.map((i) => [points[i].x, points[i].z]));
  return { rim, roll, reach: lip.depth - p.d };
}

function profile(
  lip: ILauncherOutline,
  roll: number,
): ILauncherOutline | undefined {
  const c = Math.cos(roll),
    s = Math.sin(roll);
  const wells = lip.wells?.map(({ x, z, radius }) => ({
    x: x * c + z * s,
    z: z * c - x * s,
    radius,
  }));
  if (!wells || wells.length !== 20) return;
  const radius = Math.max(...wells.map((w) => w.radius));
  const mid = wells.filter((w) => Math.abs(w.z) < radius);
  if (
    mid.length !== 4 ||
    [-1, 1].some(
      (side) => wells.filter((w) => side * w.z > radius).length !== 8,
    )
  )
    return;
  // Leave one quarter radius of web outside the outermost bore. The
  // recessed middle row ends before the two projecting shoulder braces.
  const extent = (row: typeof wells) =>
    Math.max(...row.map((w) => Math.abs(w.x) + w.radius)) + radius / 4;
  const w = extent(wells),
    m = extent(mid),
    h = Math.max(...wells.map((p) => Math.abs(p.z) + p.radius)) + radius / 4;
  const z = Math.max(...mid.map((p) => Math.abs(p.z) + p.radius)) + radius / 4;
  const outline: Uv2[] = [
    [-w, -h],
    [w, -h],
    [w, -z],
    [m, -z],
    [m, z],
    [w, z],
    [w, h],
    [-w, h],
    [-w, z],
    [-m, z],
    [-m, -z],
    [-w, -z],
  ];
  const face: ILauncherOutline = {
    frame: { ...lip.frame, up: [-s, 0, c] },
    width: 2 * w,
    height: 2 * h,
    outline,
    wells,
  };
  if (isPodProfile(face)) return face;
}

export function studioDeck(
  graph: IWellGraph,
  plane: Plane,
  height: number,
): IShoulderDeck | undefined {
  const wells = wellsOnPlane(graph, plane, height, 20);
  if (!wells) return;
  const depth = wells[0].depth;
  const lip = surround(graph, plane, height, depth);
  if (!lip) return;
  const bounds = new Box3().setFromPoints(
    wells.flatMap((w) => w.rim.map((i) => graph.points[i])),
  );
  const closed = closePlate(graph, plane, wells, bounds, 1);
  if (!closed) return;
  const outside = weldedOutline(
    graph.points,
    lip.rim,
    wells.map((w) => w.rim),
    new Vector3(0, plane.d + lip.reach, 0),
    plane.normal,
    closed.width,
  );
  const face = outside && profile(outside, lip.roll);
  if (face)
    return { patch: closed, face, depth, reach: lip.reach, roll: lip.roll };
}

type Pocket = Omit<IWell, 'area' | 'rim'>;
type Triangle = readonly [number, number, number];

function boundary(triangles: readonly Triangle[]) {
  const sides = triangles.flatMap(
    ([a, b, c]) =>
      [
        [a, b],
        [b, c],
        [c, a],
      ] as const,
  );
  return liveEdges(sides, { preserveMultiplicity: true }).edges;
}

/** Simplification collapses two wells and welds some pocket rims to a
 * second wall. Refill the entire planar web only if its single perimeter
 * and all directed edge multiplicities are preserved exactly. */
function closeWeb(
  graph: IWellGraph,
  p: Plane,
  flat: number[],
  holes: Pocket[],
  center: FrameVec3,
  height: number,
): IWellPatch | undefined {
  const { mesh, points } = graph;
  const removed = [
    ...new Set([...flat, ...holes.flatMap((w) => [...w.faces])]),
  ];
  if (
    removed.some(
      (f) => mesh.protectedFaces.has(f) || mesh.shellByTriangle[f] !== p.shell,
    )
  )
    return;
  const edges = boundary(
    removed.map((f) => [
      mesh.indices[f * 3],
      mesh.indices[f * 3 + 1],
      mesh.indices[f * 3 + 2],
    ]),
  );
  const uv = (i: number): Uv2 => [points[i].x, -points[i].z];
  const loops = traceLoops(edges, uv);
  const outer = loops[0];
  if (
    loops.length !== 1 ||
    outer.length !== edges.length ||
    new Set(outer).size !== outer.length ||
    outer.some((i) => Math.abs(points[i].y - p.d) > height * LIP_TOLERANCE)
  )
    return;
  const caps = capLoops2D(loops, uv);
  if (
    caps.length !== outer.length - 2 ||
    caps.some((t) => loopArea(t, uv) <= 0)
  )
    return;
  const remaining = boundary(caps);
  if (
    edges.length !== remaining.length ||
    edges.some(([a, b]) => !remaining.some(([u, v]) => u === a && v === b))
  )
    return;
  const bounds = new Box3().setFromPoints(outer.map((i) => points[i]));
  const size = bounds.getSize(new Vector3());
  return {
    center,
    removed,
    patch: patchSurface(graph, mesh.materialByTriangle[flat[0]], caps),
    support: [],
    width: size.x,
    height: size.z,
  };
}

export function boardDeck(
  graph: IWellGraph,
  p: Plane,
  height: number,
  source: IShoulderDeck,
): IShoulderDeck | undefined {
  const { mesh, points, incident } = graph;
  const { depth, face } = source;
  const lip = surround(graph, p, height, depth);
  if (
    !lip ||
    Math.abs(lip.roll - source.roll) > 0.005 ||
    Math.abs(lip.reach - source.reach) > depth * 0.02 ||
    Math.abs(p.d - source.patch.center[1]) > depth * 0.02
  )
    return;
  const tolerance = height * LIP_TOLERANCE;
  const ids = (f: number) => [
    mesh.indices[f * 3],
    mesh.indices[f * 3 + 1],
    mesh.indices[f * 3 + 2],
  ];
  const flat = mesh.shells[p.shell].triangles.filter((f) =>
    ids(f).every((i) => Math.abs(points[i].y - p.d) < tolerance),
  );
  const holes: Pocket[] = [],
    seen = new Set<number>(),
    matched = new Set<number>();
  const centers = face.wells!.map(
    (w) => new Vector3(...applyFrame(face.frame, [w.x, -source.reach, w.z])),
  );
  for (const v of new Set(flat.flatMap(ids)))
    for (const f of incident[v])
      for (const i of ids(f)) {
        if (seen.has(i) || points[i].y >= p.d - tolerance) continue;
        const w = basin(graph, p, i, seen, height);
        if (!w) continue;
        const match = centers.findIndex(
          (c) => c.distanceTo(w.mouth) < depth * 0.63,
        );
        if (
          match < 0 ||
          matched.has(match) ||
          Math.abs(w.depth - depth) > depth * 0.02
        )
          return;
        matched.add(match);
        holes.push(w);
      }
  if (holes.length < 18 || holes.length > 20) return;
  const [x, , z] = source.patch.center;
  const patch = closeWeb(graph, p, flat, holes, [x, p.d, z], height);
  if (patch) return { ...source, patch };
}
