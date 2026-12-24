/**
 * Section loss for the adapted Cyclops print: head, side torsos, arms and legs
 * are built as separate shells, so each leaves whole and no face is cut. The
 * fitter takes these planes from arm width and the visor, which fall through
 * this body's chest pods, helmet, pelvis and (at board detail) upper arms.
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { CUTS } from '../bodies/cyclops/layout';

export function cyclopsCuts(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== 'cyclops-lineart') return cuts;
  const upper = groupBounds(surfaces, G.Upper);
  const lower = groupBounds(surfaces, G.Lower);
  if (!upper.has || !lower.has) return cuts;
  const floor = lower.lo[2];
  // CUTS are percent of print height.
  const at = (percent: number) => (percent * (upper.hi[2] - floor)) / 100;
  const whole = (
    cut: ISectionCut,
    point: [number, number, number],
    normal: [number, number, number],
    bounds?: ISectionCut['bounds'],
  ): ISectionCut => ({
    section: cut.section,
    group: cut.group,
    mode: SectionCutMode.REMOVE_SHELLS,
    plane: { point, normal },
    ...(bounds ? { bounds } : {}),
  });
  const { sideTorso, upperArm, head, thigh } = CUTS;
  return cuts.map((cut) => {
    const { bounds } = cut;
    switch (cut.section) {
      case S.LEFT_TORSO:
        return whole(cut, [at(-sideTorso), 0, 0], [-1, 0, 0]);
      case S.RIGHT_TORSO:
        return whole(cut, [at(sideTorso), 0, 0], [1, 0, 0]);
      case S.LEFT_UPPER_ARM:
        return whole(cut, [at(-upperArm), 0, 0], [-1, 0, 0]);
      case S.RIGHT_UPPER_ARM:
        return whole(cut, [at(upperArm), 0, 0], [1, 0, 0]);
      case S.HEAD: {
        // The rear deck behind the box and the pod roofs beside it stay.
        const z = floor + at(head.z);
        return whole(cut, [0, 0, z], [0, 0, 1], {
          lo: [at(-head.halfWidth), at(head.back), z],
          hi: [at(head.halfWidth), upper.hi[1], upper.hi[2]],
        });
      }
      case S.LEFT_THIGH:
      case S.RIGHT_THIGH: {
        if (!bounds) return cut;
        const left = cut.section === S.LEFT_THIGH;
        const top = floor + at(thigh.z);
        return whole(cut, [0, 0, top], [0, 0, -1], {
          lo: [left ? bounds.lo[0] : at(thigh.x), bounds.lo[1], bounds.lo[2]],
          hi: [left ? at(-thigh.x) : bounds.hi[0], bounds.hi[1], top],
        });
      }
      default:
        return cut;
    }
  });
}
