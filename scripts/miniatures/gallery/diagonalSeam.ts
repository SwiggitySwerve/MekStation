/**
 * Restore the single outer seam of a raised, cast-in missile bank. A
 * generic plane trim would leave half of each staggered nose visible.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { BufferAttribute, BufferGeometry, Ray, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import {
  capLoops2D,
  liveEdges,
  loopArea,
  traceLoops,
} from '@/components/gameplay/miniatureHierarchy/planarClip';

import type { IDiagonalGrid } from './diagonalBank';
import type { IWellGraph } from './stripWellsPatch';
import type { IRemoval, IStripResult } from './types';

import { coversCircle, firstHit } from './barrelSections';
import { frontFace } from './stripCandidates';
import { StripEdits, stripMesh } from './stripMesh';

/** The board loses most flat cap facets. Require a front-facing hit at
 * every center and enough surviving corners to surround each one. */
function confirmCaps(
  { points, mesh }: IWellGraph,
  { tips, radius }: IDiagonalGrid,
) {
  let shell: number | undefined;
  for (const tip of tips) {
    const { x, y, z } = tip;
    const hit = frontFace(mesh, undefined, x, z, 1);
    if (
      hit.shell === undefined ||
      hit.triangle === undefined ||
      mesh.protectedFaces.has(hit.triangle) ||
      (shell !== undefined && shell !== hit.shell) ||
      Math.abs(hit.depth - y) > radius / 6
    )
      return;
    shell = hit.shell;
    const angles: number[] = [];
    for (const p of points) {
      if (Math.abs(p.y - y) > radius / 4) continue;
      const dx = p.x - x,
        dz = p.z - z;
      if (Math.abs(Math.hypot(dx, dz) - radius) < radius / 4)
        angles.push(Math.atan2(dz, dx));
    }
    if (angles.length < 4 || !coversCircle(angles, 0.7 * Math.PI)) return;
  }
  return shell;
}

type TriangleIds = readonly [number, number, number];

/** Interior faces can overlap where a sleeve meets its casting. Every
 * internal directed edge must cancel exactly. Every boundary edge must
 * meet precisely one retained triangle with the opposite winding. */
function seam(data: IWellGraph, grid: IDiagonalGrid, shell: number) {
  const { mesh, points, incident } = data;
  const { normal, center, row, radius, pitch, tips } = grid;
  const up = new Vector3(-row.z, 0, row.x);
  const local = points.map((p) => p.clone().sub(center));
  const depth = (i: number) => normal.dot(local[i]);
  const inPanel = (i: number) =>
    Math.abs(row.dot(local[i])) < 2.5 * pitch &&
    Math.abs(up.dot(local[i])) < 1.5 * pitch &&
    depth(i) >= -3.6 * radius &&
    depth(i) < 1.5 * radius;
  const near = new Set<number>();
  for (const [i, p] of points.entries()) {
    if (
      !inPanel(i) ||
      !tips.some((t) => Math.hypot(t.x - p.x, t.z - p.z) < 1.45 * radius)
    )
      continue;
    for (const t of incident[i]) near.add(t);
  }
  const removed: number[] = [];
  const edges: [number, number][] = [];
  const corner = (t: number, j: number) => mesh.indices[t * 3 + (j % 3)];
  for (const t of near) {
    const ids = [corner(t, 0), corner(t, 1), corner(t, 2)];
    if (!ids.every(inPanel)) continue;
    if (mesh.shellByTriangle[t] !== shell || mesh.protectedFaces.has(t)) return;
    removed.push(t);
    for (const j of [0, 1, 2]) edges.push([ids[j], ids[(j + 1) % 3]]);
  }
  const set = new Set(removed);
  const boundary = liveEdges(edges, { preserveMultiplicity: true }).edges;
  const support: number[] = [];
  for (const [a, b] of boundary) {
    const neighbors = incident[a].filter((f) =>
      [0, 1, 2].some((j) => corner(f, j) === b),
    );
    const face = neighbors.find((f) => !set.has(f));
    if (
      neighbors.length !== 2 ||
      face === undefined ||
      mesh.protectedFaces.has(face) ||
      ![0, 1, 2].some(
        (j) => corner(face, j) === b && corner(face, j + 1) === a,
      ) ||
      depth(a) > -radius / 2
    )
      return;
    support.push(face);
  }
  const uv = (v: number) => [points[v].x, -points[v].z] as const;
  const loops = traceLoops(boundary, uv);
  if (
    loops.length !== 1 ||
    loops[0].length !== boundary.length ||
    loopArea(loops[0], uv) <= 0
  )
    return;
  return { removed, support, rim: loops[0], uv };
}

/** Try each start vertex of the existing ear clipper. Prefer the least
 * folded closure with a shallow, physically supported seat at both roots. */
function closeSeam(
  data: IWellGraph,
  grid: IDiagonalGrid,
  edge: NonNullable<ReturnType<typeof seam>>,
) {
  const { points } = data;
  const { rim, uv } = edge;
  const normal = grid.normal.clone().normalize();
  const rays = grid.faces.map(
    (f) => new Ray(new Vector3(...f.frame.origin), new Vector3(0, -1, 0)),
  );
  let best: readonly TriangleIds[] | undefined;
  let quality = 0.5;
  for (let i = 0; i < rim.length; i++) {
    const caps = capLoops2D([[...rim.slice(i), ...rim.slice(0, i)]], uv);
    if (caps.length !== rim.length - 2) continue;
    const triangles = caps.map(
      ([a, b, c]) => [points[a], points[b], points[c]] as const,
    );
    const score = Math.min(
      ...triangles.map(([a, b, c]) =>
        b.clone().sub(a).cross(c.clone().sub(a)).normalize().dot(normal),
      ),
    );
    if (score <= quality) continue;
    const depths = rays.map((ray) => firstHit(ray, triangles));
    if (depths.some((d) => d < grid.radius / 2 || d > grid.radius * 1.5))
      continue;
    quality = score;
    best = caps;
  }
  return best;
}

/** Give only this new panel shared, area-weighted normals. The retained
 * paint islands keep their original lighting at the boundary. */
function castPanel(
  { points, mesh }: IWellGraph,
  { rim, support }: NonNullable<ReturnType<typeof seam>>,
  caps: readonly TriangleIds[],
): IMiniatureSurface {
  const index = new Map(rim.map((v, i) => [v, i]));
  const positions = Float32Array.from(rim.flatMap((v) => points[v].toArray()));
  const indices = Uint32Array.from(caps.flat(), (v) => index.get(v)!);
  const panel = new BufferGeometry()
    .setAttribute('position', new BufferAttribute(positions, 3))
    .setIndex(new BufferAttribute(indices, 1));
  panel.computeVertexNormals();
  return {
    group: mesh.group,
    material: mesh.materialByTriangle[support[0]],
    positions,
    indices,
    normals: Float32Array.from(panel.getAttribute('normal').array),
  };
}

export function peelDiagonalBank(
  surfaces: readonly IMiniatureSurface[],
  data: IWellGraph,
  grid: IDiagonalGrid,
  location: MechLocation,
): Pick<IStripResult, 'surfaces' | 'removals'> | undefined {
  const shell = confirmCaps(data, grid);
  if (shell === undefined) return;
  // An isolated arm pod cannot supply a torso target. The bank sits
  // above the waist on the central shell with a separate arm outboard.
  const carrier = data.mesh.shells[shell];
  const side = Math.sign(grid.center.x);
  const outside = Math.max(...grid.tips.map((t) => side * t.x)) + grid.radius;
  if (
    carrier.lo[0] >= 0 ||
    carrier.hi[0] <= 0 ||
    !data.mesh.shells.some(
      (arm) =>
        side * (side > 0 ? arm.lo[0] : arm.hi[0]) > outside &&
        arm.lo[2] < grid.center.z &&
        arm.hi[2] > grid.center.z &&
        arm.lo[1] < grid.center.y &&
        arm.hi[1] > grid.center.y,
    )
  )
    return;
  const edge = seam(data, grid, shell);
  if (!edge) return;
  const caps = closeSeam(data, grid, edge);
  if (!caps) return;
  const { mesh, points } = data;
  const edits = new StripEdits(mesh);
  if (
    !edits.closeWells(edge.removed, castPanel(data, edge, caps), edge.support)
  )
    return;
  const body = edits.apply(surfaces);
  const bare = stripMesh(body, mesh.group);
  // Every nose must disappear and expose the new shallow backing.
  for (const { x, y, z } of grid.tips) {
    const gap = y - frontFace(bare, undefined, x, z, 1).depth;
    if (gap < grid.radius / 2 || gap > grid.radius * 4) return;
  }
  // Count each face of the common backing exactly once. Its centroid
  // belongs to the closer of the two measured half-banks.
  const centers = grid.faces.map((f) => new Vector3(...f.frame.origin));
  const count = (triangles: readonly TriangleIds[]) => {
    const counts = [0, 0];
    for (const [a, b, c] of triangles) {
      const p = points[a].clone().add(points[b]).add(points[c]).divideScalar(3);
      const second =
        p.distanceToSquared(centers[0]) > p.distanceToSquared(centers[1]);
      counts[second ? 1 : 0]++;
    }
    return counts;
  };
  const dropped = count(
    edge.removed.map((f) => [
      mesh.indices[f * 3],
      mesh.indices[f * 3 + 1],
      mesh.indices[f * 3 + 2],
    ]),
  );
  const added = count(caps);
  const removals: IRemoval[] = [];
  for (const [i, face] of grid.faces.entries()) {
    const [x, y, z] = face.frame.origin;
    const hit = frontFace(bare, undefined, x, z, 1);
    if (
      !Number.isFinite(hit.depth) ||
      y - hit.depth < grid.radius / 2 ||
      y - hit.depth > 1.5 * grid.radius ||
      !dropped[i] ||
      !added[i]
    )
      return;
    removals.push({
      location,
      rear: false,
      kind: 'trim',
      center: [x, hit.depth, z],
      face,
      openings: 4,
      width: face.width,
      height: face.height,
      reach: y - face.ramp!.bend * face.ramp!.grade - hit.depth,
      removedTriangles: dropped[i],
      capTriangles: added[i],
    });
  }
  return { surfaces: body, removals };
}
