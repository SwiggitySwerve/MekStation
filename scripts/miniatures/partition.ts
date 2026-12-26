/** Cut across the bearing, keep hanging arms with the upper group and
 * group the resulting triangles by their team recolourable material.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
  type Vec3,
} from '@/components/gameplay/tabletop/mechKitParts';
import {
  dot,
  normalize,
  type V3,
} from '@/components/gameplay/tabletop/mechMeshGround';

import type { IModelTreatment, IVertexFinish } from './convert';
import type { IIndexedMesh } from './stl';

import { capContours, hangingArms, type IContourPoint } from './articulation';
import { createPainter, type ICorner, lerp } from './paintRegions';

/** At a right angle to the triangle, twice its area long. */
function cross(a: Vec3, b: Vec3, c: Vec3): V3 {
  const x = b[0] - a[0],
    y = b[1] - a[1],
    z = b[2] - a[2];
  const u = c[0] - a[0],
    v = c[1] - a[1],
    w = c[2] - a[2];
  return [y * w - z * v, z * u - x * w, x * v - y * u];
}
const normal = (a: Vec3, b: Vec3, c: Vec3): V3 => normalize(cross(a, b, c));
class Surface {
  private readonly ids = new Map<number, number>();
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly indices: number[] = [];
  constructor(
    readonly group: G,
    readonly material: M,
    readonly scale: number,
  ) {}
  vertex(id: number, p: Vec3, n: Vec3) {
    let index = this.ids.get(id);
    if (index === undefined) {
      index = this.ids.size;
      this.ids.set(id, index);
      this.positions.push(
        p[0] * this.scale,
        p[1] * this.scale,
        p[2] * this.scale,
      );
      this.normals.push(...n);
    }
    return index;
  }
  triangle(a: number, b: number, c: number) {
    this.indices.push(a, b, c);
  }
  result(): IMiniatureSurface {
    return {
      group: this.group,
      material: this.material,
      positions: new Float32Array(this.positions),
      normals: new Float32Array(this.normals),
      indices: new Uint32Array(this.indices),
    };
  }
}

export function partition(
  { positions, indices }: IIndexedMesh,
  profile: IModelTreatment,
  finishes?: readonly IVertexFinish[],
): readonly IMiniatureSurface[] {
  const results = new Map<string, Surface>();
  function surface(group: G, material: M) {
    const key = group + '/' + material;
    let target = results.get(key);
    if (!target) {
      target = new Surface(group, material, profile.height / 100);
      results.set(key, target);
    }
    return target;
  }
  const verts = Array.from(
    { length: positions.length / 3 },
    (_, i): V3 => [
      positions[i * 3],
      positions[i * 3 + 1],
      positions[i * 3 + 2],
    ],
  );
  const hanging = hangingArms(verts, indices, profile);
  // A fused print can have no gap between the wrist and the hip. Drop
  // the cut outside the hip over one percent of the model's height.
  // Both adjacent triangles use the same signed vertex distances.
  const distances = verts.map(([x, , z]) => {
    if (!profile.fusedArms) return z - profile.waist;
    const [reach, bottom] = profile.fusedArms;
    const fraction = Math.max(0, Math.min(1, Math.abs(x) - reach + 0.5));
    return z - (profile.waist + (bottom - profile.waist) * fraction);
  });
  const edges: [IContourPoint, IContourPoint][] = [];
  const incident = verts.map(() => [] as number[]);
  const normals: V3[] = [];
  // On a body painted by part a large plate outweighs the narrow borders around
  // it, so its light stays flat. Printed models count every triangle alike.
  const weights: number[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i],
      b = indices[i + 1],
      c = indices[i + 2];
    const area = cross(verts[a], verts[b], verts[c]);
    const n = normalize(area);
    const face = normals.push(n) - 1;
    weights.push(finishes ? Math.hypot(...area) : 1);
    if (dot(n, n) < 0.99) continue;
    incident[a].push(face);
    incident[b].push(face);
    incident[c].push(face);
  }

  // Share a smoothed corner up to a hard crease. Lighting is independent of
  // the paint islands, including across the seam at the waist.
  let next = 0;
  const paint = createPainter(profile.paint, () => next++);
  const corners = verts.map(() => [] as ICorner[]);
  function corner(id: number, n: V3): ICorner {
    const nearby = corners[id];
    const cached = nearby.find((c) => dot(c.smooth, n) > 0.99999);
    if (cached) return cached;
    const sum: V3 = [0, 0, 0];
    for (const f of incident[id]) {
      const neighbour = normals[f];
      if (dot(neighbour, n) < 0.73) continue;
      for (let j = 0; j < 3; j++) sum[j] += weights[f] * neighbour[j];
    }
    const smooth = normalize(sum);
    const prior = nearby.find((c) => dot(c.smooth, smooth) > 0.99999);
    if (prior) return prior;
    const result = { point: verts[id], smooth, id: next++ };
    nearby.push(result);
    return result;
  }
  function emit(group: G, material: M, fragment: readonly ICorner[]) {
    const target = surface(group, material);
    const ids = fragment.map((p) => target.vertex(p.id, p.point, p.smooth));
    for (let j = 2; j < ids.length; j++)
      target.triangle(ids[0], ids[j - 1], ids[j]);
  }
  for (let i = 0; i < indices.length; i += 3) {
    const n = normals[i / 3];
    if (dot(n, n) < 0.99) continue;
    const points = [
      corner(indices[i], n),
      corner(indices[i + 1], n),
      corner(indices[i + 2], n),
    ];
    const a = distances[indices[i]],
      b = distances[indices[i + 1]],
      c = distances[indices[i + 2]];
    function draw(group: G, polygon: ICorner[]) {
      paint(polygon, (material, fragment) => emit(group, material, fragment));
    }
    if (finishes) {
      // The corners of one triangle belong to parts of one finish.
      const { group, material } = finishes[indices[i]];
      emit(group, material, points);
      continue;
    }
    if (profile.baseTriangles !== undefined) {
      draw(i < 3 * profile.baseTriangles ? G.Lower : G.Upper, points);
      continue;
    }
    if (profile.rigid) {
      draw(G.Lower, points);
      continue;
    }
    const arm =
      hanging[indices[i]] || hanging[indices[i + 1]] || hanging[indices[i + 2]];
    if (arm || Math.min(a, b, c) >= 0) {
      draw(G.Upper, points);
      continue;
    }
    if (Math.max(a, b, c) <= 0) {
      draw(G.Lower, points);
      continue;
    }
    const upper: ICorner[] = [],
      lower: ICorner[] = [],
      edge: IContourPoint[] = [];
    for (let j = 0; j < 3; j++) {
      const start = points[j],
        end = points[(j + 1) % 3];
      const u = indices[i + j],
        v = indices[i + ((j + 1) % 3)];
      const from = distances[u],
        to = distances[v];
      if (from === 0) edge.push({ id: u, point: start.point });
      if (from >= 0) upper.push(start);
      if (from <= 0) lower.push(start);
      if (from * to >= 0) continue;
      const t = from / (from - to);
      const point = lerp(start.point, end.point, t);
      edge.push({
        id: (Math.min(u, v) + 1) * verts.length + Math.max(u, v),
        point,
      });
      const cut = {
        point,
        smooth: normalize(lerp(start.smooth, end.smooth, t)),
        id: next++,
      };
      upper.push(cut);
      lower.push(cut);
    }
    if (edge.length === 2) edges.push([edge[0], edge[1]]);
    draw(G.Upper, upper);
    draw(G.Lower, lower);
  }
  capContours(edges, (a, b, c) => {
    for (const group of [G.Upper, G.Lower]) {
      const face = surface(group, M.Frame);
      const n: V3 = group === G.Upper ? normal(a, c, b) : normal(a, b, c);
      const vertex = (v: Vec3) => face.vertex(next++, v, n);
      face.triangle(
        vertex(a),
        vertex(group === G.Upper ? c : b),
        vertex(group === G.Upper ? b : c),
      );
    }
  });
  return Array.from(results.values(), (s) => s.result());
}
