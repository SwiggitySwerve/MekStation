/**
 * The separate shells of a mesh, welded where corners have the same position.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '../miniatureAssets/format';

import { PointWeld } from './pointWeld';

export interface IMeshShells {
  /** The shell of each triangle, piece by piece. */
  readonly shells: readonly (readonly number[])[];
  /** The shell at a point. */
  readonly at: (x: number, y: number, z: number) => number | undefined;
}

/** Triangles belong to one shell when they share a corner. */
export function shellsOf(pieces: readonly IMiniatureSurface[]): IMeshShells {
  const weld = new PointWeld(
    pieces.reduce((n, { positions }) => n + positions.length / 3, 0),
  );
  const parent: number[] = [];
  const find = (x: number): number => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]];
    return x;
  };
  const corners = pieces.map(({ positions: p, indices }) => {
    const seen = new Int32Array(p.length / 3).fill(-1);
    const corner = (v: number) => {
      if (seen[v] >= 0) return seen[v];
      const id = weld.add(p[3 * v], p[3 * v + 1], p[3 * v + 2]);
      if (id === parent.length) parent.push(id);
      return (seen[v] = id);
    };
    const first: number[] = [];
    for (let i = 0; i < indices.length; i += 3) {
      const root = corner(indices[i]);
      parent[find(corner(indices[i + 1]))] = find(root);
      parent[find(corner(indices[i + 2]))] = find(root);
      first.push(root);
    }
    return first;
  });
  return {
    shells: corners.map((first) => first.map(find)),
    at: (x, y, z) => {
      // Ids past those of the corners go to points that only a caller asks for.
      const id = weld.add(x, y, z);
      return id < parent.length ? find(id) : undefined;
    },
  };
}

/** Keep the chosen triangles and only the points that they use. */
export function keepTriangles(
  s: IMiniatureSurface,
  keeps: (triangle: number) => boolean,
): IMiniatureSurface {
  const kept = s.indices.filter((_, i) => keeps(Math.floor(i / 3)));
  const points = [...new Set(kept)];
  const place = new Map(points.map((v, i) => [v, i]));
  const take = (values: Float32Array) =>
    Float32Array.from(
      points.flatMap((v) => [
        values[3 * v],
        values[3 * v + 1],
        values[3 * v + 2],
      ]),
    );
  return {
    ...s,
    positions: take(s.positions),
    normals: take(s.normals),
    indices: kept.map((v) => place.get(v)!),
  };
}
