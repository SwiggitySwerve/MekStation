/**
 * Clip convex face fragments against the artist's paint masks in priority
 * order. A thin visor can cross a large triangle without containing any of
 * its vertices. Preserve both the surface and the shading on either side.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import {
  MechPartMaterial as M,
  type Vec3,
} from '@/components/gameplay/tabletop/mechKitParts';
import {
  normalize,
  type V3,
} from '@/components/gameplay/tabletop/mechMeshGround';

import type { IPaintRegion } from './convert';

import { connectedVertices } from './articulation';

export interface ICorner {
  readonly point: Vec3;
  readonly smooth: V3;
  readonly id: number;
}
type Emit = (material: M, polygon: ICorner[]) => void;

export function lerp(a: Vec3, b: Vec3, t: number): V3 {
  return [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
}

function boxes(region: IPaintRegion): IPaintRegion[] {
  if (!region.both) return [region];
  const { min, max, material } = region;
  const left: Vec3 = [-max[0], min[1], min[2]];
  if (min[0] === 0) return [{ material, min: left, max }];
  return [region, { material, min: left, max: [-min[0], max[1], max[2]] }];
}

/** Use the mean triangle centre of each connected piece as the paint probe.
 * A mask inside a visor can then select all of its glass and none of the rim. */
export function shellMaterials(
  verts: readonly Vec3[],
  indices: Uint32Array,
  paint: readonly IPaintRegion[],
) {
  const root = connectedVertices(verts.length, indices);
  const sums = new Map<number, [number, number, number, number]>();
  for (const i of indices) {
    const id = root(i);
    const p = sums.get(id) ?? [0, 0, 0, 0];
    for (let d = 0; d < 3; d++) p[d] += verts[i][d];
    p[3]++;
    sums.set(id, p);
  }
  const masks = paint.flatMap(boxes);
  const materials = new Map<number, M>();
  for (const [id, p] of sums) {
    const region = masks.find(({ min, max }) =>
      min.every((limit, d) => p[d] / p[3] >= limit && p[d] / p[3] <= max[d]),
    );
    materials.set(id, region?.material ?? M.Armor);
  }
  return (i: number) => materials.get(root(i))!;
}

/** A cache per plane shares the new corners along neighbouring faces.
 * Hard creases already have separate corner IDs and retain their normals. */
function splitter(
  axis: number,
  boundary: number,
  direction: number,
  nextId: () => number,
) {
  const cache = new Map<string, ICorner>();
  return (polygon: ICorner[], out: ICorner[][]) => {
    const inside: ICorner[] = [],
      outside: ICorner[] = [];
    let clipped = false;
    let a = polygon[polygon.length - 1];
    let from = (a.point[axis] - boundary) * direction;
    for (const b of polygon) {
      const to = (b.point[axis] - boundary) * direction;
      if (to < 0) clipped = true;
      if (from * to < 0) {
        const key = a.id < b.id ? a.id + '/' + b.id : b.id + '/' + a.id;
        let cut = cache.get(key);
        if (!cut) {
          const t = from / (from - to);
          const point = lerp(a.point, b.point, t);
          point[axis] = boundary;
          cut = {
            point,
            smooth: normalize(lerp(a.smooth, b.smooth, t)),
            id: nextId(),
          };
          cache.set(key, cut);
        }
        inside.push(cut);
        outside.push(cut);
      }
      if (to >= 0) inside.push(b);
      if (to <= 0) outside.push(b);
      a = b;
      from = to;
    }
    if (clipped && outside.length >= 3) out.push(outside);
    return inside;
  };
}

export function createPainter(
  paint: readonly IPaintRegion[],
  nextId: () => number,
): (poly: ICorner[], emit: Emit, start?: number) => void {
  const masks = paint.flatMap(boxes).map((r) => ({
    ...r,
    cutMin: r.min.map((min, axis) => splitter(axis, min, 1, nextId)),
    cutMax: r.max.map((max, axis) => splitter(axis, max, -1, nextId)),
  }));
  function draw(poly: ICorner[], emit: Emit, start = 0) {
    if (poly.length < 3) return;
    const lo: V3 = [Infinity, Infinity, Infinity],
      hi: V3 = [-Infinity, -Infinity, -Infinity];
    for (const { point } of poly)
      for (let j = 0; j < 3; j++) {
        lo[j] = Math.min(lo[j], point[j]);
        hi[j] = Math.max(hi[j], point[j]);
      }
    search: for (let k = start; k < masks.length; k++) {
      const { min, max, cutMin, cutMax, material } = masks[k];
      let contained = true;
      for (let j = 0; j < 3; j++) {
        if (lo[j] > max[j] || hi[j] < min[j]) continue search;
        if (lo[j] < min[j] || hi[j] > max[j]) contained = false;
      }
      if (contained) {
        emit(material, poly);
        return;
      }
      let inner = poly;
      const outside: ICorner[][] = [];
      for (let j = 0; j < 3 && inner.length >= 3; j++) {
        if (lo[j] < min[j]) inner = cutMin[j](inner, outside);
        if (hi[j] > max[j] && inner.length >= 3)
          inner = cutMax[j](inner, outside);
      }
      if (inner.length < 3) continue;
      emit(material, inner);
      for (const rest of outside) draw(rest, emit, k + 1);
      return;
    }
    emit(M.Armor, poly);
  }
  return draw;
}
