/**
 * The conversion waist can cut a downward pointing barrel. Its lower tip
 * then moves with the legs even after a successful trim of the upper gun.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { IRemoval } from './types';

import { matchesWaistRims } from './moveShells';
import { StripEdits, stripMesh, type IStripMesh } from './stripMesh';
import { attached, fragmentTree } from './verifyFragments';

type Body = readonly IMiniatureSurface[];
type Shell = IStripMesh['shells'][number];

function insideBarrel(mesh: IStripMesh, shell: Shell, removal: IRemoval) {
  const { axis, kind, width, height } = removal;
  if (kind !== 'trim' || !axis || removal.openings) return false;
  const inverse = invertFrame(axis.frame);
  const radius = Math.max(width, height) / 2;
  const p = mesh.positions;
  return shell.triangles.every((t) => {
    for (let k = 0; k < 3; k++) {
      const i = mesh.indices[3 * t + k] * 3;
      const [x, y, z] = applyFrame(inverse, [p[i], p[i + 1], p[i + 2]]);
      if (!(y <= 0 && y >= -axis.reach && Math.hypot(x, z) <= radius))
        return false;
    }
    return true;
  });
}

/** Require one complete reverse-wound seam on the already removed part,
 * one measured owner and no remaining contact with either motion group.
 * Never trim a piece by proximity to the muzzle alone. */
export function stripWaistBarrel(
  body: Body,
  removedUpper: Body,
  removals: readonly IRemoval[],
): { surfaces: Body; removals: readonly IRemoval[] } | undefined {
  const bounds = groupBounds(body, G.Lower);
  const waist = bounds.hi[2];
  if (
    !bounds.has ||
    !removals.some(
      ({ axis, width, height }) =>
        axis && axis.frame.origin[2] - Math.max(width, height) / 2 <= waist,
    )
  )
    return;
  const lower = stripMesh(body, G.Lower);
  if (lower.shells.length < 2) return;
  const upper = stripMesh(removedUpper, G.Upper);
  const matches: { shell: Shell; owner: IRemoval }[] = [];
  for (const shell of lower.shells) {
    if (shell.hi[2] !== waist || shell.lo[2] <= bounds.lo[2]) continue;
    const owners = removals.filter((r) => insideBarrel(lower, shell, r));
    if (
      !owners.length ||
      !matchesWaistRims(lower, new Set([shell.id]), upper, waist, 1)
    )
      continue;
    if (owners.length !== 1 || matches.length) return;
    matches.push({ shell, owner: owners[0] });
  }
  if (!matches.length) return;
  const { shell, owner } = matches[0];
  const edits = new StripEdits(lower);
  if (!edits.remove(shell.triangles)) return;
  const surfaces = edits.apply(body);
  const tree = fragmentTree(lower, [shell]);
  if (attached(tree, G.Lower, surfaces) || attached(tree, G.Upper, surfaces))
    return;
  const waistTriangles = shell.triangles.length;
  return {
    surfaces,
    removals: removals.map((r) =>
      r === owner
        ? {
            ...r,
            waistTriangles,
            removedTriangles: r.removedTriangles + waistTriangles,
          }
        : r,
    ),
  };
}
