/**
 * Leave a thin leftover of a cut as it is without the repair. Closed with a
 * cap, it turns into a slab that hangs in the air. It is not taken away: a gun
 * that the plane slices lengthwise is as thin, and still looks whole.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '../miniatureAssets/format';
import type { IClipResult } from './boundedClip';
import type { ISectionCut } from './hardpoints';

import { merge } from '../miniatureAssets/surfaces';
import { planeTolerance } from './bodySegmentationClip';
import { SAME_LINE } from './capCoverage';
import { pointKey } from './clipEdgeSplits';
import { type IMeshShells, keepTriangles, shellsOf } from './meshShells';
import { openInPlane } from './openInPlane';

/** Mean thickness of a scrap, measured from its cut face, as a share of the
 * width of that face. A cube cut in half has 0.5. */
const THIN = 0.35;

/** The shells that are thin behind their face in the plane of the cut. */
function thinShells(
  pieces: readonly IMiniatureSurface[],
  { shells }: IMeshShells,
  { plane }: ISectionCut,
): ReadonlySet<number> {
  const face = new Map<number, number>();
  const volume = new Map<number, number>();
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
      add(volume, shell, (a[0] * x + a[1] * y + a[2] * z) / 6);
    }
  });
  return new Set(
    [...face]
      .filter(([shell, area]) => volume.get(shell)! < THIN * area ** 1.5)
      .map(([shell]) => shell),
  );
}

/** The shells of another mesh that each shell has a point in common with. */
function sharedShells(
  pieces: readonly IMiniatureSurface[],
  { shells }: IMeshShells,
  { at }: IMeshShells,
): ReadonlyMap<number, ReadonlySet<number>> {
  const shared = new Map<number, Set<number>>();
  pieces.forEach(({ positions: p, indices }, n) => {
    indices.forEach((v, i) => {
      const own = shells[n][Math.floor(i / 3)];
      let others = shared.get(own);
      if (!others) shared.set(own, (others = new Set()));
      const other = at(pointKey(p[3 * v], p[3 * v + 1], p[3 * v + 2]));
      if (other !== undefined) others.add(other);
    });
  });
  return shared;
}

/** The mesh after a repaired cut, with its scraps as they are without the
 * repair. What counts as a scrap is decided by `alone`, the same cut on the
 * intact body: an earlier cut can leave a shell open or thin. `before` is the
 * mesh that was cut. */
export function leaveScraps(
  before: readonly IMiniatureSurface[],
  { surfaces, plain }: IClipResult,
  cut: ISectionCut,
  alone: IClipResult,
): readonly IMiniatureSurface[] {
  if (!plain) return surfaces;
  const half = (mesh: readonly IMiniatureSurface[]) => {
    const pieces = mesh.filter((s) => s.group === cut.group);
    return { pieces, own: shellsOf(pieces) };
  };
  const intact = half(alone.surfaces);
  const thin = thinShells(intact.pieces, intact.own, cut);
  if (!thin.size) return surfaces;
  const now = half(surfaces);
  const old = half(plain);
  const scraps = new Set<number>();
  for (const [shell, others] of sharedShells(now.pieces, now.own, intact.own))
    if (others.size && [...others].every((x) => thin.has(x))) scraps.add(shell);
  // Without the repair, a scrap can be one piece with the hull. Then it is
  // closed as a part of the hull.
  const parts = sharedShells(old.pieces, old.own, now.own);
  for (let size = -1; size !== scraps.size; ) {
    size = scraps.size;
    for (const [, others] of parts)
      if (![...others].every((x) => scraps.has(x)))
        for (const x of others) scraps.delete(x);
  }
  if (!scraps.size) return surfaces;
  const pick = (
    { pieces, own }: ReturnType<typeof half>,
    keeps: (shell: number) => boolean,
  ) =>
    pieces
      .map((s, n) => keepTriangles(s, (t) => keeps(own.shells[n][t])))
      .filter((s) => s.indices.length);
  const left = [
    ...surfaces.filter((s) => s.group !== cut.group),
    ...merge([
      ...pick(now, (shell) => !scraps.has(shell)),
      ...pick(old, (shell) =>
        [...parts.get(shell)!].every((x) => scraps.has(x)),
      ),
    ]),
  ];
  // The cap of a scrap can be all that the repair had to its credit. Nor is
  // it a gain to close the hull where that opens as much of a scrap beside it.
  const open = (mesh: readonly IMiniatureSurface[]) =>
    openInPlane(before, mesh, cut);
  return open(left) < open(plain) - SAME_LINE ? left : plain;
}
