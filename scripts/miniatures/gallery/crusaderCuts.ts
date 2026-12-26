/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { shellCuts } from './shellCuts';

/** The left leg stands ahead of the right one and the right forearm is higher
 * than the left one, so each has its own heights. */
export const crusaderCuts = shellCuts(
  'crusader-original',
  (cut, { out, above }) => {
    switch (cut.section) {
      case S.HEAD:
        // The neck and the hatches beside the jaw stay with the chest.
        return [above(81.35, 7.8, -5)];
      case S.LEFT_TORSO:
        // The flanks sit closer to the middle than the sides of the helmet.
        return [out(-8.2), out(-3, undefined, [0, 75])];
      case S.RIGHT_TORSO:
        return [out(7.2), out(3, undefined, [0, 75])];
      case S.LEFT_UPPER_ARM:
        return [out(-19.2)];
      case S.RIGHT_UPPER_ARM:
        return [out(18)];
      case S.LEFT_FOREARM:
        return [out(-19.2, undefined, [0, 68])];
      case S.RIGHT_FOREARM:
        return [out(18, undefined, [0, 72])];
      case S.LEFT_HAND:
        // The fist reaches back into the launcher, which stays on the forearm.
        return [
          out(-19.2, [25, 100], [0, 68]),
          out(-19.2, [15.4, 25], [58, 63]),
        ];
      case S.RIGHT_HAND:
        return [out(18, [25, 100], [0, 72]), out(18, [15.4, 25], [62.2, 67.7])];
      case S.LEFT_THIGH:
        return [out(-3)];
      case S.RIGHT_THIGH:
        return [out(3)];
      case S.LEFT_SHIN:
        // The point of the knee guard stands in front of the thigh.
        return [out(-3, undefined, [-1, 41.5]), out(-3, [11, 100], [-1, 48])];
      case S.RIGHT_SHIN:
        return [out(3, undefined, [-1, 43])];
      case S.LEFT_FOOT:
        return [out(-3, undefined, [-1, 10.5])];
      case S.RIGHT_FOOT:
        return [out(3, undefined, [-1, 10.5])];
      default:
        return [cut];
    }
  },
);
