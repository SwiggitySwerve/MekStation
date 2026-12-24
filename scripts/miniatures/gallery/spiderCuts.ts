/**
 * The Spider's helmet, swept fins and bent arms overlap in projection.
 * Select whole parts by their shell centres in percent of print height.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

export function spiderCuts(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== 'spider-original') return cuts;
  const upper = groupBounds(surfaces, G.Upper);
  const lower = groupBounds(surfaces, G.Lower);
  if (!upper.has || !lower.has) return cuts;
  const floor = lower.lo[2];
  const at = (n: number) => (n * (upper.hi[2] - floor)) / 100;
  const z = (n: number) => floor + at(n);
  const { lo, hi } = upper;
  return cuts.flatMap((cut): ISectionCut[] => {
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
    const side = (sign: number, x: number, bounds?: ISectionCut['bounds']) =>
      whole([sign * at(x), 0, 0], [sign, 0, 0], bounds);
    switch (cut.section) {
      case S.LEFT_THIGH:
      case S.RIGHT_THIGH:
        // The cap and hip ball sit above the usual thigh cut.
        return [side(cut.section === S.LEFT_THIGH ? -1 : 1, 5.5)];
      case S.HEAD:
        return [
          whole([0, 0, z(77)], [0, 0, 1], {
            lo: [at(-6), at(8.3), z(77)],
            hi: [at(6), hi[1], hi[2]],
          }),
        ];
      case S.LEFT_TORSO:
      case S.RIGHT_TORSO: {
        // The side panels end below the cheeks. The towers rise behind them.
        const sign = cut.section === S.LEFT_TORSO ? -1 : 1;
        return [
          side(sign, 2.3, { lo, hi: [hi[0], hi[1], z(77)] }),
          side(sign, 2.3, { lo: [lo[0], lo[1], z(77)], hi: [hi[0], 0, hi[2]] }),
        ];
      }
      case S.LEFT_UPPER_ARM:
      case S.RIGHT_UPPER_ARM:
        // Keep the wing behind the shoulder and the intake drum below it.
        return [
          side(cut.section === S.LEFT_UPPER_ARM ? -1 : 1, 9.8, {
            lo: [lo[0], 0, z(71.4)],
            hi,
          }),
        ];
      case S.LEFT_FOREARM:
      case S.RIGHT_FOREARM:
        return [side(cut.section === S.LEFT_FOREARM ? -1 : 1, 18.5)];
      case S.LEFT_HAND:
        return [side(-1, 18.5, { lo, hi: [hi[0], hi[1], z(58.5)] })];
      case S.RIGHT_HAND:
        return [side(1, 18.5, { lo: [lo[0], at(16), lo[2]], hi })];
      default:
        return [cut];
    }
  });
}
