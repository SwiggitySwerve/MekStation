/**
 * Restore only the original perimeter of a blind hole. Preserve every
 * shared vertex and reject open, branching, protected or inverted seams.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type { MechPartMaterial } from '@/components/gameplay/tabletop/mechKitParts';

import { capLoops2D } from '@/components/gameplay/miniatureHierarchy/planarClip';

import type { ITrimResult } from '../mounts/trimTypes';
import type { ICappedRack } from './cappedRack';
import type { ILauncherOutline } from './launcherOutline';
import type { IStripMesh } from './stripMesh';

import { supportingPoint } from './stripWellsSupport';

export interface IWellGraph {
  readonly mesh: IStripMesh;
  readonly points: readonly Vector3[];
  readonly incident: readonly (readonly number[])[];
}
export interface IWellPlane {
  readonly normal: Vector3;
  readonly shell: number;
  d: number;
}
export interface IWell {
  readonly faces: ReadonlySet<number>;
  readonly vertices: ReadonlySet<number>;
  readonly mouth: Vector3;
  readonly depth: number;
  readonly area: number;
  readonly rim: readonly number[];
}
export interface IWellPatch {
  readonly cappedRack?: ICappedRack;
  readonly trim?: ITrimResult;
  readonly face?: ILauncherOutline;
  readonly reach?: number;
  readonly patch: IMiniatureSurface;
  readonly removed: readonly number[];
  readonly support: readonly number[];
  readonly center: FrameVec3;
  readonly width: number;
  readonly height: number;
}

export function along(
  { mesh, incident }: IWellGraph,
  a: number,
  b: number,
): number[] {
  return incident[a].filter(
    (f) =>
      mesh.indices[f * 3] === b ||
      mesh.indices[f * 3 + 1] === b ||
      mesh.indices[f * 3 + 2] === b,
  );
}

/** Every edited edge must have exactly two opposite incident faces. The
 * resulting boundary has a single incoming and outgoing edge per vertex. */
export function diskRim(
  data: IWellGraph,
  plane: IWellPlane,
  faces: ReadonlySet<number>,
  tolerance: number,
  support?: Set<number>,
): number[] | undefined {
  const { mesh, points } = data,
    { indices: idx } = mesh;
  const next = new Map<number, number>();
  const vertices = new Set<number>();
  for (const f of faces) {
    if (mesh.protectedFaces.has(f) || mesh.shellByTriangle[f] !== plane.shell)
      return;
    for (let j = 0; j < 3; j++) {
      const a = idx[3 * f + j],
        b = idx[3 * f + ((j + 1) % 3)];
      vertices.add(a);
      const pair = along(data, a, b);
      if (a === b || pair.length !== 2) return;
      const other = pair[0] === f ? pair[1] : pair[0];
      const i = idx[3 * other] === b ? 0 : idx[3 * other + 1] === b ? 1 : 2;
      if (
        idx[3 * other + ((i + 1) % 3)] !== a ||
        mesh.protectedFaces.has(other)
      )
        return;
      if (faces.has(other)) continue;
      if (
        next.has(a) ||
        Math.abs(plane.normal.dot(points[a]) - plane.d) > tolerance
      )
        return;
      next.set(a, b);
      support?.add(other);
    }
  }
  // Euler characteristic of a triangulated disk with no interior cuts.
  if (next.size < 3 || faces.size !== 2 * vertices.size - next.size - 2) return;
  const start = next.keys().next().value;
  if (start === undefined) return;
  const rim: number[] = [];
  let v: number | undefined = start;
  while (v !== undefined && next.has(v)) {
    rim.push(v);
    const prev: number = v;
    v = next.get(prev);
    next.delete(prev);
  }
  if (!next.size && v === start) return rim;
}

export function wellDepthFits(depth: number, radius: number): boolean {
  return depth >= radius * 0.28 && depth <= radius * 4;
}

export function traceRim(
  data: IWellGraph,
  plane: IWellPlane,
  well: Omit<IWell, 'rim' | 'area'>,
): Pick<IWell, 'rim' | 'area'> | undefined {
  const { points } = data,
    { faces, vertices, depth, mouth } = well;
  if (vertices.size < 2) return;
  const rim = diskRim(data, plane, faces, depth * 0.2);
  if (!rim || faces.size !== 2 * vertices.size + rim.length - 2) return;
  const radius = Math.max(...rim.map((v) => points[v].distanceTo(mouth)));
  if (!wellDepthFits(depth, radius)) return;
  // A vent groove can be just as deep as a tube. Measure circularity in
  // the lip plane and allow for the coarser board mesh's angular outline.
  let area = 0,
    perimeter = 0;
  for (let i = 0; i < rim.length; i++) {
    const a = points[rim[i]],
      b = points[rim[(i + 1) % rim.length]];
    area +=
      a.clone().sub(mouth).cross(b.clone().sub(mouth)).dot(plane.normal) / 2;
    perimeter += a.distanceTo(b);
  }
  if (4 * Math.PI * area < 0.4 * perimeter ** 2) return;
  return { rim, area };
}

type Face = readonly [number, number, number];

/** Use the existing simple-polygon triangulator. A different start vertex
 * can avoid nearly collinear ears left by the board mesh's simplification. */
function fill(data: IWellGraph, plane: IWellPlane, well: IWell) {
  const { points } = data,
    { rim } = well;
  const uv = (i: number): [number, number] => [
    points[i].x,
    -Math.sign(plane.normal.y) * points[i].z,
  ];
  const next = new Map(rim.map((v, i) => [v, rim[(i + 1) % rim.length]]));
  for (let i = 0; i < Math.min(8, rim.length); i++) {
    const triangles = capLoops2D([[...rim.slice(i), ...rim.slice(0, i)]], uv);
    if (triangles.length !== rim.length - 2) continue;
    if (
      triangles.every((t) => {
        const [a, b, c] = t.map((j) => points[j]);
        const cross = b.clone().sub(a).cross(c.clone().sub(a));
        if (
          cross.length() < well.depth ** 2 * 0.00001 ||
          cross.normalize().dot(plane.normal) < 0.85
        )
          return false;
        return t.every((v, k) => {
          const q = t[(k + 1) % 3];
          return next.get(v) === q || along(data, v, q).length === 0;
        });
      })
    )
      return triangles;
  }
}

export const COVERED_WELL_RISE = 0.05;

/** A simplified web can cross the interior of a flat disk. For a covered
 * recess only, try a shallow crown inside the replacement lip. Each face
 * must point outwards and still pass the complete intersection check. */
function crown(
  data: IWellGraph,
  plane: IWellPlane,
  well: IWell,
  points: Vector3[],
): Face[] | undefined {
  const rim = diskRim(data, plane, well.faces, well.depth * 0.001);
  if (!rim) return;
  const center = rim
    .reduce((sum, i) => sum.add(points[i]), new Vector3())
    .multiplyScalar(1 / rim.length)
    .addScaledVector(plane.normal, well.depth * COVERED_WELL_RISE);
  const tip = points.push(center) - 1;
  const triangles: Face[] = [];
  for (const [i, a] of rim.entries()) {
    const b = rim[(i + 1) % rim.length];
    const n = points[a]
      .clone()
      .sub(center)
      .cross(points[b].clone().sub(center));
    if (
      n.length() < well.depth ** 2 * 0.00001 ||
      n.normalize().dot(plane.normal) < 0.99
    )
      return;
    triangles.push([a, b, tip]);
  }
  return triangles;
}

export function closePlate(
  data: IWellGraph,
  plane: IWellPlane,
  wells: readonly IWell[],
  bounds: Box3,
  sign: number,
  covered = false,
): IWellPatch | undefined {
  const { mesh } = data;
  const points = covered ? data.points.slice() : undefined;
  const drops = new Set<number>(),
    support = new Set<number>();
  const caps: Face[] = [];
  for (const w of wells) {
    const triangles = points
      ? crown(data, plane, w, points)
      : fill(data, plane, w);
    if (!triangles) return;
    caps.push(...triangles);
    for (const f of w.faces) {
      if (drops.has(f)) return;
      drops.add(f);
    }
  }
  const colors = new Map<MechPartMaterial, number>();
  for (const { rim } of wells)
    for (let i = 0; i < rim.length; i++) {
      for (const f of along(data, rim[i], rim[(i + 1) % rim.length])) {
        if (drops.has(f)) continue;
        support.add(f);
        const color = mesh.materialByTriangle[f];
        colors.set(color, (colors.get(color) ?? 0) + 1);
      }
    }
  const material = [...colors].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (!material) return;
  const graph = points ? { ...data, points } : data;
  const center = supportingPoint(
    graph,
    plane,
    wells,
    bounds,
    sign,
    drops,
    caps,
    support,
  );
  if (!center) return;
  return {
    removed: [...drops],
    support: [...support],
    center,
    width: bounds.max.x - bounds.min.x,
    height: bounds.max.z - bounds.min.z,
    patch: patchSurface(graph, material, caps),
  };
}

export function patchSurface(
  { mesh, points }: IWellGraph,
  material: MechPartMaterial,
  caps: readonly Face[],
): IMiniatureSurface {
  const positions: number[] = [],
    normals: number[] = [],
    indices: number[] = [];
  for (const t of caps) {
    const [a, b, c] = t.map((v) => points[v]);
    const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    for (const v of t) {
      indices.push(indices.length);
      positions.push(...points[v].toArray());
      normals.push(...n.toArray());
    }
  }
  return {
    group: mesh.group,
    material,
    positions: Float32Array.from(positions),
    normals: Float32Array.from(normals),
    indices: Uint32Array.from(indices),
  };
}
