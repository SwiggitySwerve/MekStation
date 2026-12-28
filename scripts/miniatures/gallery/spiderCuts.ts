/** @spec docs/miniature-weapon-mounts.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { shellCuts } from './shellCuts';

/** The helmet sits forward of the swept fins. Both arms bend across the sides. */
export const spiderCuts = shellCuts(
  'spider-original',
  (cut, { out, above }) => {
    const left = cut.section.startsWith('left-');
    const sign = left ? -1 : 1;
    switch (cut.section) {
      case S.LEFT_THIGH:
      case S.RIGHT_THIGH:
        return [out(sign * 5.5)];
      case S.LEFT_SHIN:
      case S.RIGHT_SHIN:
        return [out(sign * 5.5, undefined, [-1, left ? 33 : 29])];
      case S.LEFT_FOOT:
      case S.RIGHT_FOOT:
        return [out(sign * 5.5, undefined, [-1, 6.2])];
      case S.HEAD:
        return [above(77, 6, 8.3)];
      case S.LEFT_TORSO:
      case S.RIGHT_TORSO:
        // Keep the central spine. Above the cheeks, remove the rear tower
        // and the shoulder outboard of the helmet, including its lamp.
        return [
          out(sign * 2.3, [0, 100], [0, 77]),
          out(sign * 4.1, [-100, 0], [0, 77]),
          out(sign * 2.3, [-100, 0], [77, 101]),
          out(sign * 9.8, [0, 100], [77, 101]),
        ];
      case S.LEFT_UPPER_ARM:
      case S.RIGHT_UPPER_ARM:
        // Leave the wing behind the shoulder and the intake drum below it.
        return [out(sign * 9.8, [0, 100], [71.4, 101]), out(sign * 18.5)];
      case S.LEFT_FOREARM:
      case S.RIGHT_FOREARM:
        return [out(sign * 18.5)];
      case S.LEFT_HAND:
        return [out(-18.5, undefined, [0, 58.5])];
      case S.RIGHT_HAND:
        return [out(18.5, [16, 100])];
      default:
        return [cut];
    }
  },
);
