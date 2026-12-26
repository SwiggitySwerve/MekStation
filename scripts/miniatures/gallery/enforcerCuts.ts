/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { shellCuts } from './shellCuts';

/** The left leg stands ahead of the right one, so each has its own heights.
 * Belt, discs and hip core stay with the pelvis. */
export const enforcerCuts = shellCuts(
  'enforcer-original',
  (cut, { out, above }) => {
    switch (cut.section) {
      case S.HEAD:
        // The collar behind the head stays with the back.
        return [above(79, 12, -5)];
      case S.LEFT_TORSO:
        // The laser housing sits in the belly, close to the middle.
        return [out(-9), out(-4, [9, 100], [60, 67])];
      case S.RIGHT_TORSO:
        return [out(9), out(4, [9, 100], [60, 67.5])];
      case S.LEFT_UPPER_ARM:
        return [out(-19)];
      case S.RIGHT_UPPER_ARM:
        return [out(19)];
      case S.LEFT_FOREARM:
        return [out(-19, undefined, [0, 70.4])];
      case S.RIGHT_FOREARM:
        return [out(19, undefined, [0, 70.4])];
      case S.LEFT_THIGH:
        return [out(-9)];
      case S.RIGHT_THIGH:
        return [out(7.8)];
      case S.LEFT_SHIN:
        // The knee stands in front of the lowest vents of the thigh.
        return [out(-9, undefined, [-1, 32]), out(-9, [5, 100], [-1, 38.5])];
      case S.RIGHT_SHIN:
        return [out(7.8, undefined, [-1, 34])];
      case S.LEFT_FOOT:
        // The box on the instep reaches as high as the middle of the calf.
        return [out(-9, undefined, [-1, 9.6]), out(-9, [8, 100], [-1, 11.4])];
      case S.RIGHT_FOOT:
        return [out(7.8, undefined, [-1, 9.6]), out(7.8, [1, 100], [-1, 11.4])];
      default:
        return [cut];
    }
  },
);
