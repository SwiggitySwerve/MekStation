/**
 * A board triangle may bridge the entire mouth of an otherwise empty socket.
 * Partition in barycentric coordinates to keep the untouched part of the
 * triangle flat, including walls seen edge-on in the launcher frame.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { pointKey } from '@/components/gameplay/miniatureHierarchy/clipEdgeSplits';
import {
  capLoops2D,
  liveEdges,
  traceLoops,
} from '@/components/gameplay/miniatureHierarchy/planarClip';

import { clipToHalfPlane } from './launcherClearance';

export interface ISocketPatch {
  readonly origin: Vector3;
  readonly forward: Vector3;
  readonly ratio: number;
  /** Positive displacement bounds, one for the floor and one per bevel. */
  readonly planes: readonly { gradient: Vector3; offset: number }[];
}

const corners = [
  new Vector3(1, 0, 0),
  new Vector3(0, 1, 0),
  new Vector3(0, 0, 1),
];
const area = (a: Vector3, b: Vector3, c: Vector3) =>
  (b.y - a.y) * (c.z - a.z) - (b.z - a.z) * (c.y - a.y);
const at = (p: Vector3, values: Vector3[]) =>
  values[0]
    .clone()
    .multiplyScalar(p.x)
    .addScaledVector(values[1], p.y)
    .addScaledVector(values[2], p.z);
const key = (p: Vector3) => pointKey(p.x, p.y, p.z);
function clip(poly: Vector3[], h: Vector3) {
  const result = clipToHalfPlane(poly, (p) => p.dot(h));
  return result.filter(
    (p, i) => p.distanceToSquared(result[(i + 1) % result.length]) > 1e-22,
  );
}

/** Subtract the moved polygon from the source triangle. Shared portions
 * of their two boundaries cancel, leaving the original paint around it. */
function outside(poly: Vector3[]) {
  const points = corners.slice();
  const ids = poly.map((p) => {
    const index = points.findIndex((q) => p.distanceToSquared(q) < 1e-20);
    return index < 0 ? points.push(p) - 1 : index;
  });
  const edges: [number, number][] = [];
  for (let i = 0; i < 3; i++) {
    const side = points
      .map((_, k) => k)
      .filter((k) => Math.abs(points[k].getComponent((i + 2) % 3)) < 1e-10)
      .sort(
        (a, b) =>
          points[a].getComponent((i + 1) % 3) -
          points[b].getComponent((i + 1) % 3),
      );
    for (let k = 1; k < side.length; k++) edges.push([side[k - 1], side[k]]);
  }
  ids.forEach((id, i) => edges.push([ids[(i + 1) % ids.length], id]));
  const uv = (i: number) => [points[i].y, points[i].z] as const;
  const loops = traceLoops(liveEdges(edges).edges, uv);
  return capLoops2D(loops, uv).map((t) => t.map((i) => points[i]));
}

interface IPiece {
  triangle: Vector3[];
  slope?: Vector3;
  height?: Vector3;
}

/** The displacement is the lower envelope of the floor and bevels,
 * clamped to zero outside the housing. Each region is affine. */
function partition(
  points: Vector3[],
  patch: ISocketPatch,
): IPiece[] | undefined | null {
  const local = points.map((p) => p.clone().sub(patch.origin));
  const depths = new Vector3(...local.map((v) => -v.dot(patch.forward)));
  if (Math.max(...depths.toArray()) <= 0) return;
  const heights = patch.planes.map(
    ({ gradient, offset }) =>
      new Vector3(...local.map((p) => p.dot(gradient) + offset)),
  );
  let poly = corners;
  for (const h of heights) {
    if (Math.max(h.x, h.y, h.z) <= 1e-9) return;
    poly = clip(poly, h);
    if (poly.length < 3) return;
  }
  if (poly.every((p) => p.dot(depths) < 0)) return;
  if (poly.some((p) => p.dot(depths) <= 0)) return null;
  const pieces: IPiece[] = outside(poly).map((triangle) => ({ triangle }));
  for (const [i, h] of heights.entries()) {
    let part = poly;
    for (const other of heights) {
      if (other !== h) part = clip(part, other.clone().sub(h));
      if (part.length < 3) break;
    }
    for (let j = 1; j + 1 < part.length; j++) {
      const triangle = [part[0], part[j], part[j + 1]];
      if (area(triangle[0], triangle[1], triangle[2]) > 1e-13)
        pieces.push({ triangle, slope: patch.planes[i].gradient, height: h });
    }
  }
  const sum = pieces.reduce(
    (s, { triangle: [a, b, c] }) => s + area(a, b, c),
    0,
  );
  return Math.abs(sum - 1) < 1e-7 ? pieces : null;
}

/** Preserve all unaffected faces by index. Every new vertex inherits
 * its source shading and uses the inverse transpose on the recessed side. */
export function recessSurface(
  s: IMiniatureSurface,
  patch: ISocketPatch,
): IMiniatureSurface | undefined {
  const changed = new Set<number>();
  const extra: number[] = [],
    normals: number[] = [];
  for (let i = 0; i < s.indices.length; i += 3) {
    const ids = [s.indices[i], s.indices[i + 1], s.indices[i + 2]];
    const read = (v: Float32Array) =>
      ids.map((j) => new Vector3().fromArray(v, 3 * j));
    const points = read(s.positions),
      pieces = partition(points, patch);
    if (pieces === null) return;
    if (!pieces) continue;
    const source = read(s.normals);
    changed.add(i);
    for (const { triangle, slope, height } of pieces) {
      const vertices = triangle.map((p) => {
        const pos = at(p, points),
          n = at(p, source);
        if (slope && height) {
          pos.addScaledVector(patch.forward, -Math.max(0, p.dot(height)));
          n.addScaledVector(slope, n.dot(patch.forward) / (1 - patch.ratio));
        }
        return { pos, n: n.normalize() };
      });
      if (new Set(vertices.map((v) => key(v.pos))).size !== 3) return;
      for (const { pos, n } of vertices) {
        extra.push(...pos.toArray());
        normals.push(...n.toArray());
      }
    }
  }
  if (!changed.size) return s;
  const indices: number[] = [],
    remap = new Map<number, number>();
  const p: number[] = [],
    n: number[] = [];
  for (let i = 0; i < s.indices.length; i += 3) {
    if (changed.has(i)) continue;
    for (let j = i; j < i + 3; j++) {
      const v = s.indices[j];
      if (!remap.has(v)) {
        remap.set(v, p.length / 3);
        p.push(...s.positions.subarray(3 * v, 3 * v + 3));
        n.push(...s.normals.subarray(3 * v, 3 * v + 3));
      }
      indices.push(remap.get(v)!);
    }
  }
  for (let j = 0; j < extra.length; j += 3) indices.push((p.length + j) / 3);
  return {
    ...s,
    positions: Float32Array.from(p.concat(extra)),
    normals: Float32Array.from(n.concat(normals)),
    indices: Uint32Array.from(indices),
  };
}
