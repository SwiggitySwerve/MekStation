/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { shellCuts } from './shellCuts';

/** The right fist points down while the left one points forward. The hatchet
 * must leave with the fingers, including the pommel below the cuff. */
export const hatchetmanCuts = shellCuts(
  'hatchetman-original',
  (cut, { above, out }) => {
    switch (cut.section) {
      case S.HEAD:
        // The swept hood extends over the pack, with the visor ahead of the collar.
        return [above(80.8, 10.5, -10), above(89, 10.5, -22)];
      case S.LEFT_TORSO:
        // The pods straddle the flared breastplates, with the tank and vent behind.
        return [
          out(-16.5),
          out(-9.55, undefined, [0, 79]),
          out(-5.3, [-23, -9], [0, 86]),
          out(-8, [-23, 0], [0, 74]),
        ];
      case S.RIGHT_TORSO:
        return [
          out(16.5),
          out(9.55, undefined, [0, 79]),
          out(5.3, [-23, -9], [0, 86]),
          out(8, [-23, 0], [0, 74]),
        ];
      case S.LEFT_UPPER_ARM:
        return [out(-20.5)];
      case S.RIGHT_UPPER_ARM:
        return [out(20.5)];
      case S.LEFT_FOREARM:
        return [out(-20.5, undefined, [0, 72])];
      case S.RIGHT_FOREARM:
        return [out(20.5, undefined, [0, 72])];
      case S.LEFT_HAND:
        // The forward laser ends below the empty hand and stays on the forearm.
        return [out(-20.5, [15.1, 100], [63.5, 73])];
      case S.RIGHT_HAND:
        // Take the fingers below the upper cuff bolt, the head beyond it and the low pommel.
        return [
          out(20.5, [11.3, 100], [0, 52]),
          out(20.5, [16, 100]),
          out(20.5, undefined, [0, 46]),
        ];
      case S.LEFT_THIGH:
        return [out(-5, undefined, [-1, 54])];
      case S.RIGHT_THIGH:
        return [out(5, undefined, [-1, 54])];
      case S.LEFT_SHIN:
        return [out(-5, undefined, [-1, 36.4])];
      case S.RIGHT_SHIN:
        return [out(5, undefined, [-1, 39])];
      case S.LEFT_FOOT:
        return [out(-5, undefined, [-1, 11])];
      case S.RIGHT_FOOT:
        return [out(5, undefined, [-1, 11])];
      default:
        return [cut];
    }
  },
);
