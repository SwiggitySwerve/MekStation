/** @spec docs/miniature-weapon-mounts.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { shellCuts } from './shellCuts';

/** STK-3F. The nose projects between the torso collars. Each arm is a
 * single weapon pod. Its axle leaves with the pod, the collar stays. */
export const stalkerCuts = shellCuts(
  'stalker-original',
  (cut, { above, out }) => {
    // The outer cheek and inner torso arch have shell centres at 7.81 and 8.
    const headSide = 7.9;
    switch (cut.section) {
      case S.HEAD:
        return [above(64, headSide, 15)];
      case S.LEFT_TORSO:
        return [out(-headSide)];
      case S.RIGHT_TORSO:
        return [out(headSide)];
      case S.LEFT_UPPER_ARM:
        return [out(-14.75)];
      case S.RIGHT_UPPER_ARM:
        return [out(14.75)];
      case S.LEFT_THIGH:
      case S.RIGHT_THIGH: {
        // Both legs turn inward below the pelvis.
        const side = cut.section === S.LEFT_THIGH ? -1 : 1;
        return [out(side * 9), out(side * 2, undefined, [-1, 48])];
      }
      case S.LEFT_SHIN:
        return [out(-2, undefined, [-1, 31])];
      case S.RIGHT_SHIN:
        return [out(2, undefined, [-1, 37])];
      case S.LEFT_FOOT:
        return [out(-2, undefined, [-1, 11])];
      case S.RIGHT_FOOT:
        return [out(2, undefined, [-1, 11])];
      default:
        return [cut];
    }
  },
);
