/**
 * Rejoin flank or shoulder details split at the exact conversion waist.
 * Only the owning section may remove them. Never widen a cut to claim a seam.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { IFragmentRepair } from './repairFragments';

import { flankPatch } from './flankPatch';
import { moveShells, sameSelection } from './moveShells';
import { stripMesh } from './stripMesh';
import { ShellContacts } from './stripSupports';
import { attached, fragmentTree, type IFragment } from './verifyFragments';

type Body = readonly IMiniatureSurface[];

/** A narrow flange can overlap the hip's bounding box without touching
 * the hip. Follow an existing pair of seams only within its lateral span
 * and thickness. repairSide still checks every opposing rim and arm cut. */
function adjacentRims(body: Body, sides: IFragment[][]): IFragment[][] {
  const waist = groupBounds(body, G.Lower).hi[2];
  if (
    sides.some((side) => side.length !== 1 || side[0].tree.box.max.z !== waist)
  )
    return sides;
  const lower = stripMesh(body, G.Lower);
  const contacts = new ShellContacts(lower);
  const extended = sides.map(([seed]) => {
    const { min, max } = seed.tree.box;
    const result = [seed];
    for (const shell of lower.shells) {
      const { id, lo, hi } = shell;
      if (
        seed.shells.includes(id) ||
        hi[2] !== waist ||
        lo[2] < min.z ||
        lo[0] >= max.x ||
        hi[0] <= min.x ||
        contacts.neighbors(id).length
      )
        continue;
      const tree = fragmentTree(lower, [shell]);
      if (attached(tree, G.Upper, body))
        result.push({
          group: G.Lower,
          shells: [id],
          label: 'lower[' + id + ']',
          tree,
        });
    }
    return result.sort((a, b) => a.shells[0] - b.shells[0]);
  });
  return extended[0].length > 1 && extended[0].length === extended[1].length
    ? extended
    : sides;
}

function repairSide(
  body: Body,
  cuts: readonly ISectionCut[],
  configuration: MechConfiguration,
  fragments: readonly IFragment[],
  torso: ISectionCut,
  arm: ISectionCut,
  join: 'waist-rim' | 'flank-patch' = 'waist-rim',
): IFragmentRepair | undefined {
  const left = torso.section === S.LEFT_TORSO;
  const sign = left ? -1 : 1;
  const shoulder = arm.mode === Mode.REMOVE_SHELLS;
  // An outboard shell may belong to a hand or forearm. Claim it here
  // only on a unit whose arm consists of a single whole-shell selector.
  const chain = sectionSubtree(arm.section, configuration);
  if (
    torso.mode !== Mode.CLIP_AND_CAP ||
    (torso.bounds && !torso.clipBounds) ||
    (shoulder &&
      (arm.bounds ||
        cuts.some((c) => c !== arm && chain.includes(c.section)))) ||
    [arm, torso].some(
      (c) =>
        c.plane.normal[0] !== sign ||
        c.plane.normal[1] !== 0 ||
        c.plane.normal[2] !== 0,
    )
  )
    return;
  const inner = sign * torso.plane.point[0],
    outer = sign * arm.plane.point[0];
  if (
    inner <= 0 ||
    outer <= inner ||
    fragments.some(({ tree }) => {
      const { min, max } = tree.box;
      const near = sign * (left ? max.x : min.x),
        far = sign * (left ? min.x : max.x);
      return shoulder ? near <= outer : near <= inner || far >= outer;
    })
  )
    return;
  const shells = fragments.flatMap((f) => f.shells);
  const transfer = moveShells(body, G.Lower, shells, join);
  if (!transfer) return;
  const { surfaces, original, moved, triangles } = transfer;
  for (const cut of cuts) {
    if (cut === torso) continue;
    if (cut.group === G.Upper && cut.mode === Mode.REMOVE_SHELLS) {
      if (!sameSelection(body, surfaces, moved, cut, cut === arm)) return;
    } else {
      const sample = cut.group === G.Lower ? original : moved;
      if (segmentBodySurfaces(sample, [cut.section], [cut]).removedTriangles)
        return;
    }
  }
  const retained = (root: S) =>
    segmentBodySurfaces(body, sectionSubtree(root, configuration), cuts)
      .surfaces;
  const withoutArm = retained(arm.section),
    withoutTorso = retained(torso.section);
  if (
    fragments.some(
      (f) =>
        attached(f.tree, G.Upper, withoutArm) === shoulder ||
        attached(f.tree, G.Upper, withoutTorso),
    )
  )
    return;
  if (
    !shoulder &&
    segmentBodySurfaces(moved, [torso.section], [torso]).surfaces.length
  )
    return;
  return {
    surfaces,
    cuts,
    repairs: [
      { section: shoulder ? arm.section : torso.section, shells, triangles },
    ],
  };
}

/** Prove mirrored flanks separately against the intact source. Joining two
 * different arm selectors can shift their centroids, so never combine them. */
export function repairWaist(
  body: Body,
  cuts: readonly ISectionCut[],
  configuration: MechConfiguration,
  fragments: readonly IFragment[],
  one: (section: S) => ISectionCut | undefined,
): IFragmentRepair | undefined {
  if (!fragments.length && configuration === MechConfiguration.BIPED) {
    const patch = flankPatch(body);
    if (!patch) return;
    const left = patch.tree.box.max.x < 0;
    const torso = one(left ? S.LEFT_TORSO : S.RIGHT_TORSO);
    const arm = one(left ? S.LEFT_UPPER_ARM : S.RIGHT_UPPER_ARM);
    if (!torso || arm?.mode !== Mode.CLIP_AND_CAP) return;
    return repairSide(
      body,
      cuts,
      configuration,
      [patch],
      torso,
      arm,
      'flank-patch',
    );
  }
  const left = fragments.filter((f) => f.tree.box.max.x < 0);
  const right = fragments.filter((f) => f.tree.box.min.x > 0);
  if (left.length + right.length !== fragments.length) return;
  const both = left.length > 0 && right.length > 0;
  if (
    both &&
    cuts.some((c) => c.group === G.Upper && c.mode === Mode.REMOVE_SHELLS)
  )
    return;
  const sides = [left, right];
  const extended = both ? adjacentRims(body, sides) : sides;
  const repairs = [];
  for (const [i, side] of sides.entries()) {
    if (!side.length) continue;
    const torso = one(side === left ? S.LEFT_TORSO : S.RIGHT_TORSO);
    const arm = one(side === left ? S.LEFT_UPPER_ARM : S.RIGHT_UPPER_ARM);
    if (!torso || !arm) return;
    const result =
      repairSide(body, cuts, configuration, extended[i], torso, arm) ??
      (extended !== sides
        ? repairSide(body, cuts, configuration, side, torso, arm)
        : undefined);
    if (!result || !both) return result;
    repairs.push(...result.repairs);
  }
  const all = moveShells(
    body,
    G.Lower,
    repairs.flatMap((r) => r.shells),
    'waist-rim',
  );
  if (!all) return;
  return { surfaces: all.surfaces, cuts, repairs };
}
