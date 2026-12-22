/**
 * Remove the JR7-F upper arm inside the flat outer wall of each shoulder,
 * so an arm loss does not leave a thin slab of the arm's shell standing
 * beside the capped torso. The same print's head cut is refined last.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { retainsStump } from './cutsNested';
import { jennerHeadCut } from './jennerHeadCut';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

const SIDES = [
  [S.LEFT_UPPER_ARM, S.LEFT_TORSO, S.LEFT_FOREARM, S.LEFT_HAND],
  [S.RIGHT_UPPER_ARM, S.RIGHT_TORSO, S.RIGHT_FOREARM, S.RIGHT_HAND],
] as const;
// The wall is a flat face of the print, hundreds of vertices on one plane.
const WALL_VERTICES = 64;

/** The inner face of the densest lateral plane of upper-body vertices
 * within one unit inboard of the arm cut, when that plane is a wall. */
function shoulderWall(
  surfaces: readonly IMiniatureSurface[],
  sign: number,
  reach: number,
  unit: number,
): number | undefined {
  const xs: number[] = [];
  for (const { group, positions: p } of surfaces)
    if (group === G.Upper)
      for (let i = 0; i < p.length; i += 3) {
        const x = sign * p[i];
        if (x > reach - unit && x < reach - unit / 8) xs.push(x);
      }
  xs.sort((a, b) => a - b);
  const width = unit / 50;
  let best = 0;
  let wall: number | undefined;
  for (let i = 0, j = 0; i < xs.length; i++) {
    while (j < xs.length && xs[j] - xs[i] <= width) j++;
    if (j - i > best) {
      best = j - i;
      wall = xs[i];
    }
  }
  return best >= WALL_VERTICES ? wall : undefined;
}

export function jennerArmCuts(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== 'jenner-jr7-f') return cuts;
  let top = 0;
  for (const { group, positions: p } of surfaces)
    if (group === G.Upper)
      for (let i = 2; i < p.length; i += 3) top = Math.max(top, p[i]);
  const unit = top / 100;
  let plan = cuts;
  for (const [root, torsoId, forearm, hand] of SIDES) {
    const upper = plan.filter((c) => c.section === root);
    const arm = upper[0];
    const torso = plan.find((c) => c.section === torsoId);
    if (
      upper.length !== 1 ||
      !torso ||
      arm.group !== G.Upper ||
      arm.mode !== SectionCutMode.CLIP_AND_CAP ||
      arm.bounds ||
      Math.abs(arm.plane.normal[0]) !== 1
    )
      continue;
    const sign = arm.plane.normal[0];
    const reach = sign * arm.plane.point[0];
    const wall = shoulderWall(surfaces, sign, reach, unit);
    if (wall === undefined) continue;
    const x = wall - unit / 8;
    if (x <= sign * torso.plane.point[0]) continue;
    const cut: ISectionCut = {
      ...arm,
      plane: { ...arm.plane, point: [sign * x, 0, 0] },
    };
    const next = plan.map((c) => (c === arm ? cut : c));
    const distal = next.filter(
      (c) => c.section === forearm || c.section === hand,
    );
    if (
      createSectionGeometryCheck(surfaces)(cut).length ||
      !retainsStump(surfaces, cut, distal) ||
      !closedCascade(surfaces, next, torso)
    )
      continue;
    plan = next;
  }
  return jennerHeadCut(modelId, surfaces, plan);
}
