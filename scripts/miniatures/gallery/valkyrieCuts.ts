/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { shellCuts } from './shellCuts';

/** The stride puts the two knees at different heights. */
export const valkyrieCuts = shellCuts(
  'valkyrie-original',
  (cut, { at, z, half, whole }) => {
    const beyond = (x: number, bounds?: ISectionCut['bounds']) =>
      whole({ point: [at(x), 0, 0], normal: [Math.sign(x), 0, 0] }, bounds);
    const below = (height: number, left: boolean, edge: number) =>
      whole(
        { point: [0, 0, z(height)], normal: [0, 0, -1] },
        {
          lo: [left ? half.lo[0] : at(edge), half.lo[1], half.lo[2]],
          hi: [left ? -at(edge) : half.hi[0], half.hi[1], z(height)],
        },
      );
    switch (cut.section) {
      case S.HEAD:
        // The chin hangs in front of the collar plate, so the plane tilts.
        return [
          whole(
            {
              point: [0, 0, z(90.56)],
              normal: [0, Math.sin(Math.PI / 12), Math.cos(Math.PI / 12)],
            },
            {
              lo: [at(-8.1), at(-8), z(86)],
              hi: [at(7.3), half.hi[1], half.hi[2]],
            },
          ),
        ];
      case S.LEFT_TORSO:
        // The corner block of the vent plate stands in front of this side.
        return [beyond(-4.7, { lo: half.lo, hi: [0, at(13), z(89.6)] })];
      case S.RIGHT_TORSO:
        return [
          beyond(4.5, {
            lo: half.lo,
            hi: [half.hi[0], half.hi[1], z(89.6)],
          }),
        ];
      case S.LEFT_UPPER_ARM:
        return [beyond(-15.9)];
      case S.RIGHT_UPPER_ARM:
        return [beyond(15.3)];
      case S.LEFT_FOREARM:
        return [below(67.4, true, 15.9)];
      case S.RIGHT_FOREARM:
        return [below(69.8, false, 15.3)];
      case S.LEFT_HAND:
        return [below(49.6, true, 15.9)];
      case S.LEFT_THIGH:
        return [beyond(-4.6)];
      case S.RIGHT_THIGH:
        // The tab on the front of the groin stands as far out as the heel.
        return [beyond(5.7, { lo: half.lo, hi: [half.hi[0], at(5.6), z(65)] })];
      case S.LEFT_SHIN:
        return [below(42.9, true, 0)];
      case S.RIGHT_SHIN:
        return [below(40, false, 0)];
      case S.LEFT_FOOT:
        return [below(10.7, true, 0)];
      case S.RIGHT_FOOT:
        return [below(11.5, false, 0)];
      default:
        return [cut];
    }
  },
);
