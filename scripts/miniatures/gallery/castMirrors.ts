/**
 * A mirrored assembly can keep the same small source holes in both copies.
 * Do not infer orientation from the volume of an open shell alone. Require
 * a closed witness and compare every part of the two skins in both directions.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import type { IStripMesh } from './stripMesh';

import { shellSkin } from './shellSkin';
import { reverseShells, winding } from './shellWinding';
import { span } from './stripShellGeometry';

type Shell = IStripMesh['shells'][number];

function reflectsOnto(
  mesh: IStripMesh,
  a: Shell,
  b: Shell,
  axis: number,
  tolerance: number,
) {
  const touches = shellSkin(mesh, b);
  const point = new Vector3();
  const checked = new Set<number>();
  for (const t of a.triangles)
    for (let k = 0; k < 3; k++) {
      const i = mesh.indices[t * 3 + k];
      if (checked.has(i)) continue;
      checked.add(i);
      point.fromArray(mesh.positions, 3 * i);
      point.x = 2 * axis - point.x;
      if (!touches(point, tolerance)) return false;
    }
  return true;
}

/** The two simplifications may use different triangulations. Each piece
 * needs a unique reflected envelope, opposite volume to within 1%, and
 * every vertex within 4% of its longest dimension of its mate's skin. */
export function correctCastMirror(
  body: readonly IMiniatureSurface[],
  mesh: IStripMesh,
  inverted: readonly Shell[],
  upright: readonly Shell[],
  axis: number,
  waist?: number,
): readonly IMiniatureSurface[] | undefined {
  if (inverted.length < 2 || inverted.length !== upright.length) return;
  let closed = false;
  const used = new Set<Shell>();
  for (const s of inverted) {
    const size = Math.max(span(s, 0), span(s, 1), span(s, 2));
    const matches = upright.filter((t) =>
      s.lo.every(
        (x, i) =>
          Math.abs((i ? x : 2 * axis - s.hi[0]) - t.lo[i]) <= size / 80 &&
          Math.abs((i ? s.hi[i] : 2 * axis - x) - t.hi[i]) <= size / 80,
      ),
    );
    const [mate] = matches;
    if (
      matches.length !== 1 ||
      used.has(mate) ||
      mate.triangles.some((t) => mesh.protectedFaces.has(t))
    )
      return;
    used.add(mate);
    const a = winding(mesh, s),
      b = winding(mesh, mate);
    if (
      !(a.volume < 0 && b.volume > 0) ||
      Math.abs(a.volume + b.volume) > 0.01 * b.volume ||
      !reflectsOnto(mesh, s, mate, axis, size / 25) ||
      !reflectsOnto(mesh, mate, s, axis, size / 25)
    )
      return;
    closed ||= a.closed && b.closed;
  }
  if (closed) return reverseShells(body, mesh, inverted, waist);
}
