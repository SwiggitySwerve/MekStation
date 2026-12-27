/** @spec docs/miniature-weapon-mounts.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { shellCuts } from './shellCuts';

/** GHR-5H. The launcher above the right shoulder turns with the helmet.
 * Each hip socket has a bearing on the pelvis side of the joint. */
export const grasshopperCuts = shellCuts(
  'grasshopper-original',
  (cut, { above, out }) => {
    switch (cut.section) {
      case S.HEAD:
        return [above(85.2, 13, -15)];
      case S.LEFT_TORSO:
      case S.RIGHT_TORSO: {
        const side = cut.section === S.LEFT_TORSO ? -1 : 1;
        return [out(side * 4.6, undefined, [0, 85.2]), out(side * 20)];
      }
      case S.LEFT_UPPER_ARM:
        return [out(-20)];
      case S.RIGHT_UPPER_ARM:
        return [out(20)];
      case S.LEFT_FOREARM:
        return [out(-20, undefined, [0, 73])];
      case S.RIGHT_FOREARM:
        return [out(20, undefined, [0, 73])];
      case S.LEFT_HAND:
        return [out(-20, [13.8, 100])];
      case S.RIGHT_HAND:
        return [out(20, [16.3, 100])];
      case S.LEFT_THIGH:
      case S.RIGHT_THIGH: {
        const side = cut.section === S.LEFT_THIGH ? -1 : 1;
        return [out(side * 10.5), out(side, undefined, [-1, 48])];
      }
      case S.LEFT_SHIN:
        return [out(-1, undefined, [-1, 34])];
      case S.RIGHT_SHIN:
        // The forward knee sits above the upper jet, and in front of it.
        return [out(1, undefined, [-1, 34]), out(1, [12, 100], [-1, 40])];
      case S.LEFT_FOOT:
        return [out(-1, undefined, [-1, 14])];
      case S.RIGHT_FOOT:
        return [out(1, undefined, [-1, 14])];
      default:
        return [cut];
    }
  },
);
