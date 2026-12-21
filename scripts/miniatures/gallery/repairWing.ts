/**
 * A winged biped can have separate inner and outer skins that cross the
 * normal cut planes. Keep the original shells, including the split vane
 * at the waist. A failed ownership check leaves the candidate unchanged.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { inBounds } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  legChainsForConfiguration,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IFragmentRepair } from './repairFragments';
import type { IFragment } from './verifyFragments';

import { legContacts, nestedLeg, selectLegShells } from './cutsLegSeams';
import { retainsStump } from './cutsNested';
import { openSeamOnly } from './cutsSeams';
import { selectsExactly } from './cutsShell';
import { moveShells, sameSelection } from './moveShells';
import { galleryBounds, stripMesh, type IStripMesh } from './stripMesh';
import { StripSupports } from './stripSupports';
import { createSectionGeometryCheck } from './verifySections';

type Body = readonly IMiniatureSurface[];
type Shell = IStripMesh['shells'][number];
type Cuts = ReadonlyMap<S, ISectionCut>;

function wingSide(
  body: Body,
  mesh: IStripMesh,
  torso: ISectionCut,
  arm: ISectionCut,
  waist: number,
) {
  const sign = arm.plane.normal[0];
  const wall = sign * torso.plane.point[0],
    shoulder = sign * arm.plane.point[0];
  if (
    Math.abs(sign) !== 1 ||
    torso.plane.normal[0] !== sign ||
    wall <= 0 ||
    shoulder <= wall ||
    torso.bounds ||
    arm.bounds ||
    arm.mode !== Mode.REMOVE_SHELLS
  )
    return;
  const outer = (s: Shell) => (sign < 0 ? -s.lo[0] : s.hi[0]);
  const inner = (s: Shell) => (sign < 0 ? -s.hi[0] : s.lo[0]);
  const side = mesh.shells.filter((s) => outer(s) > wall);
  const wings = side.filter((s) => outer(s) > shoulder);
  const roots = side.filter(
    (s) => s.lo[2] <= waist && s.hi[2] > waist && s.hi[1] < 0,
  );
  if (
    wings.length !== 2 ||
    !roots.length ||
    side.some(
      (s) =>
        inner(s) <= wall / 2 ||
        s.triangles.some((t) => mesh.protectedFaces.has(t)),
    )
  )
    return;
  const supports = new StripSupports(mesh);
  if (
    wings.some(
      (s) =>
        s.hi[1] >= 0 ||
        s.lo[2] <= waist ||
        inner(s) <= wall ||
        !roots.some((r) => supports.neighbors(s.id).includes(r.id)),
    )
  )
    return;
  // At lower detail the centroid of the lining can move inboard.
  // Shift the shoulder only as far as the outer edge of the housing.
  const casing = Math.max(...side.filter((s) => !wings.includes(s)).map(outer));
  if (casing <= wall || casing >= shoulder) return;
  const blade = [
    arm,
    { ...arm, plane: { ...arm.plane, point: [sign * casing, 0, 0] as const } },
  ].find((c) => selectsExactly(body, mesh, c, wings));
  const flank = { ...torso, mode: Mode.REMOVE_SHELLS };
  if (
    !blade ||
    !selectsExactly(body, mesh, flank, side) ||
    !retainsStump(body, flank, [blade]) ||
    !supports.accept(wings.flatMap((s) => s.triangles)) ||
    !supports.accept(
      side.filter((s) => !wings.includes(s)).flatMap((s) => s.triangles),
    )
  )
    return;
  return [flank, blade];
}

/** Keep the separated talons on the shoe. An inner and an outer calf
 * skin may have centers on opposite sides of the original knee cut. */
function talons(body: Body, cuts: Cuts) {
  const mesh = stripMesh(body, G.Lower);
  const check = createSectionGeometryCheck(body);
  const chains = legChainsForConfiguration(C.BIPED);
  const knee = Math.min(
    ...chains.map((c) => cuts.get(c.shin)?.plane.point[2] ?? NaN),
  );
  const result: ISectionCut[] = [];
  for (const ids of chains) {
    const thigh = cuts.get(ids.thigh),
      shin = cuts.get(ids.shin),
      foot = cuts.get(ids.foot);
    if (
      !thigh ||
      !shin ||
      !foot?.bounds ||
      thigh.mode !== Mode.REMOVE_SHELLS ||
      [thigh, shin, foot].some(
        (c) => c.group !== G.Lower || c.plane.normal[2] !== -1,
      ) ||
      !openSeamOnly(foot, check)
    )
      return;
    const bounds = foot.bounds,
      ankle = foot.plane.point[2],
      hip = thigh.plane.point[2];
    if (!(ankle < knee && knee < hip)) return;
    const distal = mesh.shells.filter(
      (s) =>
        s.hi[2] < (knee + hip) / 2 &&
        s.hi[0] > bounds.lo[0] &&
        s.lo[0] < bounds.hi[0],
    );
    if (
      distal.some(
        (s) =>
          !inBounds(...s.lo, bounds) ||
          !inBounds(...s.hi, bounds) ||
          s.triangles.some((t) => mesh.protectedFaces.has(t)),
      )
    )
      return;
    const shoe = distal.filter((s) => s.hi[2] < (ankle + knee) / 2);
    const calf = distal.filter((s) => !shoe.includes(s));
    if (!shoe.length || !calf.length) return;
    const reach = Math.max(...calf.map((s) => s.hi[1]));
    const tips = shoe
      .filter((s) => s.lo[1] > reach && s.hi[2] < ankle)
      .sort((a, b) => a.lo[0] - b.lo[0]);
    let count = 0,
      end = -Infinity;
    for (const s of tips) {
      if (s.lo[0] > end) count++;
      end = Math.max(end, s.hi[0]);
    }
    const { touches } = legContacts(mesh);
    const supports = new StripSupports(mesh);
    if (
      count !== 3 ||
      !calf.some((s) => s.lo[2] < ankle && shoe.some((t) => touches(s, t))) ||
      !supports.accept(shoe.flatMap((s) => s.triangles)) ||
      !supports.accept(calf.flatMap((s) => s.triangles))
    )
      return;
    const middle = selectLegShells(
      body,
      mesh,
      { ...shin, plane: { ...shin.plane, point: [0, 0, knee] } },
      distal,
      bounds,
      hip,
      check,
    );
    const sole = selectLegShells(body, mesh, foot, shoe, bounds, knee, check);
    if (
      !middle ||
      !sole ||
      !nestedLeg(body, middle, [sole]) ||
      !nestedLeg(body, thigh, [middle, sole])
    )
      return;
    result.push(middle, sole);
  }
  return result;
}

export function repairWing(
  body: Body,
  cuts: readonly ISectionCut[],
  configuration: C,
  loose: readonly IFragment[],
): IFragmentRepair | undefined {
  if (
    configuration !== C.BIPED ||
    cuts.some(
      (c) => c.section === S.LEFT_FOREARM || c.section === S.RIGHT_FOREARM,
    )
  )
    return;
  const byId = new Map(cuts.map((c) => [c.section, c]));
  const head = byId.get(S.HEAD);
  if (
    !head ||
    byId.size !== cuts.length ||
    head.group !== G.Upper ||
    !head.bounds ||
    !head.clipBounds ||
    head.plane.normal[1] !== 1 ||
    head.plane.point[1] <= 0
  )
    return;
  const waist = galleryBounds(body).lower.hi[2];
  const roots = loose.filter(
    (f) => f.tree.box.max.y < 0 && f.tree.box.max.z === waist,
  );
  if (roots.length !== 1) return;
  const [{ tree, shells }] = roots;
  const section = tree.box.min.x > 0 ? S.RIGHT_TORSO : S.LEFT_TORSO;
  if (tree.box.min.x <= 0 && tree.box.max.x >= 0) return;
  const transfer = moveShells(body, G.Lower, shells, 'wing-rim');
  if (!transfer) return;
  const { surfaces, moved, triangles } = transfer;
  const mesh = stripMesh(surfaces, G.Upper);
  const changed: ISectionCut[] = [];
  for (const [side, arm] of [
    [S.LEFT_TORSO, S.LEFT_UPPER_ARM],
    [S.RIGHT_TORSO, S.RIGHT_UPPER_ARM],
  ]) {
    const t = byId.get(side),
      a = byId.get(arm);
    if (!t || !a || t.group !== G.Upper || a.group !== G.Upper) return;
    const pair = wingSide(surfaces, mesh, t, a, waist);
    if (!pair) return;
    changed.push(...pair);
  }
  if (
    changed.some(
      (c) => !sameSelection(body, surfaces, moved, c, c.section === section),
    )
  )
    return;
  const legs = talons(surfaces, byId);
  if (!legs) return;
  const all = cuts.map(
    (c) => [...changed, ...legs].find((q) => q.section === c.section) ?? c,
  );
  const check = createSectionGeometryCheck(surfaces);
  // A forward visor can share the shell carrying the entire chest.
  // Preserve its measured cut and any existing seam report. Refuse
  // a transfer that changes that report or opens another section.
  const before = createSectionGeometryCheck(body)(head);
  const after = check(head);
  if (
    before.length !== after.length ||
    before.some((issue, i) => issue !== after[i]) ||
    all.some((c) => c !== head && check(c).length)
  )
    return;
  return {
    surfaces,
    cuts: all,
    repairs: [{ section, shells, triangles }],
  };
}
