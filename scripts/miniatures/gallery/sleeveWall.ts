/**
 * A side gun can sit in its own sleeve below a raised chest plate.
 * Keep the waist bearing and take the whole plate with its own flank.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import type { IRemoval } from './types';

import { backs } from './stripCandidates';
import { stripMesh } from './stripMesh';
import { shellTree } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { attached } from './verifyFragments';

/** Use the same physical bearing for both flanks. In a twisted pose the
 * two muzzle depths differ even when both point in the same direction. */
export function sleeveWall(
  body: readonly IMiniatureSurface[],
  pair: readonly [IRemoval, IRemoval],
  neck: number,
): number | undefined {
  const [a, b] = pair;
  if (
    !a.axis ||
    !b.axis ||
    pair.some((r) => r.kind !== 'shell' || r.center[2] + r.height / 2 >= neck)
  )
    return;
  const bore = a.axis.frame.forward,
    other = b.axis.frame.forward;
  const width = Math.min(a.axis.width, b.axis.width);
  if (
    Math.min(a.axis.reach / a.axis.width, b.axis.reach / b.axis.width) > 0.25 ||
    Math.hypot(...bore.map((d, i) => d - other[i])) > 0.04 ||
    Math.abs(bore.reduce((d, v, i) => d + v * (b.center[i] - a.center[i]), 0)) >
      Math.max(a.width, b.width)
  )
    return;
  const mesh = stripMesh(body, G.Upper);
  const sleeves = pair.map((root) =>
    mesh.shells.find((s) => backs(mesh, s, root)),
  );
  const [left, right] = sleeves;
  if (
    !left ||
    !right ||
    left.hi[0] >= 0 ||
    right.lo[0] <= 0 ||
    [left, right].some(
      (s) =>
        s.hi[2] >= neck || s.triangles.some((t) => mesh.protectedFaces.has(t)),
    )
  )
    return;
  const links = new ShellContacts(mesh);
  const hulls = mesh.shells.filter(
    (s) =>
      s.lo[0] < 0 &&
      s.hi[0] > 0 &&
      links.neighbors(left.id).includes(s.id) &&
      links.neighbors(right.id).includes(s.id) &&
      s.triangles.some((t) => mesh.materialByTriangle[t] === M.Eye),
  );
  if (hulls.length !== 1) return;
  const [hull] = hulls;
  // This is a separate central pivot, touching both motion groups. Other
  // parts crossing the proposed seam would make its ownership ambiguous.
  const pins = mesh.shells.filter(
    (s) =>
      s.lo[0] < 0 &&
      s.hi[0] > 0 &&
      s.lo[2] === hull.lo[2] &&
      s.hi[2] < Math.min(left.lo[2], right.lo[2]) &&
      links.neighbors(s.id).length === 1 &&
      links.neighbors(s.id).includes(hull.id),
  );
  if (
    pins.length !== 1 ||
    !attached(shellTree(mesh, pins[0].id), G.Lower, body)
  )
    return;
  const edge = Math.max(-pins[0].lo[0], pins[0].hi[0]) + width / 20;
  if (
    edge >= Math.min(-left.hi[0], right.lo[0]) ||
    mesh.shells.some(
      (s) =>
        s !== hull && [edge, -edge].some((x) => s.lo[0] < x && s.hi[0] > x),
    )
  )
    return;
  return edge;
}
