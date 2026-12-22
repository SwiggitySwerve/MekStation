/**
 * In a lowered firing stance the fist is in front of the sleeve, while
 * the angled socket and both of its guards hang below the fingertips.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IRemoval } from './types';

import { supportedShoulder } from './armLinks';
import { retainsStump } from './cutsNested';
import { selectsExactly } from './cutsShell';
import { splayedTriples } from './flankTriples';
import { supportedHand, envelope } from './repairArm';
import { stripMesh, type IStripMesh } from './stripMesh';
import { StripSupports } from './stripSupports';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

export function pitchedArmCuts(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  paired: readonly IRemoval[],
): readonly ISectionCut[] | undefined {
  if (
    paired.length !== 4 ||
    !splayedTriples(paired.filter((r) => r.openings === 3))
  )
    return;
  const gun = paired.find((r) => r.location === L.RIGHT_ARM);
  if (
    !gun?.axis ||
    gun.rear ||
    gun.axis.frame.forward[2] > -0.45 ||
    gun.center[0] <= 0
  )
    return;
  const single = (id: S) => {
    const set = cuts.filter((c) => c.section === id);
    if (
      set.length === 1 &&
      set[0].mode === Mode.CLIP_AND_CAP &&
      set[0].group === G.Upper
    )
      return set[0];
  };
  const torso = cuts.find(
    (c) =>
      c.section === S.RIGHT_TORSO &&
      c.plane.normal[0] === 1 &&
      c.plane.point[0] > 0,
  );
  const arm = single(S.RIGHT_UPPER_ARM),
    elbow = single(S.RIGHT_FOREARM),
    hand = single(S.RIGHT_HAND);
  if (
    !torso ||
    !arm ||
    !elbow ||
    !hand ||
    arm.plane.normal[0] !== 1 ||
    ![elbow, hand].every((c) => c.clipBounds && c.plane.normal[2] === -1) ||
    gun.center[2] >= hand.plane.point[2] ||
    hand.plane.point[2] >= elbow.plane.point[2]
  )
    return;
  const mesh = stripMesh(body, G.Upper);
  const contacts = new StripSupports(mesh);
  const side = mesh.shells.filter((s) => s.lo[0] > torso.plane.point[0]);
  const reach = side.filter((s) => s.lo[2] < elbow.plane.point[2]);
  const fist = reach.filter(
    (s) => s.lo[1] > gun.center[1] + gun.axis!.width / 2,
  );
  const links = reach.filter((s) => !fist.includes(s));
  if (fist.length < 2 || !supportedHand(mesh, fist, links, body, 0)) return;
  const shoulder = supportedShoulder(body, mesh, contacts, side, reach);
  if (
    !shoulder ||
    shoulder.parents.length !== 1 ||
    !shoulder.sockets.some((s) => s.lo[0] < 0 && s.hi[0] > 0)
  )
    return;
  const { limb } = shoulder;
  const check = createSectionGeometryCheck(body);
  const result = cuts.slice();
  const select = (
    source: ISectionCut,
    pieces: IStripMesh['shells'],
    plane: ISectionCut['plane'],
  ) => {
    const cut: ISectionCut = {
      section: source.section,
      group: G.Upper,
      mode: Mode.REMOVE_SHELLS,
      plane,
      bounds: envelope(pieces),
    };
    if (!selectsExactly(body, mesh, cut, pieces) || check(cut).length) return;
    result[result.indexOf(source)] = cut;
    return cut;
  };
  const parent = select(arm, limb, {
    point: envelope(limb).lo,
    normal: [1, 0, 0],
  });
  const forearm = select(elbow, reach, {
    point: envelope(reach).hi,
    normal: [0, 0, -1],
  });
  const palm = select(hand, fist, {
    point: envelope(fist).lo,
    normal: [0, 1, 0],
  });
  if (
    !parent ||
    !forearm ||
    !palm ||
    !retainsStump(body, parent, [forearm, palm]) ||
    !retainsStump(body, forearm, [palm]) ||
    ![torso, parent, forearm].every((c) => closedCascade(body, result, c))
  )
    return;
  return result;
}
