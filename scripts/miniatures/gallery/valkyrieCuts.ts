/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

/** Remove entire shells by their centres. Every part is a shell of its own, so
 * a section leaves without a cut face. The stride puts the two knees at
 * different heights. */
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
        // The chin hangs in front of the collar plate, so the plane tilts.
        return whole(
          {
            point: [0, 0, z(90.56)],
            normal: [0, Math.sin(Math.PI / 12), Math.cos(Math.PI / 12)],
          },
          {
            lo: [at(-8.1), at(-8), z(86)],
            hi: [at(7.3), upper.hi[1], upper.hi[2]],
          },
        );
      case S.LEFT_TORSO:
        // The corner block of the vent plate stands in front of this side.
        return out(-4.7, { lo: upper.lo, hi: [0, at(13), z(89.6)] });
      case S.RIGHT_TORSO:
        return out(4.5, {
          lo: upper.lo,
          hi: [upper.hi[0], upper.hi[1], z(89.6)],
        });
      case S.LEFT_UPPER_ARM:
        return out(-15.9);
      case S.RIGHT_UPPER_ARM:
        return out(15.3);
      case S.LEFT_FOREARM:
        return below(67.4, true, 15.9);
      case S.RIGHT_FOREARM:
        return below(69.8, false, 15.3);
      case S.LEFT_HAND:
        return below(49.6, true, 15.9);
      case S.LEFT_THIGH:
        return out(-4.6);
      case S.RIGHT_THIGH:
        // The tab on the front of the groin stands as far out as the heel.
        return out(5.7, { lo: lower.lo, hi: [lower.hi[0], at(5.6), z(65)] });
      case S.LEFT_SHIN:
        return below(42.9, true, 0);
      case S.RIGHT_SHIN:
        return below(40, false, 0);
      case S.LEFT_FOOT:
        return below(10.7, true, 0);
      case S.RIGHT_FOOT:
        return below(11.5, false, 0);
      default:
        return { section, group, ...original };
    }
  });
}
