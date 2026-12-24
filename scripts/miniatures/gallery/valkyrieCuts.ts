/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

/** Remove entire shells by their centres. The raised forearm lies ahead of
 * its elbow, the other below it. The stride puts the two hip joints at
 * different distances from the turned apron. */
export function valkyrieCuts(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== 'valkyrie-original') return cuts;
  const upper = groupBounds(surfaces, G.Upper),
    lower = groupBounds(surfaces, G.Lower);
  if (!upper.has || !lower.has) return cuts;
  const floor = lower.lo[2];
  const at = (n: number) => (n * (upper.hi[2] - floor)) / 100;
  const z = (n: number) => floor + at(n);
  return cuts.map(({ section, group, ...original }): ISectionCut => {
    const whole = (
      plane: ISectionCut['plane'],
      bounds?: ISectionCut['bounds'],
    ): ISectionCut => ({
      section,
      group,
      mode: SectionCutMode.REMOVE_SHELLS,
      plane,
      ...(bounds ? { bounds } : {}),
    });
    const out = (x: number, bounds?: ISectionCut['bounds']) =>
      whole({ point: [at(x), 0, 0], normal: [Math.sign(x), 0, 0] }, bounds);
    const below = (height: number, left: boolean, edge: number) => {
      const { lo, hi } = group === G.Upper ? upper : lower;
      return whole(
        { point: [0, 0, z(height)], normal: [0, 0, -1] },
        {
          lo: [left ? lo[0] : at(edge), lo[1], lo[2]],
          hi: [left ? -at(edge) : hi[0], hi[1], z(height)],
        },
      );
    };
    switch (section) {
      case S.HEAD:
        // The back of each swept aerial overlaps the high backpack in plan.
        return whole(
          { point: [0, 0, z(86)], normal: [0, 0, 1] },
          {
            lo: [at(-9), at(-6), z(86)],
            hi: [at(9), upper.hi[1], upper.hi[2]],
          },
        );
      case S.LEFT_TORSO:
      case S.RIGHT_TORSO:
        return out(section === S.LEFT_TORSO ? -6.4 : 6.4, {
          lo: upper.lo,
          hi: [upper.hi[0], upper.hi[1], z(89)],
        });
      case S.LEFT_UPPER_ARM:
        return out(-14.9);
      case S.RIGHT_UPPER_ARM:
        return out(14.9);
      case S.LEFT_FOREARM:
        return below(66, true, 19);
      case S.LEFT_HAND:
        return below(49.7, true, 19);
      case S.RIGHT_FOREARM:
        return whole(
          { point: [0, at(4.6), 0], normal: [0, 1, 0] },
          {
            lo: [at(19), at(4.6), upper.lo[2]],
            hi: upper.hi,
          },
        );
      case S.LEFT_THIGH:
        return out(-4.55);
      case S.RIGHT_THIGH:
        return out(6.5);
      case S.LEFT_SHIN:
        return below(41.6, true, 0);
      case S.RIGHT_SHIN:
        return below(39.5, false, 0);
      case S.LEFT_FOOT:
        return below(8.5, true, 0);
      case S.RIGHT_FOOT:
        return below(8.5, false, 0);
      default:
        return { section, group, ...original };
    }
  });
}
