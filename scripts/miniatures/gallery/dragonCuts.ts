/** @spec docs/miniature-weapon-mounts.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { shellCuts } from './shellCuts';

/** DRG-1N. The right arm ends in the sleeve. Only the left has a hand. */
export const dragonCuts = shellCuts(
  'dragon-original',
  (cut, { at, half, out, whole, z }) => {
    switch (cut.section) {
      case S.HEAD:
        // Keep the collar behind the nape and the throat ahead of the brow.
        return [
          whole(
            { point: [0, 0, z(80)], normal: [0, 0, 1] },
            { lo: [at(-8), at(-9), z(80)], hi: [at(8), at(15), half.hi[2]] },
          ),
        ];
      case S.LEFT_TORSO:
        // The pack ribs sit closer to the center than the swept helmet fins.
        return [out(-5, undefined, [66, 81]), out(-9)];
      case S.RIGHT_TORSO:
        return [out(5, undefined, [66, 81]), out(9)];
      case S.LEFT_UPPER_ARM:
        return [out(-23)];
      case S.RIGHT_UPPER_ARM:
        return [out(23)];
      case S.LEFT_FOREARM:
        return [out(-23, undefined, [0, 66])];
      case S.RIGHT_FOREARM:
        return [out(23, undefined, [0, 68.5])];
      case S.LEFT_HAND:
        // Leave the wrist collar and underslung socket on the forearm.
        return [out(-23, [14.4, 100], [54, 70])];
      case S.LEFT_THIGH:
        return [out(-5, undefined, [-1, 48]), out(-13)];
      case S.RIGHT_THIGH:
        return [out(5, undefined, [-1, 48]), out(13)];
      case S.LEFT_SHIN:
        return [out(-5, undefined, [-1, 36])];
      case S.RIGHT_SHIN:
        // The leading knee is higher than the ribs behind it on the thigh.
        return [out(5, undefined, [-1, 38]), out(5, [18, 100], [-1, 46])];
      case S.LEFT_FOOT:
        return [out(-5, undefined, [-1, 11.1])];
      case S.RIGHT_FOOT:
        return [out(5, undefined, [-1, 14])];
      default:
        return [cut];
    }
  },
);
