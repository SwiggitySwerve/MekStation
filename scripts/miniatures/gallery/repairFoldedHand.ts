/**
 * A bent elbow can carry the palm inward past the shoulder. Follow the
 * connected finger, palm, forearm and shoulder shells without cutting
 * into the flank or making the fingers move with a leg.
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
import { MechConfiguration as Config } from '@/types/unit/BattleMechInterfaces';

import type { IFragmentRepair } from './repairFragments';

import { selectsExactly } from './cutsShell';
import { moveShells, sameSelection } from './moveShells';
import {
  envelope,
  movedShells,
  supportedHand,
  touchingShells,
} from './repairArm';
import { stripMesh, type IStripMesh } from './stripMesh';
import { attached, fragmentTree, type IFragment } from './verifyFragments';
import { createSectionGeometryCheck } from './verifySections';

type Shell = IStripMesh['shells'][number];

/** Follow the fingers and palm past the measured elbow, excluding any
 * cuff that reaches back alongside the torso. Verify the surviving support
 * with the actual renderer cuts. */
function forwardHand(
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  mesh: IStripMesh,
  triangles: number,
  torso: ISectionCut,
  arm: ISectionCut,
  forearm: ISectionCut,
  hand: ISectionCut,
): readonly ISectionCut[] | undefined {
  const sign = torso.plane.normal[0];
  const wall = sign * torso.plane.point[0];
  const tips = movedShells(mesh, triangles);
  const parts = mesh.shells.filter(
    (s) =>
      (sign < 0 ? -s.hi[0] : s.lo[0]) > wall &&
      s.lo[1] > 0 &&
      (forearm.plane.normal[2] === -1
        ? s.hi[2] < forearm.plane.point[2]
        : s.lo[1] > forearm.plane.point[1]),
  );
  const connected = touchingShells(mesh, parts, tips[0]);
  if (connected.size <= tips.length || !tips.every((s) => connected.has(s)))
    return;
  const fist = [...connected];
  if (fist.some((s) => s.triangles.some((t) => mesh.protectedFaces.has(t))))
    return;
  const bounds = envelope(fist);
  // The tips may curl inward, but their palm must reach the arm.
  if ((sign < 0 ? -bounds.lo[0] : bounds.hi[0]) < sign * arm.plane.point[0])
    return;
  for (const { bounds: limit } of [arm, torso]) {
    if (
      limit &&
      bounds.lo.some((lo, i) => lo < limit.lo[i] || bounds.hi[i] > limit.hi[i])
    )
      return;
  }
  const wrist: ISectionCut =
    hand.mode === Mode.REMOVE_SHELLS
      ? hand
      : {
          section: hand.section,
          group: G.Upper,
          mode: Mode.REMOVE_SHELLS,
          bounds,
          plane: { point: [0, bounds.lo[1], 0], normal: [0, 1, 0] },
        };
  const check = createSectionGeometryCheck(surfaces);
  if (
    !selectsExactly(surfaces, mesh, wrist, fist) ||
    [wrist, forearm, arm, torso].some((c) => check(c).length)
  )
    return;
  const revised =
    wrist === hand ? cuts : cuts.map((c) => (c === hand ? wrist : c));
  const tree = fragmentTree(mesh, fist);
  const supportedAfter = (root: ISectionCut) =>
    attached(
      tree,
      G.Upper,
      segmentBodySurfaces(
        surfaces,
        sectionSubtree(root.section, Config.BIPED),
        revised,
      ).surfaces,
    );
  // It must be attached to the forearm alone. No surviving torso plate,
  // leg, or opposite limb is allowed to support even one of the fingers.
  if (
    attached(tree, G.Lower, surfaces) ||
    !supportedAfter(wrist) ||
    [forearm, arm, torso].some(supportedAfter)
  )
    return;
  return revised;
}

export function repairFoldedHand(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  configuration: Config,
  fragments: readonly IFragment[],
  torso: ISectionCut,
  arm: ISectionCut,
  forearm: ISectionCut,
  hand: ISectionCut,
): IFragmentRepair | undefined {
  const shells = fragments.flatMap((f) => f.shells);
  const box = fragments[0].tree.box.clone();
  for (const f of fragments.slice(1)) box.union(f.tree.box);
  const sign = torso.plane.normal[0];
  const wall = sign * torso.plane.point[0];
  const outer = sign < 0 ? -box.min.x : box.max.x;
  const inner = sign < 0 ? -box.max.x : box.min.x;
  const shoulder = sign * arm.plane.point[0];
  const rim = box.max.z === groupBounds(body, G.Lower).hi[2];
  // Separate fingertips may meet only through the upper palm. Require
  // a complete opposing rim for every tip, all beyond the original wrist.
  const separate = fragments.length > 1;
  const whole = separate && hand.mode === Mode.REMOVE_SHELLS;
  const forward = separate || outer >= shoulder;
  if (
    separate &&
    (!rim || hand.plane.normal[1] !== 1 || box.min.y <= hand.plane.point[1])
  )
    return;
  if (
    configuration !== Config.BIPED ||
    shells.length < 2 ||
    (whole && arm.mode !== Mode.REMOVE_SHELLS) ||
    (!forward && arm.bounds) ||
    (forward &&
      !separate &&
      (hand.plane.normal[2] !== -1 ||
        box.min.y <= 0 ||
        box.min.z >= hand.plane.point[2] ||
        (!rim && inner >= shoulder))) ||
    [forearm, hand].some(
      (c) =>
        (whole
          ? c.mode !== Mode.REMOVE_SHELLS || c.clipBounds
          : c.mode !== Mode.CLIP_AND_CAP || !c.clipBounds) ||
        !c.bounds ||
        (!forward && outer >= (sign < 0 ? -c.bounds.hi[0] : c.bounds.lo[0])),
    )
  )
    return;
  const transfer = moveShells(
    body,
    G.Lower,
    shells,
    rim ? (forward ? 'arm-rim' : 'mixed-arm') : undefined,
  );
  if (!transfer) return;
  const { surfaces, original, moved, triangles } = transfer;
  // A weld can change centroids. Prove each selector independently so
  // removing descendants cannot mask a missed finger or extra armor.
  if (
    whole &&
    [hand, forearm, arm].some(
      (c) => !sameSelection(body, surfaces, moved, c, true),
    )
  )
    return;

  // A thigh selector may currently take a finger above the knee.
  // Never borrow geometry from a knee or foot, or from the other leg.
  const thigh = sign < 0 ? S.LEFT_THIGH : S.RIGHT_THIGH;
  const shin = cuts.find(
    (c) => c.section === (sign < 0 ? S.LEFT_SHIN : S.RIGHT_SHIN),
  );
  for (const cut of cuts) {
    if ([arm, torso, forearm, hand].includes(cut)) continue;
    if (cut.mode === Mode.REMOVE_SHELLS && cut.group === G.Upper) {
      if (!sameSelection(body, surfaces, moved, cut, false)) return;
      continue;
    }
    if (
      cut.group === G.Lower &&
      cut.section === thigh &&
      cut.plane.normal[2] === -1 &&
      shin?.group === G.Lower &&
      shin.plane.normal[2] === -1 &&
      box.min.z > shin.plane.point[2]
    )
      continue;
    const sample = cut.group === G.Lower ? original : moved;
    if (segmentBodySurfaces(sample, [cut.section], [cut]).removedTriangles)
      return;
  }

  const mesh = stripMesh(surfaces, G.Upper);
  if (forward) {
    const revised = forwardHand(
      surfaces,
      cuts,
      mesh,
      triangles,
      torso,
      arm,
      forearm,
      hand,
    );
    if (!revised) return;
    return {
      surfaces,
      cuts: revised,
      repairs: [{ section: hand.section, shells, triangles }],
    };
  }
  // Midpoints propose the two parts only. Check their actual contacts,
  // the selector used by the renderer and every transferred triangle.
  const axis = hand.plane.normal[2] === -1 ? 2 : 1;
  const direction = hand.plane.normal[axis];
  const beyond = (s: Shell, cut: ISectionCut) =>
    direction * ((s.lo[axis] + s.hi[axis]) / 2 - cut.plane.point[axis]) > 0;
  const reach = mesh.shells.filter(
    (s) => (sign < 0 ? -s.hi[0] : s.lo[0]) > wall && beyond(s, forearm),
  );
  const fist = reach.filter((s) => beyond(s, hand));
  const links = reach.filter((s) => !fist.includes(s));
  if (
    reach.some((s) => s.triangles.some((t) => mesh.protectedFaces.has(t))) ||
    !supportedHand(mesh, fist, links, surfaces, triangles)
  )
    return;
  const select = (cut: ISectionCut, parts: Shell[]): ISectionCut => ({
    section: cut.section,
    group: G.Upper,
    mode: Mode.REMOVE_SHELLS,
    plane: cut.plane,
    bounds: envelope(parts),
  });
  const elbow = select(forearm, reach);
  const wrist = select(hand, fist);
  const check = createSectionGeometryCheck(surfaces);
  if (
    !selectsExactly(surfaces, mesh, elbow, reach) ||
    !selectsExactly(surfaces, mesh, wrist, fist) ||
    [elbow, wrist, arm, torso].some((c) => check(c).length)
  )
    return;
  const revised = cuts.map((c) =>
    c === hand ? wrist : c === forearm ? elbow : c,
  );
  // The forearm must hang from the selected arm, never from a nearby
  // torso plate that will remain in the model after the arm is destroyed.
  const withoutArm = segmentBodySurfaces(
    surfaces,
    sectionSubtree(arm.section, configuration),
    revised,
  );
  if (attached(fragmentTree(mesh, links), G.Upper, withoutArm.surfaces)) return;
  return {
    surfaces,
    cuts: revised,
    repairs: [{ section: hand.section, shells, triangles }],
  };
}
