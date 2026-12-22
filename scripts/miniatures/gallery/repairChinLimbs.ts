/**
 * Some bipeds have a broad shoulder yoke above a chin launcher, with one
 * arm and the opposite leg mirrored inward. Keep the source under review
 * even when the new seams can be closed on the actual artist castings.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IFragmentRepair } from './repairFragments';
import type { IRemoval } from './types';

import { correctCastMirror } from './castMirrors';
import { retainsStump } from './cutsNested';
import { openSeamOnly } from './cutsSeams';
import { selectsExactly } from './cutsShell';
import { moveShells, sameSelection } from './moveShells';
import { stripMesh, type IStripMesh } from './stripMesh';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Body = readonly IMiniatureSurface[];
type Shell = IStripMesh['shells'][number];

/** Move an entire forearm at its elbow. At the wrist leave the proximal
 * half intact and cut behind the open knuckle detail. The flank cut stays
 * in the shoulder casting, clear of the entire cockpit and both arms. */
function armCuts(
  body: Body,
  mesh: IStripMesh,
  parts: readonly Shell[],
  cuts: readonly ISectionCut[],
  sign: number,
  chest: number,
  flank: number,
) {
  const left = sign < 0;
  const one = (id: S) => cuts.find((c) => c.section === id);
  const torso = one(left ? S.LEFT_TORSO : S.RIGHT_TORSO);
  const arm = one(left ? S.LEFT_UPPER_ARM : S.RIGHT_UPPER_ARM);
  const forearm = one(left ? S.LEFT_FOREARM : S.RIGHT_FOREARM);
  const hand = one(left ? S.LEFT_HAND : S.RIGHT_HAND);
  if (
    !torso ||
    !arm ||
    !forearm ||
    !hand?.bounds ||
    [torso, arm, forearm, hand].some((c) => c.group !== G.Upper) ||
    torso.bounds ||
    torso.mode !== Mode.CLIP_AND_CAP ||
    torso.plane.normal[0] !== sign ||
    arm.mode !== Mode.REMOVE_SHELLS ||
    arm.plane.normal[0] !== sign ||
    !forearm.bounds ||
    forearm.plane.normal[1] !== 1 ||
    !hand.clipBounds ||
    hand.plane.normal[1] !== 1 ||
    !selectsExactly(body, mesh, arm, parts)
  )
    return;
  const limb = parts.find((s) => s.hi[1] > hand.plane.point[1] && s.lo[1] < 0);
  const shoulder = parts.find((s) => s.hi[1] < 0);
  if (
    !limb ||
    !shoulder ||
    limb.hi[2] <= shoulder.lo[2] ||
    limb.lo[1] >= shoulder.hi[1]
  )
    return;
  const y = limb.lo[1] + span(limb, 1) * 0.57;
  if (y <= forearm.plane.point[1] || y >= hand.plane.point[1]) return;
  const x = (sign * chest + (left ? limb.hi[0] : limb.lo[0])) / 2;
  const { lo, hi } = hand.bounds;
  const tip: ISectionCut = {
    ...hand,
    bounds: left
      ? { lo, hi: [x, hi[1], hi[2]] }
      : { lo: [x, lo[1], lo[2]], hi },
    plane: { point: [x, y, 0], normal: hand.plane.normal },
  };
  const elbow: ISectionCut = {
    section: forearm.section,
    group: forearm.group,
    mode: Mode.REMOVE_SHELLS,
    bounds: forearm.bounds,
    plane: { point: [0, 0, 0], normal: forearm.plane.normal },
  };
  const side: ISectionCut = {
    ...torso,
    plane: { point: [sign * flank, 0, 0], normal: torso.plane.normal },
  };
  const row = [side, arm, elbow, tip];
  const check = createSectionGeometryCheck(body);
  if (
    !selectsExactly(body, mesh, elbow, [limb]) ||
    row.some((c) => check(c).length || !closedCascade(body, row, c)) ||
    !retainsStump(body, side, [arm, elbow, tip]) ||
    !retainsStump(body, arm, [elbow, tip]) ||
    !retainsStump(body, elbow, [tip])
  )
    return;
  const wrist = segmentBodySurfaces(body, [tip.section], [tip]);
  const result = segmentBodySurfaces(body, [side.section], [side]);
  if (
    !wrist.capTriangles ||
    !result.capTriangles ||
    stripMesh(wrist.surfaces, G.Upper).shells.length !== mesh.shells.length ||
    stripMesh(result.surfaces, G.Upper).shells.length !==
      mesh.shells.length - parts.length
  )
    return;
  return [side, elbow, tip];
}

function evidence(shells: readonly Shell[]) {
  return {
    shells: shells.map((s) => s.id),
    triangles: shells.reduce((n, s) => n + s.triangles.length, 0),
  };
}

export function repairChinLimbs(
  body: Body,
  cuts: readonly ISectionCut[],
  configuration: C,
  paired: readonly IRemoval[],
): IFragmentRepair | undefined {
  if (
    configuration !== C.BIPED ||
    new Set(cuts.map((c) => c.section)).size !== cuts.length ||
    !paired.some(
      (r) =>
        !r.rear &&
        r.kind === 'wells' &&
        r.location === L.CENTER_TORSO &&
        r.face?.wells?.length,
    )
  )
    return;
  const one = (id: S) => cuts.find((c) => c.section === id);
  const a = one(S.LEFT_THIGH),
    b = one(S.RIGHT_THIGH);
  const axis = a?.bounds?.hi[0];
  if (
    !a ||
    !b ||
    axis === undefined ||
    axis !== b.bounds?.lo[0] ||
    [a, b].some((c) => c.group !== G.Lower || c.mode !== Mode.REMOVE_SHELLS)
  )
    return;
  const before = createSectionGeometryCheck(body);
  for (const id of [
    S.LEFT_TORSO,
    S.RIGHT_TORSO,
    S.LEFT_HAND,
    S.RIGHT_HAND,
    S.RIGHT_SHIN,
    S.RIGHT_FOOT,
  ]) {
    const cut = one(id);
    if (!cut || !openSeamOnly(cut, before)) return;
  }

  // The six small upper hip surfaces on the first affected print are
  // actually caps on the pelvis. Prove a unique complete rim on each
  // one and retain every hip face on loss of either thigh.
  const waist = groupBounds(body, G.Lower).hi[2];
  const original = stripMesh(body, G.Upper);
  const caps = original.shells.filter(
    (s) => s.lo[2] === waist && (s.hi[0] < axis || s.lo[0] > axis),
  );
  const contacts = new ShellContacts(original);
  const ids = caps.map((s) => s.id);
  if (
    !caps.length ||
    caps.some((s) => contacts.neighbors(s.id).some((id) => !ids.includes(id)))
  )
    return;
  const moved = moveShells(body, G.Upper, ids, 'leg-rim');
  if (
    !moved ||
    [a, b].some(
      (c) => !sameSelection(body, moved.surfaces, moved.moved, c, false),
    )
  )
    return;
  const upper = stripMesh(moved.surfaces, G.Upper);
  const glasses = upper.shells.filter((s) =>
    s.triangles.some((t) => upper.protectedFaces.has(t)),
  );
  if (glasses.length !== 1) return;
  const chest = Math.max(-glasses[0].lo[0], glasses[0].hi[0]);
  const left = upper.shells.filter((s) => s.hi[0] < -chest),
    right = upper.shells.filter((s) => s.lo[0] > chest);
  if (left.length !== 2 || right.length !== 2) return;
  const shoulders = Math.min(
    ...left.map((s) => -s.hi[0]),
    ...right.map((s) => s.lo[0]),
  );
  const flank = chest + (shoulders - chest) / 6;
  const arms = correctCastMirror(moved.surfaces, upper, left, right, 0);
  if (!arms) return;
  const lower = stripMesh(arms, G.Lower);
  const inverted = lower.shells.filter((s) => s.lo[0] > axis),
    upright = lower.shells.filter((s) => s.hi[0] < axis);
  if (lower.shells.length !== inverted.length + upright.length + 1) return;
  const surfaces = correctCastMirror(
    arms,
    lower,
    inverted,
    upright,
    axis,
    waist,
  );
  if (!surfaces) return;
  const changes = new Map<S, ISectionCut>();
  for (const sign of [-1, 1]) {
    const revised = armCuts(
      surfaces,
      upper,
      sign < 0 ? left : right,
      cuts,
      sign,
      chest,
      flank,
    );
    if (!revised) return;
    for (const c of revised) changes.set(c.section, c);
  }
  const updated = cuts.map((c) => changes.get(c.section) ?? c);
  const check = createSectionGeometryCheck(surfaces);
  if (
    updated.some(
      (c) =>
        c.group === G.Lower &&
        (check(c).length || !closedCascade(surfaces, updated, c)),
    )
  )
    return;
  return {
    surfaces,
    cuts: updated,
    repairs: [
      { section: S.PELVIS, ...evidence(caps) },
      { kind: 'inverted-arm', section: S.LEFT_UPPER_ARM, ...evidence(left) },
      { kind: 'inverted-leg', section: S.RIGHT_THIGH, ...evidence(inverted) },
    ],
    warnings: ['source-open-mirrored-limbs'],
  };
}
