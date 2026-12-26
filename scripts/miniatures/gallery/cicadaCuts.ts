/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { shellCuts } from './shellCuts';

/** Walking CDA-2A. The side shields are complete arms. The two reverse
 * knees sit at different heights, with the right hock behind its thigh. */
export const cicadaCuts = shellCuts(
  'cicada-original',
  (cut, { above, out }) => {
    switch (cut.section) {
      case S.HEAD:
        return [above(79.4, 14, -7)];
      case S.LEFT_TORSO:
        // Include the lower keel behind the cockpit, clear of the rear hood.
        return [out(-14), out(-9, [-12, -3], [66, 75])];
      case S.RIGHT_TORSO:
        return [out(14), out(9, [-12, -3], [66, 75])];
      case S.LEFT_UPPER_ARM:
        return [out(-24)];
      case S.RIGHT_UPPER_ARM:
        return [out(24)];
      case S.LEFT_THIGH:
        return [out(-11.6)];
      case S.RIGHT_THIGH:
        // The forward toe turns inward below the hip bearing.
        return [out(12), out(8, undefined, [-1, 15])];
      case S.LEFT_SHIN:
        return [out(-9, undefined, [-1, 40])];
      case S.RIGHT_SHIN:
        return [out(9, undefined, [-1, 43]), out(9, [-50, -16], [43, 49])];
      case S.LEFT_FOOT:
        return [out(-10, undefined, [-1, 15])];
      case S.RIGHT_FOOT:
        return [out(9, undefined, [-1, 11.4])];
      default:
        return [cut];
    }
  },
);
