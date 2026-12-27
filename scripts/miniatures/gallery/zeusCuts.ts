/** @spec docs/miniature-weapon-mounts.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { shellCuts } from './shellCuts';

/** ZEU-6S. The head projects in front of the collar. Its nape and two
 * aerials sit between the fixed louvers on top of the center torso. */
export const zeusCuts = shellCuts('zeus-original', (cut, { above, out }) => {
  switch (cut.section) {
    case S.HEAD:
      return [above(68, 5, 2), above(82, 7, 2), above(84, 2, -1)];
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
});
