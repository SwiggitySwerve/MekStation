/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { shellCuts } from './shellCuts';

/** The canopy projects down over the breastplate. The right arm holds the
 * receiver out in front, while the left hand hangs below its machine gun bay. */
export const battleMasterCuts = shellCuts(
  'battlemaster-original',
  (cut, { above, out }) => {
    switch (cut.section) {
      case S.HEAD:
        return [above(75, 6.5, -9.5), above(69, 6.5, 6.5)];
      case S.LEFT_TORSO:
        return [out(-6.5)];
      case S.RIGHT_TORSO:
        return [out(6.5)];
      case S.LEFT_UPPER_ARM:
        return [out(-20)];
      case S.RIGHT_UPPER_ARM:
        return [out(20)];
      case S.LEFT_FOREARM:
        return [out(-20, undefined, [0, 62])];
      case S.RIGHT_FOREARM:
        return [out(20, [7, 100])];
      case S.LEFT_HAND:
        return [out(-20, undefined, [0, 51.15])];
      case S.RIGHT_HAND:
        return [out(20, [16.7, 100])];
      case S.LEFT_THIGH:
        // The thigh pivots sit immediately under the side skirts.
        return [out(-5, undefined, [-1, 47.2])];
      case S.RIGHT_THIGH:
        return [out(5, undefined, [-1, 47.2])];
      case S.LEFT_SHIN:
        // Take the high front knee guards with the shins. Leave the axles
        // on the thighs, behind the guards.
        return [out(-5, undefined, [-1, 21.5]), out(-5, [9, 100], [-1, 31.5])];
      case S.RIGHT_SHIN:
        return [
          out(5, undefined, [-1, 19.3]),
          out(5, [-5, 100], [-1, 27]),
          out(18, undefined, [-1, 22]),
        ];
      case S.LEFT_FOOT:
        return [out(-5, undefined, [-1, 8.5])];
      case S.RIGHT_FOOT:
        return [out(5, undefined, [-1, 7.55])];
      default:
        return [cut];
    }
  },
);
