/**
 * Take away what a cut leaves of a shell when it is no more than a thin scrap.
 * Closed with a cap, such a scrap turns into a slab that hangs in the air.
 * A scrap that the cut closes without a repair stays as it always was.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '../miniatureAssets/format';
import type { ISectionCut } from './hardpoints';

import { planeTolerance } from './bodySegmentationClip';
import { pointKey } from './clipEdgeSplits';
import { keepTriangles, shellsOf } from './meshShells';

/** Mean thickness of a scrap, measured from its cut face, as a share of the
 * width of that face. A cube cut in half has 0.5. */
const THIN = 0.35;
/** The share of its cut face that a scrap has without the repair, to stay. */
const CLOSED = 0.9;

/** The area of the cut face of each shell, and the volume of the shell.
 *
 * The volume is summed along each axis on its own. For a closed shell the three
 * sums agree. An earlier cut can have left the shell open, and then the missing
 * face spoils the sum along its own axis most, and not at all the sums along
 * the axes that lie in it. The largest one counts, so that an open hull is not
 * taken for a scrap. */
function measure(
  surfaces: readonly IMiniatureSurface[],
  { group, plane }: ISectionCut,
) {
  const pieces = surfaces.filter((s) => s.group === group);
  const { shells, at } = shellsOf(pieces);
  const face = new Map<number, number>();
  const sums = [0, 1, 2].map(() => new Map<number, number>());
  const add = (to: Map<number, number>, shell: number, x: number) =>
    to.set(shell, (to.get(shell) ?? 0) + x);
  const length = Math.hypot(...plane.normal);
  const [nx, ny, nz] = plane.normal.map((x) => x / length);
  const [ox, oy, oz] = plane.point;
  const tolerance = planeTolerance(pieces);
  pieces.forEach(({ positions: p, indices }, n) => {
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
      [x, y, z].forEach((along, k) =>
        add(sums[k], shell, ((a[k] + b[k] + c[k]) * along) / 6),
      );
    }
  });
  const volume = (shell: number) =>
    Math.max(...sums.map((sum) => sum.get(shell) ?? 0));
  return { pieces, shells, at, face, volume };
}

/** `plain` is what the same cut leaves without the repair. */
export function dropScraps(
  surfaces: readonly IMiniatureSurface[],
  cut: ISectionCut,
  plain: readonly IMiniatureSurface[],
): IMiniatureSurface[] {
  const { pieces, shells, face, volume } = measure(surfaces, cut);
  const scraps = new Set(
    [...face]
      .filter(([shell, area]) => volume(shell) < THIN * area ** 1.5)
      .map(([shell]) => shell),
  );
  if (!scraps.size) return [...surfaces];
  const before = measure(plain, cut);
  const parts = new Map([...scraps].map((shell) => [shell, new Set<number>()]));
  pieces.forEach(({ positions: p, indices }, n) => {
    indices.forEach((v, i) => {
      const own = parts.get(shells[n][Math.floor(i / 3)]);
      if (!own) return;
      const part = before.at(pointKey(p[3 * v], p[3 * v + 1], p[3 * v + 2]));
      if (part !== undefined) own.add(part);
    });
  });
  for (const [shell, own] of parts) {
    let closed = 0;
    for (const part of own) closed += before.face.get(part) ?? 0;
    if (closed >= CLOSED * face.get(shell)!) scraps.delete(shell);
  }
  if (!scraps.size) return [...surfaces];
  return surfaces.flatMap((s) => {
    if (s.group !== cut.group) return [s];
    const own = shells[pieces.indexOf(s)];
    if (!own.some((shell) => scraps.has(shell))) return [s];
    const rest = keepTriangles(s, (t) => !scraps.has(own[t]));
    return rest.indices.length ? [rest] : [];
  });
}
