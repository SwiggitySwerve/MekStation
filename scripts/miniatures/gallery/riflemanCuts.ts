/** @spec docs/miniature-weapon-mounts.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { shellCuts } from './shellCuts';

/** The canopy projects over the keel. Both arms end in a single receiver,
 * and the aerial stays on its mast when a side torso comes off. */
export const riflemanCuts = shellCuts(
  'rifleman-original',
  (cut, { at, z, half, whole, out }) => {
    const leg = (top: number) =>
      out(cut.section.startsWith('left') ? -5.5 : 5.5, undefined, [-1, top]);
    switch (cut.section) {
      case S.HEAD:
        return [
          whole(
            { point: [0, at(2.5), 0], normal: [0, 1, 0] },
            {
              lo: [at(-6), at(2.5), z(65.5)],
              hi: [at(6), half.hi[1], z(90)],
            },
          ),
        ];
      case S.LEFT_TORSO:
      case S.RIGHT_TORSO:
        return [
          out(cut.section === S.LEFT_TORSO ? -8.2 : 8.2, undefined, [61, 95.5]),
        ];
      case S.LEFT_UPPER_ARM:
      case S.RIGHT_UPPER_ARM:
        return [out(cut.section === S.LEFT_UPPER_ARM ? -21.5 : 21.5)];
      case S.LEFT_THIGH:
      case S.RIGHT_THIGH:
        return [leg(52.5)];
      case S.LEFT_SHIN:
        return [leg(37)];
      case S.RIGHT_SHIN:
        return [leg(41)];
      case S.LEFT_FOOT:
      case S.RIGHT_FOOT:
        return [leg(12.5)];
      default:
        return [cut];
    }
  },
);
