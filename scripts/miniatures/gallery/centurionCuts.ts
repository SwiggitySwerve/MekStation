/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { shellCuts } from './shellCuts';

/** Centurion CN9-A. The left hand projects beyond its cuff. The right
 * forearm carries the complete gun housing and has no separate hand. */
export const centurionCuts = shellCuts(
  'centurion-original',
  (cut, { above, out }) => {
    switch (cut.section) {
      case S.HEAD:
        // The neck reaches between the two halves of the chest collar.
        return [above(84, 6.5, -10.9), above(81.1, 1.9, -5)];
      case S.LEFT_TORSO:
        // The launcher face is inboard of the side armor, ahead of the hatch.
        return [
          out(-10),
          out(-7, undefined, [84, 101]),
          out(-3, [9, 100], [70, 80]),
        ];
      case S.RIGHT_TORSO:
        return [out(10), out(7, undefined, [84, 101])];
      case S.LEFT_UPPER_ARM:
        // The feed behind the inner shoulder belongs to the torso.
        return [out(-15.5), out(-13.5, [-5, 100])];
      case S.RIGHT_UPPER_ARM:
        return [out(13.5)];
      case S.LEFT_FOREARM:
        return [
          out(-15.5, undefined, [0, 68.95]),
          out(-15.5, [-5, 100], [0, 71]),
        ];
      case S.RIGHT_FOREARM:
        return [out(16, undefined, [0, 68.9]), out(16, [-5, 100], [0, 72])];
      case S.LEFT_HAND:
        return [out(-15.5, [8.3, 100], [0, 67])];
      case S.LEFT_THIGH:
        return [out(-10)];
      case S.RIGHT_THIGH:
        return [out(10)];
      case S.LEFT_SHIN:
        return [out(-10, undefined, [-1, 35.6])];
      case S.RIGHT_SHIN:
        return [out(10, undefined, [-1, 32.5])];
      case S.LEFT_FOOT:
        // Include the band in front, keeping the piston collar with the shin.
        return [out(-10, undefined, [-1, 9]), out(-10, [6, 100], [-1, 12])];
      case S.RIGHT_FOOT:
        return [out(10, undefined, [-1, 11.1])];
      default:
        return [cut];
    }
  },
);
