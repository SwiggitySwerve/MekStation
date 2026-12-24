/**
 * The Rifleman's canopy, hoods and long arms overlap in projection.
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

export function riflemanCuts(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== 'rifleman-original') return cuts;
  const upper = groupBounds(surfaces, G.Upper);
  const lower = groupBounds(surfaces, G.Lower);
  if (!upper.has || !lower.has) return cuts;
  const floor = lower.lo[2];
  const at = (n: number) => (n * (upper.hi[2] - floor)) / 100;
  const z = (n: number) => floor + at(n);
  return cuts.map((cut): ISectionCut => {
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
    // Everything of one leg below a height. The knees stand at two heights.
    const leg = (top: number) => {
      const left = cut.section.startsWith('left');
      const [inner, outer] = [at(5.5), at(26)];
      return whole([0, 0, z(top)], [0, 0, -1], {
        lo: [left ? -outer : inner, lower.lo[1], floor],
        hi: [left ? -inner : outer, lower.hi[1], z(top)],
      });
    };
    switch (cut.section) {
      case S.HEAD:
        // The canopy reaches back over the keel to the throat.
        return whole([0, at(2.5), 0], [0, 1, 0], {
          lo: [at(-6), at(2.5), z(65.5)],
          hi: [at(6), upper.hi[1], z(90)],
        });
      case S.LEFT_TORSO:
      case S.RIGHT_TORSO: {
        // The radar blade above the hoods stays on its mast.
        const sign = cut.section === S.LEFT_TORSO ? -1 : 1;
        return whole([sign * at(8.2), 0, 0], [sign, 0, 0], {
          lo: upper.lo,
          hi: [upper.hi[0], upper.hi[1], z(95.5)],
        });
      }
      case S.LEFT_UPPER_ARM:
        return whole([at(-21.5), 0, 0], [-1, 0, 0]);
      case S.RIGHT_UPPER_ARM:
        return whole([at(21.5), 0, 0], [1, 0, 0]);
      case S.LEFT_THIGH:
      case S.RIGHT_THIGH:
        return leg(52.5);
      case S.LEFT_SHIN:
        return leg(37);
      case S.RIGHT_SHIN:
        return leg(41);
      case S.LEFT_FOOT:
      case S.RIGHT_FOOT:
        return leg(12.5);
      default:
        return cut;
    }
  });
}
