/** @spec docs/miniature-weapon-mounts.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { shellCuts } from './shellCuts';

/** The helmet sits forward of the swept fins. Both arms bend across the sides. */
export const spiderCuts = shellCuts(
  'spider-original',
  (cut, { out, above }) => {
    const left = cut.section.startsWith('left-');
    const sign = left ? -1 : 1;
    const chin = 80;
    const helmetSide = 6;
    const forearm = 19.8;
    switch (cut.section) {
      case S.LEFT_THIGH:
      case S.RIGHT_THIGH:
        return [out(sign * 5.5)];
      case S.LEFT_SHIN:
      case S.RIGHT_SHIN:
        return [out(sign * 5.5, undefined, [-1, left ? 35 : 31.5])];
      case S.LEFT_FOOT:
      case S.RIGHT_FOOT:
        return [out(sign * 5.5, undefined, [-1, 6.7])];
      case S.HEAD:
        // The central chest wall sits just behind the helmet's rear edge.
        return [above(chin, helmetSide, 8.8)];
      case S.LEFT_TORSO:
      case S.RIGHT_TORSO:
        // Keep the spine below the arches and the helmet between the cheeks.
        return [
          out(sign * 2.3, [0, 100], [0, chin]),
          out(sign * 4.1, [-100, 0], [0, chin]),
          out(sign * 2.3, [-100, 0], [chin, 101]),
          out(sign * helmetSide, [0, 100], [chin, 101]),
        ];
      case S.LEFT_UPPER_ARM:
      case S.RIGHT_UPPER_ARM:
        // The arm is forward of the wing and outboard of the intake drum.
        return [out(sign * 11.25, [0, 100])];
      case S.LEFT_FOREARM:
      case S.RIGHT_FOREARM:
        return [out(sign * forearm)];
      case S.LEFT_HAND:
        return [out(-forearm, undefined, [0, 62.3])];
      case S.RIGHT_HAND:
        return [out(forearm, [17, 100])];
      default:
        return [cut];
    }
  },
);
