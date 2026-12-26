/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { shellCuts } from './shellCuts';

/** The shoulder shields hang on the upper arms. The level right forearm and
 * the stride give each side its own cuts. */
export const griffinCuts = shellCuts(
  'griffin-original',
  (cut, { at, z, half: { lo, hi }, whole, out, above }) => {
    switch (cut.section) {
      case S.HEAD:
        // The collar on the spine reaches up behind the helmet.
        return [above(78, 6, -4.3)];
      case S.LEFT_TORSO:
        // The lamps on the brow stand out as far as the plates of the back.
        return [out(-4.1, undefined, [0, 82]), out(-9)];
      case S.RIGHT_TORSO:
        return [out(4.1, undefined, [0, 82]), out(9)];
      case S.LEFT_UPPER_ARM:
        // The tab on the chest stands out as far as the shoulder joint.
        return [out(-13.2, [-5, 5]), out(-14.7)];
      case S.RIGHT_UPPER_ARM:
        return [out(13.2, [-5, 5]), out(14.7)];
      case S.LEFT_FOREARM:
        return [out(-14.7, undefined, [0, 64])];
      case S.RIGHT_FOREARM:
        // The sill of the shield hangs down outside the forearm.
        return [
          whole(
            { point: [0, 0, z(63)], normal: [0, 0, -1] },
            { lo: [at(14.7), lo[1], lo[2]], hi: [at(25.05), hi[1], z(63)] },
          ),
        ];
      case S.LEFT_HAND:
        return [out(-14.7, undefined, [0, 45.8])];
      case S.RIGHT_HAND:
        // The end of the wrist stays in the cuff.
        return [out(14.7, [19.4, 100], [0, 63])];
      case S.LEFT_THIGH:
        return [out(-5)];
      case S.RIGHT_THIGH:
        return [out(5)];
      case S.LEFT_SHIN:
        return [out(-5, [6.5, 100], [-1, 39.7])];
      case S.RIGHT_SHIN:
        // The outer piston behind the knee ends beside the thigh.
        return [
          out(5, undefined, [-1, 34.05]),
          out(5, [-100, -7.8], [-1, 35.1]),
        ];
      case S.LEFT_FOOT:
        return [out(-5, undefined, [-1, 8])];
      case S.RIGHT_FOOT:
        return [out(5, undefined, [-1, 8])];
      default:
        return [cut];
    }
  },
);
