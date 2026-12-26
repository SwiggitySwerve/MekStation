/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { shellCuts } from './shellCuts';

/** The raised right thigh and the left leg behind the body give each side its
 * own cuts. The hose and the strut at the right hip stay with the pelvis. */
export const vindicatorCuts = shellCuts(
  'vindicator-original',
  (cut, { at, z, half: { lo, hi }, whole, out, above }) => {
    // The left foot reaches past the middle, so its side starts at x 1.
    const leftLeg = (low: number, high: number) =>
      whole(
        { point: [at(1), 0, 0], normal: [-1, 0, 0] },
        { lo: [lo[0], lo[1], z(low)], hi: [at(1), hi[1], z(high)] },
      );
    switch (cut.section) {
      case S.HEAD:
        // The jaw hangs in front of the collar, as low as its upper edge.
        return [above(85.4, 15, -20), above(84.5, 15, 0)];
      case S.LEFT_TORSO:
        // The dark waist joint stands out below the chest.
        return [out(-5, undefined, [60, 84.8]), out(-15)];
      case S.RIGHT_TORSO:
        return [out(5, undefined, [60, 84.8]), out(15)];
      case S.LEFT_UPPER_ARM:
        // The pad on the open door stands out almost as far as the shoulder.
        return [out(-19)];
      case S.RIGHT_UPPER_ARM:
        return [out(17)];
      case S.LEFT_FOREARM:
        return [out(-19, undefined, [0, 66.2])];
      case S.RIGHT_FOREARM:
        return [out(17, undefined, [0, 66.6])];
      case S.LEFT_HAND:
        return [out(-19, [-0.2, 100], [0, 66.2])];
      case S.LEFT_THIGH:
        return [out(-5.4, undefined, [45.5, 101]), leftLeg(-1, 45.5)];
      case S.RIGHT_THIGH:
        return [
          out(6.1, [-5, 100]),
          // Below the strut.
          out(6.1, [-100, -5], [-1, 54]),
          // The inner plate of the thigh, below the hose.
          out(3, undefined, [-1, 46.3]),
        ];
      case S.LEFT_SHIN:
        return [leftLeg(-1, 34.7)];
      case S.RIGHT_SHIN:
        // The knee guard stands in front of the thigh.
        return [out(3, undefined, [-1, 36.6]), out(3, [16.2, 100], [-1, 46.3])];
      case S.LEFT_FOOT:
        return [leftLeg(-1, 10.3)];
      case S.RIGHT_FOOT:
        return [out(3, undefined, [-1, 10.8])];
      default:
        return [cut];
    }
  },
);
