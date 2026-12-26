/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { shellCuts } from './shellCuts';

/** AWS-8Q. The left hand is rolled outwards at the wrist. The knee axles
 * stay with the thighs while the overlapping knee guards follow the shins. */
export const awesomeCuts = shellCuts(
  'awesome-original',
  (cut, { at, z, out, above, whole }) => {
    switch (cut.section) {
      case S.HEAD:
        return [above(75, 6.5, -6)];
      case S.LEFT_TORSO:
        return [out(-9), out(-7, undefined, [65, 101])];
      case S.RIGHT_TORSO:
        return [out(9), out(7, undefined, [65, 101])];
      case S.LEFT_UPPER_ARM:
        return [out(-24.4)];
      case S.RIGHT_UPPER_ARM:
        return [out(24.4)];
      case S.LEFT_FOREARM:
        return [out(-24.4, undefined, [0, 65.1])];
      case S.RIGHT_FOREARM:
        return [out(24.4, undefined, [0, 63])];
      case S.LEFT_HAND:
        // The first knuckle sits beside the wrist band, behind the palm.
        return [out(-25, [15.5, 100]), out(-32, [11, 100])];
      case S.LEFT_THIGH:
        return [out(-5, undefined, [-1, 43])];
      case S.RIGHT_THIGH:
        return [out(5, undefined, [-1, 43])];
      case S.LEFT_SHIN:
        return [
          out(-5, undefined, [-1, 27.4]),
          out(-5, [6.1, 100], [-1, 33]),
          out(-21, undefined, [-1, 33]),
          out(-5, [1.5, 5], [31.2, 33]),
        ];
      case S.RIGHT_SHIN:
        return [
          out(5, undefined, [-1, 29]),
          out(5, [5, 100], [-1, 39.5]),
          out(22, undefined, [-1, 34]),
          // The return on the back of the knee fits inside the outer clevis.
          whole(
            { point: [0, 0, z(33.7)], normal: [0, 0, -1] },
            { lo: [at(13), at(0), z(31)], hi: [at(18), at(4), z(34)] },
          ),
        ];
      case S.LEFT_FOOT:
        return [out(-5, undefined, [-1, 14.5])];
      case S.RIGHT_FOOT:
        return [out(5, undefined, [-1, 14.5])];
      default:
        return [cut];
    }
  },
);
