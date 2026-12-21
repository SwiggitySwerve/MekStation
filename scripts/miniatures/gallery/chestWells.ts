/**
 * A small launcher can share floor vertices with the armor behind it.
 * Follow opposite edges from each mouth instead of flooding those vertices.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Ray, Vector3 } from 'three';

import {
  applyFrame,
  type FrameVec3,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  liveEdges,
  loopArea,
  traceLoops,
} from '@/components/gameplay/miniatureHierarchy/planarClip';

import type {
  IWell,
  IWellGraph,
  IWellPatch,
  IWellPlane,
} from './stripWellsPatch';

import { weldedOutline } from './launcherOutline';
import { along, closePlate, wellDepthFits } from './stripWellsPatch';
import { insetSocket } from './weldedSocket';
import { oneBank } from './wellPattern';

type Edge = readonly [number, number];

const cycle = (ring: readonly number[]): Edge[] =>
  ring.map((v, i) => [v, ring[(i + 1) % ring.length]]);

export function panelTopology(data: IWellGraph): {
  corners: (face: number) => number[];
  edges: (face: number) => Edge[];
  at: (a: number, b: number) => number[];
  border: (
    faces: ReadonlySet<number>,
    extra?: readonly Edge[],
  ) => readonly Edge[];
} {
  const { indices } = data.mesh;
  const corners = (f: number) => [
    indices[3 * f],
    indices[3 * f + 1],
    indices[3 * f + 2],
  ];
  const edges = (f: number) => cycle(corners(f));
  const at = (a: number, b: number) => along(data, a, b);
  const border = (faces: ReadonlySet<number>, extra: readonly Edge[] = []) =>
    liveEdges([...Array.from(faces).flatMap(edges), ...extra], {
      preserveMultiplicity: true,
    }).edges;
  return { corners, edges, at, border };
}

/** Order the exterior first, then the untouched holes. Every boundary
 * edge must participate in a closed loop, including coincident layers. */
export function panelLoops(
  data: IWellGraph,
  web: ReadonlySet<number>,
): number[][] {
  const { points } = data;
  const uv = (v: number): [number, number] => [points[v].x, points[v].z];
  const edges = panelTopology(data).border(web);
  const loops = traceLoops(edges.slice().reverse(), uv).sort(
    (a, b) => loopArea(a, uv) - loopArea(b, uv),
  );
  return loops.reduce((s, l) => s + l.length, 0) === edges.length ? loops : [];
}

/** A welded floor may occur twice at the same coordinates. Only remove
 * one copy, and only when its original edges exactly close the walk.
 * A zero-area split edge wholly inside the discarded wall may disappear. */
function finishFloor(
  data: IWellGraph,
  faces: Set<number>,
  rim: readonly number[],
  tolerance: number,
): boolean {
  const { mesh } = data;
  const { at, corners, border } = panelTopology(data);
  const reverse = cycle(rim.slice().reverse());
  const remaining = border(faces, reverse);
  if (!remaining.length) return true;
  const inside = new Set(remaining.flat());
  const seen = new Set<string>();
  for (const [a, b] of remaining) {
    for (const f of at(a, b)) {
      if (faces.has(f)) continue;
      const ids = corners(f);
      if (
        !ids.every((v) => inside.has(v)) ||
        ids[(ids.indexOf(b) + 1) % 3] !== a
      )
        continue;
      if (mesh.protectedFaces.has(f)) return false;
      const key = ids.sort((x, y) => x - y).join();
      if (!seen.has(key)) faces.add(f);
      seen.add(key);
    }
  }
  return straightSplits(data, faces, border(faces, reverse), tolerance);
}

function straightSplits(
  data: IWellGraph,
  faces: ReadonlySet<number>,
  residual: readonly Edge[],
  tolerance: number,
) {
  if (!residual.length) return true;
  const { points } = data;
  const { at } = panelTopology(data);
  // A straight edge split by the color boundary can have one unsplit
  // neighbor. Require the entire residual to leave with the old hardware.
  if (residual.some(([a, b]) => at(a, b).some((f) => !faces.has(f))))
    return false;
  const loops = traceLoops(residual, (v) => [points[v].x, points[v].z]);
  return (
    loops.reduce((n, l) => n + l.length, 0) === residual.length &&
    loops.every((l) => {
      if (l.length !== 3) return false;
      const [a, b, c] = l.map((v) => points[v]);
      return b.clone().sub(a).cross(c.clone().sub(a)).length() < tolerance ** 2;
    })
  );
}

function pocket(
  data: IWellGraph,
  plane: IWellPlane,
  web: ReadonlySet<number>,
  rim: number[],
  tolerance: number,
): IWell | undefined {
  const { points, mesh } = data;
  const { normal, d, shell } = plane;
  const { at, corners, edges } = panelTopology(data);
  const mouth = new Box3()
    .setFromPoints(rim.map((v) => points[v]))
    .getCenter(new Vector3());
  mouth.addScaledVector(normal, d - normal.dot(mouth));
  const radius = Math.max(...rim.map((v) => points[v].distanceTo(mouth)));
  // weldedOutline checks circularity in the measured face plane for both
  // socket types. The projected area here only compares neighboring bores.
  const area = -loopArea(rim, (v) => [points[v].x, points[v].z]) / normal.y;
  const faces = new Set<number>();
  for (const [a, b] of cycle(rim)) {
    const pair = at(a, b);
    if (pair.length !== 2) return;
    for (const f of pair) if (!web.has(f)) faces.add(f);
  }
  const vertices = new Set<number>();
  const ray = new Ray(mouth, normal.clone().negate());
  const point = new Vector3();
  let depth = Infinity,
    deepest = 0;
  for (const f of faces) {
    if (mesh.protectedFaces.has(f) || mesh.shellByTriangle[f] !== shell) return;
    const [a, b, c] = corners(f).map((v) => points[v]);
    if (ray.intersectTriangle(a, b, c, false, point))
      depth = Math.min(depth, d - normal.dot(point));
    for (const [u, v] of edges(f)) {
      const shift = d - normal.dot(points[u]);
      deepest = Math.max(deepest, shift);
      if (
        shift < -tolerance ||
        shift > radius * 4 ||
        points[u].distanceToSquared(mouth) - shift ** 2 > (1.6 * radius) ** 2
      )
        return;
      if (shift > tolerance) vertices.add(u);
      const pair = at(u, v);
      if (pair.length === 2)
        for (const other of pair) if (!web.has(other)) faces.add(other);
    }
  }
  if (
    !wellDepthFits(depth, radius) ||
    depth < deepest * 0.7 ||
    !finishFloor(data, faces, rim, tolerance)
  )
    return;
  return { mouth, depth, faces, vertices, rim, area };
}

interface IPanel extends IWellPlane {
  readonly faces: readonly number[];
}

/** The bezel of a round cassette can curl over the disk. Leave the web
 * intact, fill just the bores, and seat the new face at the measured crest. */
function roundBezel(
  data: IWellGraph,
  plane: IPanel,
  rim: readonly number[],
  wells: readonly IWell[],
  closed: IWellPatch,
): IWellPatch | undefined {
  const { points, mesh } = data;
  const { normal, d, shell } = plane;
  const center = new Vector3(...closed.center);
  const radii = rim.map((v) => points[v].distanceTo(center));
  const radius = Math.max(...radii);
  if (Math.min(...radii) < radius * 0.95) return;
  const limit = Math.min(...wells.map((w) => w.depth));
  let reach = 0,
    sides = 0;
  for (const f of mesh.shells[shell].triangles) {
    for (let i = 0; i < 3; i++) {
      const p = points[mesh.indices[3 * f + i]];
      const rise = p.dot(normal) - d;
      if (rise < 0.1 * limit) continue;
      const offset = p.clone().sub(center).projectOnPlane(normal);
      const r = offset.length();
      if (r > 1.2 * radius) continue;
      if (mesh.protectedFaces.has(f) || r < 0.75 * radius || rise > 0.6 * limit)
        return;
      sides |= 1 << ((offset.x > 0 ? 1 : 0) + (offset.z > 0 ? 2 : 0));
      reach = Math.max(reach, rise);
    }
  }
  if (sides !== 15 || !reach) return;
  const face = weldedOutline(
    points,
    rim,
    wells.map((w) => w.rim),
    center,
    normal,
    2 * radius,
  );
  if (!face?.wells) return;
  const origin = applyFrame(face.frame, [0, reach, 0]);
  return {
    ...closed,
    reach,
    face: { ...face, frame: { ...face.frame, origin } },
  };
}

function measure(
  data: IWellGraph,
  plane: IPanel,
  height: number,
  expected: number,
  accepts: (bounds: { lo: FrameVec3; hi: FrameVec3 }) => boolean,
): IWellPatch | undefined {
  const { normal, d, shell } = plane;
  const { mesh, points } = data;
  const { corners, at } = panelTopology(data);
  const tolerance = height * 0.00013;
  const web = new Set(
    mesh.shells[shell].triangles.filter((f) =>
      corners(f).every((v) => Math.abs(normal.dot(points[v]) - d) < tolerance),
    ),
  );
  if ([...web].some((f) => mesh.protectedFaces.has(f))) return;
  const uv = (v: number): [number, number] => [points[v].x, points[v].z];
  const loops = panelLoops(data, web);
  if (loops.length < expected + 1) return;
  const [rim, ...rest] = loops;
  const holes = rest.filter((l) => Math.abs(loopArea(l, uv)) > tolerance ** 2);
  if (
    !straightSplits(
      data,
      web,
      rest.filter((l) => !holes.includes(l)).flatMap(cycle),
      tolerance,
    )
  )
    return;
  if (holes.length !== expected || holes.some((l) => loopArea(l, uv) <= 0))
    return;
  const bounds = new Box3().setFromPoints(rim.map((v) => points[v]));
  const span = bounds.getSize(new Vector3());
  if (
    Math.min(span.x, span.z) < 0.04 * height ||
    Math.max(span.x, span.z) > 0.15 * height ||
    !accepts({ lo: bounds.min.toArray(), hi: bounds.max.toArray() })
  )
    return;
  const support = new Set<number>();
  for (const [a, b] of cycle(rim)) {
    const pair = at(a, b);
    const outer = pair.filter((f) => !web.has(f));
    if (
      pair.length !== 2 ||
      outer.length !== 1 ||
      mesh.protectedFaces.has(outer[0])
    )
      return;
    const vertices = corners(outer[0]);
    if (vertices[(vertices.indexOf(b) + 1) % 3] !== a) return;
    support.add(outer[0]);
  }
  const wells: IWell[] = [];
  const drops = new Set(web);
  for (const ring of holes) {
    const w = pocket(data, plane, web, ring.reverse(), tolerance);
    if (!w) return;
    for (const f of w.faces) {
      if (drops.has(f)) return;
      drops.add(f);
    }
    wells.push(w);
  }
  const depths = wells.map((w) => w.depth);
  const min = Math.min(...depths);
  if (min < 0.8 * Math.max(...depths) || !oneBank(wells)) return;
  const closed = closePlate(data, plane, wells, bounds, 1);
  if (!closed) return;
  if (expected === 5) return roundBezel(data, plane, rim, wells, closed);
  // Only recess the face into the front quarter of the shallowest
  // tube. The shared floor and any deeper armor must stay out of the cut.
  return insetSocket(data, plane, wells, closed, 1, {
    rim,
    drops,
    support,
    reach: min / 4,
  });
}

export function chestWells(
  data: IWellGraph,
  plates: readonly IPanel[],
  height: number,
  expected: number,
  accepts: (bounds: { lo: FrameVec3; hi: FrameVec3 }) => boolean,
): IWellPatch | undefined {
  if (expected !== 5 && expected !== 6) return;
  let found: IWellPatch | undefined;
  for (const plane of plates
    .slice()
    .sort((a, b) => b.faces.length - a.faces.length)) {
    if (plane.faces.length < 4 * expected || plane.normal.y < 0.8) continue;
    const fit = measure(data, plane, height, expected, accepts);
    if (!fit) continue;
    if (found) {
      const prior = new Set(found.removed);
      if (
        prior.size !== fit.removed.length ||
        fit.removed.some((f) => !prior.has(f))
      )
        return;
      continue;
    }
    found = fit;
  }
  return found;
}
