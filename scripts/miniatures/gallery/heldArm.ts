/**
 * Shared whole-shell selectors for a hand, wrist, upper arm and shoulder.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { SectionCutMode as Mode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { galleryCutPlan } from './cuts';
import type { IStripMesh } from './stripMesh';
import type { IGalleryGeometry } from './types';

import { selectsExactly } from './cutsShell';
import { envelope } from './repairArm';
import { createSectionGeometryCheck, closedCascade } from './verifySections';

type Body = readonly IMiniatureSurface[];
type Shell = IStripMesh['shells'][number];
type Plan = ReturnType<typeof galleryCutPlan>;

/** A raised fist is ahead of the arm, a lowered one below it. Select
 * the forearm center in the empty interval without slicing the cuff. */
export function forearmBounds(
  hand: readonly Shell[],
  forearm: Shell,
  arm: Shell,
): ISectionCut['bounds'] | undefined {
  const fist = envelope(hand);
  const bounds = envelope([forearm]);
  if (fist.lo[1] > arm.hi[1])
    return {
      lo: [bounds.lo[0], arm.hi[1], bounds.lo[2]],
      hi: [bounds.hi[0], fist.lo[1], bounds.hi[2]],
    };
  if (fist.hi[2] < arm.lo[2])
    return {
      lo: [bounds.lo[0], bounds.lo[1], fist.hi[2]],
      hi: [bounds.hi[0], bounds.hi[1], arm.lo[2]],
    };
}

/** Midpoints only propose cuts. Actual selection is by the engine's
 * triangle centroids and must take exactly the independent contact groups. */
function between(
  lower: readonly Shell[],
  upper: readonly Shell[],
  axis: number,
  fraction = 0.5,
) {
  const mid = (s: Shell) => (s.lo[axis] + s.hi[axis]) / 2;
  const a = Math.max(...lower.map(mid)),
    b = Math.min(...upper.map(mid));
  if (a < b) return a + (b - a) * fraction;
}

interface IArmGroups {
  readonly hand: readonly Shell[];
  readonly forearm: readonly Shell[];
  readonly arm: readonly Shell[];
  readonly shoulder: readonly Shell[];
  readonly braced?: boolean;
}

/** A raised right wrist can cross the elbow in Z, so separate it in
 * depth. Every cut must independently select its exact set of parts. */
export function heldArmCuts(
  surfaces: Body,
  mesh: IStripMesh,
  { hand, forearm, arm, shoulder, braced }: IArmGroups,
): ISectionCut[] | undefined {
  const branch = [...hand, ...forearm, ...arm, ...shoulder];
  if (
    mesh.group !== G.Upper ||
    [hand, forearm, arm, shoulder].some((parts) => !parts.length) ||
    new Set(branch).size !== branch.length
  )
    return;
  const rest = mesh.shells.filter((s) => !branch.includes(s));
  // A side brace has a dense outboard flange. Give it the wider share
  // of the gap and verify that the entire plate stays on the torso.
  const side = between(rest, branch, 0, braced ? 0.75 : 0.5),
    wrist = between(forearm, hand, 1),
    elbow = between([...hand, ...forearm], arm, 2),
    socket = between(arm, shoulder, 2);
  if (
    side === undefined ||
    wrist === undefined ||
    elbow === undefined ||
    socket === undefined
  )
    return;
  const { lo, hi } = groupBounds(surfaces, G.Upper);
  const box = (
    section: S,
    x: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
  ): ISectionCut => ({
    section,
    group: G.Upper,
    mode: Mode.REMOVE_SHELLS,
    plane: { point: [x, 0, 0], normal: [1, 0, 0] },
    bounds: { lo: [x, y0, z0], hi: [hi[0], y1, z1] },
  });
  const removed = [
    box(S.RIGHT_HAND, side, wrist, hi[1], lo[2], elbow),
    box(S.RIGHT_FOREARM, side, lo[1], wrist, lo[2], elbow),
    box(S.RIGHT_UPPER_ARM, side, lo[1], hi[1], elbow, socket),
    box(S.RIGHT_SHOULDER, side, lo[1], hi[1], socket, hi[2]),
  ];
  const groups = [hand, forearm, arm, shoulder];
  if (removed.some((cut, i) => !selectsExactly(surfaces, mesh, cut, groups[i])))
    return;

  const check = createSectionGeometryCheck(surfaces);
  if (!removed.some((c) => check(c).length)) return removed;
}

/** Preserve the rest of the chosen plan if its torso still seals once
 * the individual arm parts have left with it. */
export function heldArmPlan(
  surfaces: Body,
  geometry: IGalleryGeometry,
  cuts: readonly ISectionCut[],
  plan: Plan,
  side: S.LEFT_TORSO | S.RIGHT_TORSO = S.RIGHT_TORSO,
): Plan | undefined {
  const refined = [
    ...plan.refined.filter((c) => !cuts.some((r) => r.section === c.section)),
    ...cuts,
  ];
  const torso = refined.find((c) => c.section === side);
  if (torso && closedCascade(surfaces, refined, torso, geometry.configuration))
    return { seed: plan.seed, refined };
}
