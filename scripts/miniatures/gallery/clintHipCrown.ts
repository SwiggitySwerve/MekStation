/**
 * A Clint thigh ends at the hip waist under a thin crown plate in the upper
 * group. A leg cut only reaches the lower group, so name each plate from the
 * mesh for a second, upper-group cut on the same thigh.
 * Keep this module clear of the section verifier, which calls into it.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { hingedThighPlane, hipCrowns } from './bipedLegCuts';
import { selectsExactly } from './cutsShell';
import { stripMesh } from './stripMesh';
import { ShellContacts } from './stripSupports';

export const CLINT_CHASSIS = 'clint-clnt-2-3t';

/** The one upper-group cut that takes this thigh's crown and nothing else.
 * Only for the Clint body; callers check the chassis. */
export function clintHipCrown(
  body: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  section: S,
): ISectionCut | undefined {
  const left = section === S.LEFT_THIGH;
  if (!left && section !== S.RIGHT_THIGH) return;
  const thighs = cuts.filter(
    (c) => c.section === section && c.group === G.Lower,
  );
  const [thigh] = thighs;
  const lower = groupBounds(body, G.Lower);
  if (
    thighs.length !== 1 ||
    !lower.has ||
    thigh.mode !== Mode.CLIP_AND_CAP ||
    !thigh.bounds
  )
    return;
  const waist = lower.hi[2];
  const wall = left ? thigh.bounds.hi[0] : thigh.bounds.lo[0];
  // Only a whole thigh may take its crown: require the fitted hinge plane.
  const plane = hingedThighPlane(!left, wall, waist);
  if (
    plane.normal.some((n, i) => n !== thigh.plane.normal[i]) ||
    plane.point.some((n, i) => n !== thigh.plane.point[i])
  )
    return;
  const upper = stripMesh(body, G.Upper);
  const crowns = hipCrowns(upper, !left, wall, waist);
  const [crown] = crowns;
  if (
    crowns.length !== 1 ||
    crown.triangles.some((t) => upper.protectedFaces.has(t)) ||
    // A plate fixed to the torso, or carrying a stud, is not a bare crown.
    new ShellContacts(upper).neighbors(crown.id).length
  )
    return;
  const cut: ISectionCut = {
    section,
    group: G.Upper,
    mode: Mode.REMOVE_SHELLS,
    bounds: { lo: [...crown.lo], hi: [...crown.hi] },
    plane: { point: [0, 0, crown.hi[2]], normal: [0, 0, -1] },
  };
  if (selectsExactly(body, upper, cut, crowns)) return cut;
}
