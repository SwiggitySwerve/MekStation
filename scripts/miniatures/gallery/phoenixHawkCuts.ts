/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

type Range = readonly [number, number];

/** Remove entire shells by their centres. Every part is a shell of its own, so
 * a section leaves without a cut face. The numbers are hundredths of the
 * standing height. The raised right arm and the stride give each side its own
 * heights. */
export function phoenixHawkCuts(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== 'phoenix-hawk-original') return cuts;
  const upper = groupBounds(surfaces, G.Upper),
    lower = groupBounds(surfaces, G.Lower);
  if (!upper.has || !lower.has) return cuts;
  const floor = lower.lo[2];
  const at = (n: number) => (n * (upper.hi[2] - floor)) / 100;
  const z = (n: number) => floor + at(n);
  return cuts.flatMap((cut): ISectionCut[] => {
    const { section, group } = cut;
    const { lo, hi } = group === G.Upper ? upper : lower;
    const whole = (
      plane: ISectionCut['plane'],
      bounds: ISectionCut['bounds'],
    ): ISectionCut => ({
      section,
      group,
      mode: SectionCutMode.REMOVE_SHELLS,
      plane,
      bounds,
    });
    /** Everything farther out than x, between two depths and two heights. */
    const out = (
      x: number,
      [back, front]: Range = [-100, 100],
      [low, high]: Range = [-1, 101],
    ) =>
      whole(
        { point: [at(x), 0, 0], normal: [Math.sign(x), 0, 0] },
        {
          lo: [lo[0], at(back), z(low)],
          hi: [hi[0], at(front), z(high)],
        },
      );
    /** Everything above a height, less than half away from the middle. */
    const above = (height: number, half: number, back: number) =>
      whole(
        { point: [0, 0, z(height)], normal: [0, 0, 1] },
        { lo: [at(-half), at(back), z(height)], hi: [at(half), hi[1], hi[2]] },
      );
    switch (section) {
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
  });
}
