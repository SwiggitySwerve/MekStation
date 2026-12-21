/**
 * A plane through the MAD-3R's shoulder clips both bearings and leaves
 * the inboard lip of the raised arm plate hanging above them.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { armNeighbors } from './armLinks';
import { retainsStump } from './cutsNested';
import { selectsExactly } from './cutsShell';
import { touchingShells } from './repairArm';
import { stripMesh } from './stripMesh';
import { StripSupports } from './stripSupports';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

export function marauderJointCuts(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== 'marauder-neutral') return cuts;
  const single = (section: S) => {
    const matches = cuts.filter((c) => c.section === section);
    if (matches.length === 1 && matches[0].group === G.Upper) return matches[0];
  };
  const arm = single(S.LEFT_UPPER_ARM);
  const elbow = single(S.LEFT_FOREARM);
  const torso = single(S.LEFT_TORSO);
  if (
    !arm ||
    arm.bounds ||
    arm.mode !== Mode.CLIP_AND_CAP ||
    arm.plane.normal[0] !== -1 ||
    !elbow ||
    !torso
  )
    return cuts;

  // The arm plate straddles the wall, rising above both bearing sleeves
  // and extending below them. Only the sleeves connect the arm to the hull.
  const mesh = stripMesh(surfaces, G.Upper);
  const x = arm.plane.point[0];
  const crossing = mesh.shells.filter((s) => s.lo[0] < x && s.hi[0] > x);
  if (crossing.length !== 3) return cuts;
  const plate = crossing.find((s) =>
    crossing.every((p) => p === s || (s.lo[2] < p.lo[2] && s.hi[2] > p.hi[2])),
  );
  if (!plate) return cuts;
  const limb = [plate, ...mesh.shells.filter((s) => s.hi[0] <= x)];
  const contacts = new StripSupports(mesh);
  const bearings = armNeighbors(mesh, contacts, limb);
  const whole = { ...arm, mode: Mode.REMOVE_SHELLS };
  const plan = cuts.map((c) => (c === arm ? whole : c));
  if (
    bearings.length !== 2 ||
    !bearings.every((s) => crossing.includes(s)) ||
    limb.some((s) => s.triangles.some((t) => mesh.protectedFaces.has(t))) ||
    touchingShells(mesh, limb, plate).size !== limb.length ||
    !contacts.accept(limb.flatMap((s) => s.triangles)) ||
    !selectsExactly(surfaces, mesh, whole, limb) ||
    createSectionGeometryCheck(surfaces)(whole).length ||
    !retainsStump(surfaces, whole, [elbow]) ||
    !closedCascade(surfaces, plan, torso)
  )
    return cuts;
  return plan;
}
