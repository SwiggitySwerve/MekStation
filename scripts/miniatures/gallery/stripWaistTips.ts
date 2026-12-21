/**
 * The conversion waist can split both rows of torso guns. Remove each
 * detached lower tip only with its original, already removed upper shell.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IRemoval } from './types';

import { matchesWaistRims } from './moveShells';
import { StripEdits, stripMesh, type IStripMesh } from './stripMesh';
import { attached, fragmentTree } from './verifyFragments';

type Body = readonly IMiniatureSurface[];
type Shell = IStripMesh['shells'][number];

function insideWidth({ lo, hi }: Shell, { center, width }: IRemoval) {
  return lo[0] >= center[0] - width / 2 && hi[0] <= center[0] + width / 2;
}

/** A small independent liner can meet the same lower tip. Require all
 * its edges and every face in the removal receipt. A decimated rim with
 * a branch needs the same balanced directed-edge check as a thin wing. */
function joinsRemovedGun(
  lower: IStripMesh,
  tip: Shell,
  upper: IStripMesh,
  waist: number,
  gun: IRemoval,
) {
  const partners = upper.shells.filter(
    (s) =>
      s.lo[2] === waist && insideWidth(s, gun) && s.hi[2] <= waist + gun.height,
  );
  if (
    !partners.length ||
    partners.reduce((n, s) => n + s.triangles.length, 0) !==
      gun.removedTriangles
  )
    return false;
  const ids = new Set([tip.id]);
  return matchesWaistRims(
    lower,
    ids,
    upper,
    waist,
    partners.length,
    partners.length === 1 ? 'wing' : undefined,
  );
}

export function stripWaistTips(
  body: Body,
  removedUpper: () => Body,
  removals: readonly IRemoval[],
  waist: number,
): { surfaces: Body; removals: readonly IRemoval[] } | undefined {
  const guns = removals.filter(
    (r) =>
      r.kind === 'shell' &&
      !r.rear &&
      !r.openings &&
      !r.stockPiece &&
      !r.waistTriangles &&
      (r.location === L.LEFT_TORSO || r.location === L.RIGHT_TORSO) &&
      r.center[2] - r.height / 2 === waist,
  );
  const left = guns.filter((g) => g.location === L.LEFT_TORSO);
  if (left.length < 2 || left.length * 2 !== guns.length) return;
  const lower = stripMesh(body, G.Lower);
  const upper = stripMesh(removedUpper(), G.Upper);
  const matched = new Map<IRemoval, Shell>();
  for (const tip of lower.shells) {
    if (tip.hi[2] !== waist) continue;
    const owners = guns.filter(
      (g) =>
        insideWidth(tip, g) &&
        tip.lo[1] > g.center[1] &&
        tip.hi[1] <= g.center[1] + (g.reach ?? 0) &&
        waist - tip.lo[2] < g.height / 2,
    );
    if (!owners.length) continue;
    const [gun] = owners;
    if (
      owners.length !== 1 ||
      matched.has(gun) ||
      !joinsRemovedGun(lower, tip, upper, waist, gun)
    )
      return;
    matched.set(gun, tip);
  }
  if (matched.size !== guns.length) return;
  const tips = Array.from(matched.values());
  const edits = new StripEdits(lower);
  if (!edits.remove(tips.flatMap((s) => s.triangles))) return;
  const surfaces = edits.apply(body);
  const tree = fragmentTree(lower, tips);
  if (attached(tree, G.Lower, surfaces) || attached(tree, G.Upper, surfaces))
    return;
  return {
    surfaces,
    removals: removals.map((g) => {
      const waistTriangles = matched.get(g)?.triangles.length;
      return waistTriangles
        ? {
            ...g,
            waistTriangles,
            removedTriangles: g.removedTriangles + waistTriangles,
          }
        : g;
    }),
  };
}
