/**
 * Take away what a cut leaves of a shell when it is no more than a thin scrap.
 * Closed with a cap, such a scrap turns into a slab that hangs in the air.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '../miniatureAssets/format';
import type { ISectionCut } from './hardpoints';

import { pointKey } from './clipEdgeSplits';

/** Mean thickness of a scrap, measured from its cut face, as a share of the
 * width of that face. A cube cut in half has 0.5. */
const THIN = 0.35;
/** How far from the plane a cap can lie, as a share of the largest coordinate. */
const FLAT = 1e-5;

/** The shell that each triangle belongs to, by the corners they share. */
function shellsOf(pieces: readonly IMiniatureSurface[]): readonly number[][] {
  const ids = new Map<string, number>();
  const parent: number[] = [];
  const find = (x: number): number => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]];
    return x;
  };
  const corners = pieces.map(({ positions: p, indices }) => {
    const seen = new Int32Array(p.length / 3).fill(-1);
    const corner = (v: number) => {
      if (seen[v] >= 0) return seen[v];
      const key = pointKey(p[3 * v], p[3 * v + 1], p[3 * v + 2]);
      let id = ids.get(key);
      if (id === undefined) {
        id = parent.length;
        ids.set(key, id);
        parent.push(id);
      }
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
  return corners.map((first) => first.map(find));
}

/** Keep the chosen triangles and only the points that they use. */
function pick(
  s: IMiniatureSurface,
  keeps: (triangle: number) => boolean,
): IMiniatureSurface {
  const kept = s.indices.filter((_, i) => keeps(Math.floor(i / 3)));
  if (kept.length === s.indices.length) return s;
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

export function dropScraps(
  surfaces: readonly IMiniatureSurface[],
  { group, plane }: ISectionCut,
): IMiniatureSurface[] {
  const pieces = surfaces.filter((s) => s.group === group);
  const shells = shellsOf(pieces);
  const face = new Map<number, number>();
  const volume = new Map<number, number>();
  const add = (sums: Map<number, number>, shell: number, x: number) =>
    sums.set(shell, (sums.get(shell) ?? 0) + x);
  const length = Math.hypot(...plane.normal);
  const [nx, ny, nz] = plane.normal.map((x) => x / length);
  const [ox, oy, oz] = plane.point;
  pieces.forEach(({ positions: p, indices }, n) => {
    const tolerance = FLAT * p.reduce((m, x) => Math.max(m, Math.abs(x)), 1);
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((j) => {
        const v = 3 * indices[i + j];
        return [p[v] - ox, p[v + 1] - oy, p[v + 2] - oz];
      });
      const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const [x, y, z] = [
        uy * vz - uz * vy,
        uz * vx - ux * vz,
        ux * vy - uy * vx,
      ];
      const shell = shells[n][i / 3];
      const outward = x * nx + y * ny + z * nz;
      const flat = [a, b, c].every(
        (q) => Math.abs(q[0] * nx + q[1] * ny + q[2] * nz) <= tolerance,
      );
      if (flat && outward > 0) add(face, shell, outward / 2);
      // The cut face adds nothing, because it lies in the plane of the origin.
      else add(volume, shell, (a[0] * x + a[1] * y + a[2] * z) / 6);
    }
  });
  const scraps = new Set(
    [...face]
      .filter(([shell, area]) => (volume.get(shell) ?? 0) < THIN * area ** 1.5)
      .map(([shell]) => shell),
  );
  if (!scraps.size) return [...surfaces];
  return surfaces.flatMap((s) => {
    if (s.group !== group) return [s];
    const own = shells[pieces.indexOf(s)];
    const rest = pick(s, (t) => !scraps.has(own[t]));
    return rest.indices.length ? [rest] : [];
  });
}
