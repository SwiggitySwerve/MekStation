/** @spec docs/miniature-weapon-mounts.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { shellCuts } from './shellCuts';

/** QKD-4G. The raised left arm bends forward. Each laser seat stays on
 * its forearm when the hand is lost. */
export const quickdrawCuts = shellCuts(
  'quickdraw-original',
  (cut, { out, above }) => {
    switch (cut.section) {
      case S.HEAD:
        // Leave the jump jet plenums behind the helmet.
        return [above(85, 16, -10)];
      case S.LEFT_TORSO:
      case S.RIGHT_TORSO: {
        const side = cut.section === S.LEFT_TORSO ? -1 : 1;
        // The pack reaches in behind the spine. Keep the belt below it.
        return [
          out(side * 5.5, undefined, [65, 85]),
          out(side * 2.5, [-100, -10], [65, 89]),
          out(side * 19),
        ];
      }
      case S.LEFT_UPPER_ARM:
        return [out(-19)];
      case S.RIGHT_UPPER_ARM:
        return [out(19)];
      case S.LEFT_FOREARM:
        return [out(-19, [6, 100])];
      case S.RIGHT_FOREARM:
        return [out(19, undefined, [0, 68.65])];
      case S.LEFT_HAND:
        return [out(-19, [34, 100])];
      case S.RIGHT_HAND:
        return [out(19, [22, 100])];
      case S.LEFT_THIGH:
        return [out(-11)];
      case S.RIGHT_THIGH:
        return [out(11)];
      case S.LEFT_SHIN:
        return [out(-11, undefined, [-1, 37.9])];
      case S.RIGHT_SHIN:
        return [out(11, undefined, [-1, 37.9])];
      case S.LEFT_FOOT:
        return [out(-11, undefined, [-1, 13])];
      case S.RIGHT_FOOT:
        return [out(11, undefined, [-1, 13])];
      default:
        return [cut];
    }
  },
);
