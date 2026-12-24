/**
 * Select the Griffin's rigid plates by shell centre, in hundredths of
 * standing height. The bent elbows and knees sit at different heights.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

export function griffinCuts(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== 'griffin-original') return cuts;
  const upper = groupBounds(surfaces, G.Upper);
  const lower = groupBounds(surfaces, G.Lower);
  if (!upper.has || !lower.has) return cuts;
  const floor = lower.lo[2];
  const at = (n: number) => (n * (upper.hi[2] - floor)) / 100;
  const z = (n: number) => floor + at(n);
  return cuts.flatMap((cut): ISectionCut[] => {
    const { lo, hi } = cut.group === G.Lower ? lower : upper;
    const whole = (
      point: FrameVec3,
      normal: FrameVec3,
      bounds?: ISectionCut['bounds'],
    ): ISectionCut => ({
      section: cut.section,
      group: cut.group,
      mode: SectionCutMode.REMOVE_SHELLS,
      plane: { point, normal },
      ...(bounds ? { bounds } : {}),
    });
    const side = (
      sign: number,
      x: number,
      low = 0,
      top = 100,
      back = -40,
      front = 40,
    ) =>
      whole([sign * at(x), 0, 0], [sign, 0, 0], {
        lo: [lo[0], at(back), z(low)],
        hi: [hi[0], at(front), z(top)],
      });
    switch (cut.section) {
      case S.HEAD:
        // The sill comes down between the two raised breast plates.
        return [
          whole([0, 0, z(78.1)], [0, 0.14834045, 0.98893635], {
            lo: [at(-7.7), at(-5), z(76.5)],
            hi: [at(7.7), hi[1], hi[2]],
          }),
        ];
      case S.LEFT_TORSO:
      case S.RIGHT_TORSO: {
        const s = cut.section === S.LEFT_TORSO ? -1 : 1;
        // Allow for the wider waist under the chest. The rear lips reach
        // in past the waist sides, but stop short of the centre outlet.
        return [
          side(s, 7.8, 77.8),
          side(s, 3.7, 59.8, 77.8),
          side(s, 5.6, 0, 59.8),
          side(s, 4.7, 56.5, 58.8),
          side(s, 3.7, 0, 59.8, -40, -7),
        ];
      }
      case S.LEFT_UPPER_ARM:
      case S.RIGHT_UPPER_ARM:
        return [side(cut.section === S.LEFT_UPPER_ARM ? -1 : 1, 17.1)];
      case S.LEFT_FOREARM:
        return [side(-1, 20, 0, 63.4)];
      case S.RIGHT_FOREARM:
        return [side(1, 20, 0, 63)];
      case S.LEFT_HAND:
        return [side(-1, 20, 0, 48.9)];
      case S.RIGHT_HAND:
        return [side(1, 20, 0, 62, 13.3)];
      case S.LEFT_THIGH:
      case S.RIGHT_THIGH:
        return [side(cut.section === S.LEFT_THIGH ? -1 : 1, 5)];
      case S.LEFT_SHIN:
        // The leading knee bends forward of the lower thigh panels.
        return [side(-1, 5, 0, 33), side(-1, 5, 33, 36, 15.4)];
      case S.RIGHT_SHIN:
        return [side(1, 5, 0, 32.5)];
      case S.LEFT_FOOT:
      case S.RIGHT_FOOT:
        return [side(cut.section === S.LEFT_FOOT ? -1 : 1, 5, 0, 9.5)];
      default:
        return [cut];
    }
  });
}
