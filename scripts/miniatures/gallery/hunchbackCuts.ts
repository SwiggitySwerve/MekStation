/**
 * The Hunchback's cannon housing and cooling drum hang over its shoulders, and
 * one foot stands far behind the other. Select whole parts by their shell
 * centres in percent of print height.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { GalleryTable } from './refine';

export const HUNCHBACK = 'hunchback-original';

/** Both arm guns stand on the trays below the forearms, clear of the hands. */
export function hunchbackArmSeats(table: GalleryTable): GalleryTable {
  if (table.chassisId !== HUNCHBACK) return table;
  return {
    ...table,
    hardpoints: table.hardpoints.map((seat) => {
      if (seat.id === 'la-front') return { ...seat, section: S.LEFT_FOREARM };
      if (seat.id === 'ra-front') return { ...seat, section: S.RIGHT_FOREARM };
      return seat;
    }),
  };
}

/** Unit vector along the given direction. */
const along = (x: number, y: number, z: number): FrameVec3 => {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
};

export function hunchbackCuts(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== HUNCHBACK) return cuts;
  const upper = groupBounds(surfaces, G.Upper);
  const lower = groupBounds(surfaces, G.Lower);
  if (!upper.has || !lower.has) return cuts;
  const floor = lower.lo[2];
  const at = (n: number) => (n * (upper.hi[2] - floor)) / 100;
  const z = (n: number) => floor + at(n);
  return cuts.map((cut): ISectionCut => {
    const left = cut.section.startsWith('left');
    const sign = left ? -1 : 1;
    const whole = (
      point: FrameVec3,
      normal: FrameVec3,
      near: number,
      far: number,
      [y0, y1]: readonly [number, number],
      [z0, z1]: readonly [number, number],
    ): ISectionCut => ({
      section: cut.section,
      group: cut.group,
      mode: SectionCutMode.REMOVE_SHELLS,
      plane: { point, normal },
      bounds: {
        lo: [left ? -far : near, y0, z0],
        hi: [left ? -near : far, y1, z1],
      },
    });
    const depth = [upper.lo[1], upper.hi[1]] as const;
    /** Arm parts below a height. The housing's keel lies in front of the joint. */
    const arm = (top: number, from = upper.lo[1]) =>
      whole(
        [sign * at(19.8), 0, 0],
        along(sign, -0.25, 0),
        at(19.8),
        at(50),
        [from, upper.hi[1]],
        [upper.lo[2], z(top)],
      );
    /** Everything of one leg below a height, from a plane that may lean. */
    const leg = (top: number, lean = 0) =>
      whole(
        [0, 0, z(top)],
        along(0, -lean, -1),
        at(6),
        at(28),
        [lower.lo[1], lower.hi[1]],
        [floor, z(top + 5)],
      );
    switch (cut.section) {
      case S.HEAD:
        return whole(
          [0, 0, z(87.4)],
          [0, 0, 1],
          at(-13),
          at(7.5),
          [at(-9.5), upper.hi[1]],
          [z(87.4), upper.hi[2]],
        );
      case S.LEFT_TORSO:
        // The scope and its ear plate above the drum belong to the head.
        return whole([-at(7.9), 0, 0], [-1, 0, 0], at(7.9), at(50), depth, [
          upper.lo[2],
          z(91.5),
        ]);
      case S.RIGHT_TORSO:
        return whole([at(7.9), 0, 0], [1, 0, 0], at(7.9), at(50), depth, [
          upper.lo[2],
          upper.hi[2],
        ]);
      case S.LEFT_UPPER_ARM:
      case S.RIGHT_UPPER_ARM:
        return arm(84);
      case S.LEFT_FOREARM:
      case S.RIGHT_FOREARM:
        return arm(71.5);
      case S.LEFT_HAND:
      case S.RIGHT_HAND:
        return arm(71.5, at(14.05));
      case S.LEFT_THIGH:
      case S.RIGHT_THIGH:
        // The hip bearings stay on the pelvis.
        return whole(
          [sign * at(0.3), 0, floor],
          along(sign, 0, -0.2),
          at(6),
          at(28),
          [lower.lo[1], lower.hi[1]],
          [floor, lower.hi[2]],
        );
      case S.LEFT_SHIN:
        return leg(29);
      case S.RIGHT_SHIN:
        return leg(35.1);
      case S.LEFT_FOOT:
        return leg(8.42, 0.1);
      case S.RIGHT_FOOT:
        return leg(11.5);
      default:
        return cut;
    }
  });
}
