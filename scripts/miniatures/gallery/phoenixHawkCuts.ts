/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { shellCuts } from './shellCuts';

/** The raised right arm and the stride give each side its own heights. */
export const phoenixHawkCuts = shellCuts(
  'phoenix-hawk-original',
  (cut, { at, z, half: { lo, hi }, whole, out, above }) => {
    switch (cut.section) {
      case S.HEAD:
        // The fitting on the chin hangs between the ends of the neck hoses.
        return [above(76.6, 7.2, -5), above(75.4, 0.65, 11)];
      case S.LEFT_TORSO:
        // The ears stand out as far as the inner plates of the chest.
        return [out(-4.7, undefined, [0, 80]), out(-8.5)];
      case S.RIGHT_TORSO:
        return [out(4.7, undefined, [0, 80]), out(8.5)];
      case S.LEFT_UPPER_ARM:
        // The outer jet flaps hang behind the shoulders, just as far out.
        return [out(-16.7, [-11, 100])];
      case S.RIGHT_UPPER_ARM:
        return [out(16.7, [-11, 100])];
      case S.LEFT_FOREARM:
        // The hub of the elbow reaches above the end of the upper arm.
        return [
          out(-16.7, [-11, 100], [0, 63.7]),
          out(-28.9, [-11, 100], [0, 68]),
        ];
      case S.RIGHT_FOREARM:
        // The forearm points forward, so its plane leans with it.
        return [
          whole(
            { point: [0, 0, z(58.8)], normal: [0, 0.648, -0.762] },
            { lo: [at(16.7), lo[1], lo[2]], hi: [hi[0], hi[1], z(72)] },
          ),
          out(29.8, undefined, [0, 72]),
        ];
      case S.LEFT_HAND:
        return [out(-16.7, [6.45, 100], [0, 54.5])];
      case S.RIGHT_HAND:
        return [out(16.7, [22.2, 100], [0, 65.5])];
      case S.LEFT_THIGH:
        return [out(-7.6)];
      case S.RIGHT_THIGH:
        return [out(7.6)];
      case S.LEFT_SHIN:
        return [out(-7.6, undefined, [-1, 36.9])];
      case S.RIGHT_SHIN:
        return [out(7.6, undefined, [-1, 32.55])];
      case S.LEFT_FOOT:
        return [out(-7.6, undefined, [-1, 10.3])];
      case S.RIGHT_FOOT:
        // The cuff over the lifted heel hangs in front of the instep.
        return [
          out(7.6, undefined, [-1, 7.85]),
          out(7.6, [-100, -19.5], [-1, 10.3]),
        ];
      default:
        return [cut];
    }
  },
);
