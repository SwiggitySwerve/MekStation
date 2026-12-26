/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { shellCuts } from './shellCuts';

/** The right fist is lowered. Each wrist leaves its socket on the forearm.
 * The raised knee plates sit in front of the axles, which stay on the thighs. */
export const bansheeCuts = shellCuts(
  'banshee-original',
  (cut, { above, out }) => {
    switch (cut.section) {
      case S.HEAD:
        return [above(89.2, 8, -6)];
      case S.LEFT_TORSO:
        return [out(-8)];
      case S.RIGHT_TORSO:
        return [out(8)];
      case S.LEFT_UPPER_ARM:
        return [out(-14)];
      case S.RIGHT_UPPER_ARM:
        return [out(14)];
      case S.LEFT_FOREARM:
        return [out(-18, undefined, [0, 68]), out(-18, [-4, 100], [0, 74])];
      case S.RIGHT_FOREARM:
        return [out(18, undefined, [0, 68])];
      case S.LEFT_HAND:
        return [out(-18, [11.5, 100])];
      case S.RIGHT_HAND:
        return [out(18, [6.65, 100])];
      case S.LEFT_THIGH:
        return [out(-6)];
      case S.RIGHT_THIGH:
        return [out(6)];
      case S.LEFT_SHIN:
        return [out(-6, undefined, [-1, 34]), out(-6, [6, 100], [-1, 41])];
      case S.RIGHT_SHIN:
        return [out(6, undefined, [-1, 34.8]), out(6, [4, 100], [-1, 40])];
      case S.LEFT_FOOT:
        return [out(-6, undefined, [-1, 15])];
      case S.RIGHT_FOOT:
        return [out(6, undefined, [-1, 15])];
      default:
        return [cut];
    }
  },
);
