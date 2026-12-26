/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { normalize } from '@/components/gameplay/tabletop/mechMeshGround';

import { shellCuts } from './shellCuts';

/** The cannon housing and the cooling drum hang over the shoulders, and one
 * foot stands far behind the other, so each side has its own heights. */
export const hunchbackCuts = shellCuts(
  'hunchback-original',
  (cut, { at, z, half: { lo, hi }, whole, out }) => {
    const sign = cut.section.startsWith('left') ? -1 : 1;
    /** One side of the body, from a distance outward and up to a height. */
    const beside = (x: number, top: number, back = -100) => ({
      lo: [sign < 0 ? lo[0] : at(x), at(back), z(-1)] as const,
      hi: [sign < 0 ? at(-x) : hi[0], hi[1], z(top)] as const,
    });
    /** Arm parts below a height. The keel of the housing lies in front of the
     * shoulder joint, so the plane leans. */
    const arm = (top: number, back?: number) =>
      whole(
        {
          point: [at(sign * 19.8), 0, 0],
          normal: normalize([sign, -0.25, 0]),
        },
        beside(19.8, top, back),
      );
    /** Everything of one leg below a height, from a plane that may lean. */
    const leg = (top: number, lean = 0) =>
      whole(
        { point: [0, 0, z(top)], normal: normalize([0, -lean, -1]) },
        beside(6, top + 5),
      );
    switch (cut.section) {
      case S.HEAD:
        return [
          whole(
            { point: [0, 0, z(87.4)], normal: [0, 0, 1] },
            {
              lo: [at(-13), at(-9.5), z(87.4)],
              hi: [at(7.5), hi[1], hi[2]],
            },
          ),
        ];
      case S.LEFT_TORSO:
        // The scope and its ear plate above the drum belong to the head.
        return [out(-7.9, undefined, [0, 91.5])];
      case S.RIGHT_TORSO:
        return [out(7.9)];
      case S.LEFT_UPPER_ARM:
      case S.RIGHT_UPPER_ARM:
        return [arm(84)];
      case S.LEFT_FOREARM:
      case S.RIGHT_FOREARM:
        return [arm(71.5)];
      case S.LEFT_HAND:
      case S.RIGHT_HAND:
        return [arm(71.5, 14.05)];
      case S.LEFT_THIGH:
      case S.RIGHT_THIGH:
        // The hip bearings stay on the pelvis.
        return [
          whole(
            {
              point: [at(sign * 0.3), 0, z(0)],
              normal: normalize([sign, 0, -0.2]),
            },
            beside(6, 101),
          ),
        ];
      case S.LEFT_SHIN:
        return [leg(29)];
      case S.RIGHT_SHIN:
        return [leg(35.1)];
      case S.LEFT_FOOT:
        return [leg(8.42, 0.1)];
      case S.RIGHT_FOOT:
        return [leg(11.5)];
      default:
        return [cut];
    }
  },
);
