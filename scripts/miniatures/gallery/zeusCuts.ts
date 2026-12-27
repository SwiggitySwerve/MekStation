/** @spec docs/miniature-weapon-mounts.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { shellCuts } from './shellCuts';

/** ZEU-6S. The head projects in front of the collar. Its nape and two
 * aerials sit between the fixed louvers on top of the center torso. */
export const zeusCuts = shellCuts(
  'zeus-original',
  (cut, { at, half, out, whole, z }) => {
    switch (cut.section) {
      case S.HEAD:
        // The plane slopes down toward the nose, taking all six panes and
        // both aerials together while leaving the collar on the torso.
        return [
          whole(
            { point: [0, 0, z(85.2)], normal: [0, Math.SQRT1_2, Math.SQRT1_2] },
            {
              lo: [at(-5), half.lo[1], half.lo[2]],
              hi: [at(7), half.hi[1], half.hi[2]],
            },
          ),
        ];
      case S.LEFT_TORSO:
      case S.RIGHT_TORSO: {
        const side = cut.section === S.LEFT_TORSO ? -1 : 1;
        return [out(side * 8), out(side * 5, [2, 100], [0, 81])];
      }
      case S.LEFT_UPPER_ARM:
        return [out(-16)];
      case S.RIGHT_UPPER_ARM:
        return [out(16)];
      case S.LEFT_FOREARM:
        return [out(-16, undefined, [0, 65])];
      case S.RIGHT_FOREARM:
        return [out(16, undefined, [0, 67.3])];
      case S.LEFT_THIGH:
        return [out(-10), out(-6, undefined, [-1, 40])];
      case S.RIGHT_THIGH:
        return [out(11)];
      case S.LEFT_SHIN:
        return [out(-6, undefined, [-1, 34.5])];
      case S.RIGHT_SHIN:
        return [out(11, undefined, [-1, 36.5])];
      case S.LEFT_FOOT:
        return [out(-6, undefined, [-1, 15.1])];
      case S.RIGHT_FOOT:
        // The toe points up. Take the rocker, leaving its upper links on the shin.
        return [out(11, undefined, [-1, 9.5]), out(11, [10, 100], [-1, 13.5])];
      default:
        return [cut];
    }
  },
);
