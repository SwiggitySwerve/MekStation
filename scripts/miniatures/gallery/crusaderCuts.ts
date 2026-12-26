/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { shellCuts } from './shellCuts';

/** Cut between the centres of whole plates at both display sizes.
 * The body faces slightly left and carries the right arm higher. */
export const crusaderCuts = shellCuts(
  'crusader-original',
  (cut, { out, above }) => {
    switch (cut.section) {
      case S.HEAD:
        return [above(80.5, 8, -1)];
      case S.LEFT_TORSO:
        return [out(-8.15)];
      case S.RIGHT_TORSO:
        return [out(7.1)];
      case S.LEFT_UPPER_ARM:
        return [out(-14)];
      case S.RIGHT_UPPER_ARM:
        return [out(14)];
      case S.LEFT_FOREARM:
        return [out(-14, undefined, [-1, 65])];
      case S.RIGHT_FOREARM:
        return [out(14, undefined, [-1, 69])];
      case S.LEFT_HAND:
        // The socket stays on the arm when the fist comes off.
        return [out(-14, [18, 100])];
      case S.RIGHT_HAND:
        return [out(14, [18, 100])];
      case S.LEFT_THIGH:
        // The twelve waist joints stay with the pelvis.
        return [out(-4, undefined, [-1, 58])];
      case S.RIGHT_THIGH:
        return [out(4, undefined, [-1, 58])];
      case S.LEFT_SHIN:
        return [out(-4, undefined, [-1, 42.5])];
      case S.RIGHT_SHIN:
        return [out(4, undefined, [-1, 42.5])];
      case S.LEFT_FOOT:
        return [out(-4, undefined, [-1, 11])];
      case S.RIGHT_FOOT:
        return [out(4, undefined, [-1, 11])];
      default:
        return [cut];
    }
  },
);
