/**
 * Separate arms from legs at the waist and close each cut contour.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { ShapeUtils, Vector2 } from 'three';

import type { Vec3 } from '@/components/gameplay/tabletop/mechKitParts';

import type { IModelTreatment } from './convert';

export function connectedVertices(
  count: number,
  indices: Uint32Array,
  include?: (index: number) => boolean,
): (index: number) => number {
  const parent = new Uint32Array(count);
  for (let i = 0; i < count; i++) parent[i] = i;
  function root(i: number): number {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  }
  for (let i = 0; i < indices.length; i += 3) {
    if (!include) {
      // The third side joins nothing that these two leave apart.
      parent[root(indices[i])] = root(indices[i + 1]);
      parent[root(indices[i + 1])] = root(indices[i + 2]);
      continue;
    }
    for (let j = 0; j < 3; j++) {
      const a = indices[i + j],
        b = indices[i + ((j + 1) % 3)];
      if (include(a) && include(b)) parent[root(a)] = root(b);
    }
  }
  return root;
}
/** A hand can be inside the hip line while its elbow is outside. Test a
 * connected part below the bearing as a whole, never individual facets. */
export function hangingArms(
  verts: readonly Vec3[],
  indices: Uint32Array,
  { waist, arms, armForward, reachingArms }: IModelTreatment,
): Uint8Array {
  const marked = new Uint8Array(verts.length);
  if (!arms && !reachingArms) return marked;
  const root = connectedVertices(
    verts.length,
    indices,
    (i) => verts[i][2] < waist,
  );
  const low = new Float32Array(verts.length).fill(waist);
  const near = new Float32Array(verts.length).fill(Infinity);
  const far = new Float32Array(verts.length);
  const front =
    armForward === undefined && !reachingArms
      ? undefined
      : new Float32Array(verts.length).fill(-Infinity);
  function include(id: number, x: number) {
    near[id] = Math.min(near[id], Math.abs(x));
    far[id] = Math.max(far[id], Math.abs(x));
  }
  for (let i = 0; i < indices.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      const index = indices[i + j];
      const a = verts[index];
      if (a[2] >= waist) continue;
      const id = root(index);
      low[id] = Math.min(low[id], a[2]);
      include(id, a[0]);
      if (front) front[id] = Math.max(front[id], a[1]);
      // Count the joint itself, even if a low-poly elbow has no vertex on the cut.
      for (const k of [1, 2]) {
        const b = verts[indices[i + ((j + k) % 3)]];
        if (b[2] >= waist)
          include(id, a[0] + ((b[0] - a[0]) * (waist - a[2])) / (b[2] - a[2]));
      }
    }
  }
  for (let i = 0; i < verts.length; i++) {
    const id = root(i);
    if (verts[i][2] >= waist) continue;
    const outboard =
      arms &&
      low[id] >= arms[1] &&
      (armForward === undefined || front![id] > armForward) &&
      (near[id] + far[id]) / 2 > arms[0];
    const forward =
      reachingArms &&
      low[id] >= reachingArms[1] &&
      front![id] > reachingArms[0];
    if (outboard || forward) marked[i] = 1;
  }
  return marked;
}

export interface IContourPoint {
  readonly id: number;
  readonly point: Vec3;
}
type Edge = readonly [IContourPoint, IContourPoint];

/** Each edge crossing has one vertex ID shared by adjacent triangles.
 * Trace each closed contour separately. Open seams in a print are left
 * open instead of bridging unrelated shells, fingers or empty space. */
export function capContours(
  edges: readonly Edge[],
  emit: (a: Vec3, b: Vec3, c: Vec3) => void,
): void {
  const byId = new Map<number, number[]>();
  for (const [i, edge] of edges.entries())
    for (const { id } of edge) {
      const list = byId.get(id) ?? [];
      list.push(i);
      byId.set(id, list);
    }
  const seen = new Uint8Array(edges.length);
  for (let i = 0; i < edges.length; i++) {
    if (seen[i]) continue;
    seen[i] = 1;
    const first = edges[i][0];
    let point = edges[i][1];
    const loop = [first.point];
    while (point.id !== first.id) {
      loop.push(point.point);
      const next = byId.get(point.id)?.find((k) => !seen[k]);
      if (next === undefined) break;
      seen[next] = 1;
      const [a, b] = edges[next];
      point = point.id === a.id ? b : a;
    }
    if (loop.length < 3 || point.id !== first.id) continue;
    const outline = loop.map(([x, y]) => new Vector2(x, y));
    for (const [i, j, k] of ShapeUtils.triangulateShape(outline, [])) {
      const a = loop[i],
        b = loop[j],
        c = loop[k];
      const area =
        (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      if (Math.abs(area) > 1e-8) emit(a, area > 0 ? b : c, area > 0 ? c : b);
    }
  }
}
