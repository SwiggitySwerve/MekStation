/**
 * Some biped conversions assign hip caps or leg armor to the upper pose.
 * Move only isolated shells with support proved by the actual leg cuts.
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
  legChainsForConfiguration,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { IFragmentRepair } from './repairFragments';

import { crosses } from '../mounts/checks';
import { moveShells, sameSelection } from './moveShells';
import { repairJump } from './repairJump';
import { stripMesh, StripEdits } from './stripMesh';
import {
  attached,
  fragmentTree,
  supportedFragments,
  type IFragment,
} from './verifyFragments';
import { countOpenSeams } from './verifySeams';

type Body = readonly IMiniatureSurface[];
type LegCut = ISectionCut & {
  readonly bounds: NonNullable<ISectionCut['bounds']>;
};
interface ILeg {
  readonly thigh: LegCut;
  readonly shin: LegCut;
  readonly foot: LegCut;
}

/** A lone guard spanning the knee must wrap the end of a separate
 * shin, with no second support. It cannot be a stripe on a solid leg. */
function wrapsShin(body: Body, f: IFragment, { shin, foot }: ILeg) {
  if (shin.mode !== Mode.CLIP_AND_CAP || f.shells.length !== 1) return false;
  const mesh = stripMesh(body, G.Lower);
  const { min, max } = f.tree.box;
  const sources = mesh.shells.filter(
    (s) =>
      s.lo.every(
        (v, k) => v <= max.getComponent(k) && s.hi[k] >= min.getComponent(k),
      ) && crosses(f.tree, fragmentTree(mesh, [s])),
  );
  if (sources.length !== 1) return false;
  const { lo, hi } = sources[0];
  return (
    lo[2] > groupBounds(body, G.Lower).lo[2] &&
    lo[2] < foot.plane.point[2] &&
    hi[2] > shin.plane.point[2] &&
    hi[2] < max.z
  );
}

function closedGuard(moved: Body, shin: LegCut, stump: Body) {
  const clip = segmentBodySurfaces(moved, [shin.section], [shin]);
  if (
    !clip.removedTriangles ||
    !clip.capTriangles ||
    countOpenSeams(moved, clip.surfaces, [shin])
  )
    return false;
  const mesh = stripMesh(clip.surfaces, G.Lower);
  return (
    mesh.shells.length === 1 &&
    attached(fragmentTree(mesh, mesh.shells), G.Lower, stump)
  );
}

/** Prove ownership before moving anything. A cap is at the conversion
 * waist and must close a real seam. A free plate must be clear of the
 * foot, inside one leg's lane and have support for every surviving cut. */
function legAttachments(
  body: Body,
  guards: readonly IFragment[],
  legs: readonly ILeg[],
) {
  const waist = groupBounds(body, G.Lower).hi[2];
  const checks = legs.flatMap(({ thigh, shin, foot }) => [thigh, shin, foot]);
  const [a, b] = legs.map((l) => l.thigh.bounds);
  if (![0, 1].some((k) => a.hi[k] <= b.lo[k] || b.hi[k] <= a.lo[k])) return;
  const retained = new Map<LegCut, Body>();
  const after = (c: LegCut) => {
    let remaining = retained.get(c);
    if (!remaining) {
      remaining = segmentBodySurfaces(body, [c.section], [c]).surfaces;
      retained.set(c, remaining);
    }
    return remaining;
  };
  const upper = stripMesh(body, G.Upper);
  const owners = new Map<LegCut, number[]>();
  let wrap: { cut: LegCut; stump: Body } | undefined;
  for (const f of guards) {
    const { min, max } = f.tree.box;
    const matches = legs.filter(
      (l) => !attached(f.tree, G.Lower, after(l.thigh)),
    );
    if (!matches.length) continue;
    if (matches.length !== 1) return;
    const { thigh, shin, foot } = matches[0];
    if (
      [thigh, shin, foot].some(
        ({ bounds: { lo, hi } }) =>
          min.x < lo[0] || max.x > hi[0] || min.y < lo[1] || max.y > hi[1],
      )
    )
      return;
    const below = max.z < shin.plane.point[2];
    if (min.z === waist) {
      if (thigh.mode !== Mode.REMOVE_SHELLS) return;
    } else {
      if (max.z >= waist || min.z <= foot.plane.point[2]) return;
      if (!below && min.z <= shin.plane.point[2]) {
        if (guards.length !== 1 || !wrapsShin(body, f, matches[0])) return;
        wrap = { cut: shin, stump: after(shin) };
      }
    }
    // A cluster's box can contain unrelated details. Every separate
    // piece must actually touch the leg, and lose exactly that support.
    for (const id of f.shells) {
      const tree =
        f.shells.length === 1
          ? f.tree
          : fragmentTree(upper, [upper.shells[id]]);
      if (!attached(tree, G.Lower, body)) return;
      for (const c of checks) {
        const shouldStay = c !== thigh && (!below || c !== shin);
        if (attached(tree, G.Lower, after(c)) !== shouldStay) return;
      }
    }
    const owner = below ? shin : thigh;
    const ids = owners.get(owner) ?? [];
    ids.push(...f.shells);
    owners.set(owner, ids);
  }
  if (!owners.size) return;
  return { owners, wrap, upper, waist, checks };
}

/** Keep the original shell ids for every transfer. Append only the
 * geometry after the move, then remove the originals in one operation. */
function wholeDetails(
  body: Body,
  cuts: readonly ISectionCut[],
  guards: readonly IFragment[],
  legs: readonly ILeg[],
): IFragmentRepair | undefined {
  const plan = legAttachments(body, guards, legs);
  if (!plan) return;
  const { owners, wrap, upper, waist, checks } = plan;
  const edits = new StripEdits(upper);
  const extra: ISectionCut[] = [];
  const repairs = [];
  // Append each set separately to prove it cannot alter the selection
  // of a previously checked cap. A weld may move the hip centroid.
  let updated: Body = body;
  for (const c of checks) {
    const shells = owners.get(c);
    if (!shells) continue;
    const selected = shells.flatMap((id) => upper.shells[id].triangles);
    if (!edits.remove(selected)) return;
    const moved: IMiniatureSurface[] = [];
    for (const rim of [true, false]) {
      const ids = shells.filter(
        (id) => (upper.shells[id].lo[2] === waist) === rim,
      );
      if (!ids.length) continue;
      const transfer = moveShells(
        body,
        G.Upper,
        ids,
        rim ? 'leg-rim' : undefined,
      );
      if (!transfer) return;
      moved.push(...transfer.moved);
    }
    const next = [...updated, ...moved];
    for (const cut of [...checks, ...extra]) {
      const removes =
        cut === c || legs.some((l) => l.shin === c && l.thigh === cut);
      if (cut.mode === Mode.REMOVE_SHELLS) {
        if (sameSelection(updated, next, moved, cut, removes)) continue;
        // A plate above the thigh plane can have all its support on the
        // removed leg. Never widen that plane or mask a shifted rim alone.
        if (
          cut !== c ||
          !legs.some((l) => l.thigh === cut) ||
          !shells.some(
            (id) =>
              upper.shells[id].hi[2] < waist &&
              upper.shells[id].hi[2] > cut.plane.point[2],
          )
        )
          return;
        const { lo, hi } = groupBounds(moved, G.Lower);
        const detail: ISectionCut = {
          ...cut,
          bounds: { lo, hi },
          plane: { point: [0, 0, hi[2]], normal: cut.plane.normal },
        };
        if (!sameSelection(updated, next, moved, cut, true, detail)) return;
        extra.push(detail);
      } else if (cut === wrap?.cut) {
        if (!closedGuard(moved, wrap.cut, wrap.stump)) return;
      } else {
        const result = segmentBodySurfaces(moved, [cut.section], [cut]);
        if (removes ? result.surfaces.length : result.removedTriangles) return;
      }
    }
    updated = next;
    repairs.push({ section: c.section, shells, triangles: selected.length });
  }
  return {
    surfaces: edits.apply(updated),
    cuts: extra.length ? [...cuts, ...extra] : cuts,
    repairs,
  };
}

/** Require the complete set of lower selectors before moving any detail.
 * Mirrored plates crossing a knee require a second, paired proof. */
export function repairLegs(
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  configuration: MechConfiguration,
  candidates?: readonly IFragment[],
): IFragmentRepair | undefined {
  if (configuration !== MechConfiguration.BIPED) return;
  if (!surfaces.some((s) => s.group === G.Upper))
    return repairJump(surfaces, cuts);
  const guards = (candidates ?? supportedFragments(surfaces)).filter(
    (f) => f.group === G.Upper,
  );
  if (!guards.length) return;
  const chains = legChainsForConfiguration(configuration);
  const one = (id: S) => {
    const matches = cuts.filter((c) => c.section === id);
    const [cut] = matches;
    if (
      matches.length !== 1 ||
      !cut.bounds ||
      cut.group !== G.Lower ||
      cut.plane.normal[0] !== 0 ||
      cut.plane.normal[1] !== 0 ||
      cut.plane.normal[2] !== -1
    )
      return;
    return { ...cut, bounds: cut.bounds };
  };
  const legs: ILeg[] = [];
  for (const chain of chains) {
    const thigh = one(chain.thigh),
      shin = one(chain.shin),
      foot = one(chain.foot);
    if (
      !thigh ||
      !shin ||
      !foot ||
      [thigh, shin, foot].some(
        (c) => c.mode === Mode.CLIP_AND_CAP && !c.clipBounds,
      ) ||
      foot.plane.point[2] >= shin.plane.point[2] ||
      shin.plane.point[2] >= thigh.plane.point[2]
    )
      return;
    legs.push({ thigh, shin, foot });
  }
  const whole = wholeDetails(surfaces, cuts, guards, legs);
  if (whole) return whole;
  return pairedGuards(surfaces, cuts, guards, legs);
}

/** A stride can split the feet front to back, with both hips projecting
 * into one lane. Require a separate left and right lane down to the sole. */
function pairedGuards(
  surfaces: Body,
  cuts: readonly ISectionCut[],
  guards: readonly IFragment[],
  legs: readonly ILeg[],
): IFragmentRepair | undefined {
  if (guards.length !== 2 || guards.some((f) => f.shells.length !== 1)) return;
  const sides = [];
  for (const { thigh, shin, foot } of legs) {
    if (
      thigh.mode !== Mode.REMOVE_SHELLS ||
      shin.mode !== Mode.CLIP_AND_CAP ||
      foot.mode !== Mode.CLIP_AND_CAP
    )
      return;
    const left = thigh.section === S.LEFT_THIGH;
    const guard = guards.find(({ tree: { box } }) =>
      left ? box.max.x < 0 : box.min.x > 0,
    );
    if (!guard) return;
    const { min, max } = guard.tree.box;
    const { lo, hi } = thigh.bounds;
    if (
      [shin, foot].some(
        (c) => c.bounds.lo[0] !== lo[0] || c.bounds.hi[0] !== hi[0],
      ) ||
      [thigh, shin, foot].some(
        (c) => c.bounds.lo[1] > min.y || c.bounds.hi[1] < max.y,
      ) ||
      min.x < lo[0] ||
      max.x > hi[0] ||
      min.z <= foot.plane.point[2] ||
      max.z >= hi[2] ||
      min.z >= shin.plane.point[2] ||
      max.z <= shin.plane.point[2]
    )
      return;
    sides.push({ guard, thigh, shin });
  }
  if (sides[0].thigh.bounds.hi[0] !== sides[1].thigh.bounds.lo[0]) return;
  const pair = moveShells(
    surfaces,
    G.Upper,
    guards.flatMap((f) => f.shells),
  );
  if (!pair) return;
  const repairs = [];
  for (const [i, { guard, thigh, shin }] of sides.entries()) {
    // A surviving brace can still support this part. No other support may
    // disappear, and the leg selector must remove exactly its own guard.
    const after = segmentBodySurfaces(
      surfaces,
      [thigh.section],
      [thigh],
    ).surfaces;
    if (
      attached(guard.tree, G.Lower, after) ||
      !attached(sides[1 - i].guard.tree, G.Lower, after)
    )
      return;
    const { removedTriangles } = segmentBodySurfaces(
      pair.moved,
      [thigh.section],
      [thigh],
    );
    if (!removedTriangles) return;
    // The part of the guard above the knee must still touch the stump
    // after loss of only the shin. Check against the original leg alone.
    const stump = segmentBodySurfaces(
      surfaces,
      [shin.section],
      [shin],
    ).surfaces;
    if (!attached(guard.tree, G.Lower, stump)) return;
    repairs.push({
      section: thigh.section,
      shells: guard.shells,
      triangles: removedTriangles,
    });
  }
  if (repairs[0].triangles + repairs[1].triangles !== pair.triangles) return;
  return { surfaces: pair.surfaces, cuts, repairs };
}
