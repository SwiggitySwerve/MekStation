/**
 * Shared geometric measurements of a raised launcher surround.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

interface IPoint {
  depth: number;
  vertex: number;
}

/** Decimation breaks a plane into many small normal groups. Search for
 * the densest slab at the aperture tolerance, then test the actual wells. */
export function layer(
  order: readonly IPoint[],
  height: number,
): { depth: number; vertices: number[] } | undefined {
  let from = 0,
    first = 0,
    last = 0;
  for (const [end, { depth }] of order.entries()) {
    while (depth - order[from].depth > height * 0.00011) from++;
    if (end - from > last - first) {
      first = from;
      last = end;
    }
  }
  if (last - first < 5) return;
  return {
    depth: (order[first].depth + order[last].depth) / 2,
    vertices: order.slice(first, last + 1).map((p) => p.vertex),
  };
}

/** The outer perimeter and the inner wall of the raised rim are coplanar.
 * Follow the outside points clockwise in the plane of the real panel. */
export function perimeter(
  points: readonly Vector3[],
  vertices: number[],
  normal: Vector3,
): number[] {
  const up = new Vector3(0, -normal.z, normal.y);
  const x = (i: number) => points[i].x,
    z = (i: number) => points[i].dot(up);
  const cross = (i: number, j: number, k: number) =>
    (x(j) - x(i)) * (z(k) - z(i)) - (x(k) - x(i)) * (z(j) - z(i));
  const half = (items: number[]) => {
    const ids: number[] = [];
    for (const k of items) {
      while (ids.length >= 2 && cross(ids.at(-2)!, ids.at(-1)!, k) <= 0)
        ids.pop();
      ids.push(k);
    }
    ids.pop();
    return ids;
  };
  vertices.sort((i, j) => x(i) - x(j) || z(i) - z(j));
  return [...half(vertices), ...half(vertices.reverse())].reverse();
}
