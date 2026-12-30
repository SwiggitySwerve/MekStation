/** @spec docs/miniature-weapon-mounts.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import { shellCuts } from './shellCuts';

/** The right hand reaches forward beside the pod. The left hangs down. */
export const commandoCuts = shellCuts(
  'commando-original',
  (cut, { at, z, half, whole, out, above }) => {
    const left = cut.section.startsWith('left-');
    const side = left ? -1 : 1;
    // Both meshes put socket centres inside 17.2 and yoke centres beyond 17.4.
    const shoulder = 17.3;
    const hip = 4.35;
    switch (cut.section) {
      case S.HEAD:
        return [above(77, 9.8, -40)];
      case S.LEFT_TORSO:
      case S.RIGHT_TORSO:
        return [out(side * 6.7, undefined, [0, 80]), out(side * shoulder)];
      case S.LEFT_UPPER_ARM:
      case S.RIGHT_UPPER_ARM:
        return [out(side * shoulder)];
      case S.RIGHT_FOREARM:
        return [out(shoulder, [9.3, 100])];
      case S.RIGHT_HAND:
        return [
          whole(
            { point: [0, at(23), 0], normal: [0, 1, 0] },
            {
              lo: [at(shoulder), at(23), z(0)],
              hi: [at(25.3), half.hi[1], half.hi[2]],
            },
          ),
        ];
      case S.LEFT_FOREARM:
      case S.LEFT_HAND:
        return [
          out(-shoulder, undefined, [
            0,
            cut.section === S.LEFT_HAND ? 48.1 : 60.8,
          ]),
        ];
      case S.LEFT_THIGH:
      case S.RIGHT_THIGH:
        return [out(side * hip)];
      case S.LEFT_SHIN:
      case S.RIGHT_SHIN:
        return [out(side * hip, undefined, [0, left ? 29.3 : 33.2])];
      case S.LEFT_FOOT:
      case S.RIGHT_FOOT:
        return [out(side * hip, undefined, [0, 11.3])];
      default:
        return [cut];
    }
  },
);
