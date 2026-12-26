/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

type Range = readonly [number, number];
type Bounds = Pick<ReturnType<typeof groupBounds>, 'lo' | 'hi'>;

/** Tools for the cuts of one section. A plain number is a hundredth of the
 * standing height: `at` makes it a length, and `z` a height above the ground. */
export interface IShellCutTools {
  readonly at: (n: number) => number;
  readonly z: (n: number) => number;
  /** The half of the body, above or below the waist, that holds the section. */
  readonly half: Bounds;
  /** A cut that removes the shells whose centres lie beyond the plane. */
  readonly whole: (
    plane: ISectionCut['plane'],
    bounds?: ISectionCut['bounds'],
  ) => ISectionCut;
  /** Everything farther out than x, between two depths and two heights. */
  readonly out: (x: number, depths?: Range, heights?: Range) => ISectionCut;
  /** Everything above a height and in front of `back`, up to `side` away from
   * the middle. */
  readonly above: (height: number, side: number, back: number) => ISectionCut;
}

/** Section cuts for a body whose parts are shells of their own: a section
 * leaves in whole shells, without a cut face. `cutsOf` gives the cuts that
 * replace one measured cut. Other models keep their cuts. */
export const shellCuts =
  (
    chassisId: string,
    cutsOf: (cut: ISectionCut, tools: IShellCutTools) => readonly ISectionCut[],
  ) =>
  (
    modelId: string,
    surfaces: readonly IMiniatureSurface[],
    cuts: readonly ISectionCut[],
  ): readonly ISectionCut[] => {
    if (modelId !== chassisId) return cuts;
    const upper = groupBounds(surfaces, G.Upper),
      lower = groupBounds(surfaces, G.Lower);
    if (!upper.has || !lower.has) return cuts;
    const floor = lower.lo[2];
    const at = (n: number) => (n * (upper.hi[2] - floor)) / 100;
    const z = (n: number) => floor + at(n);
    return cuts.flatMap((cut) => {
      const { section, group } = cut;
      const half = group === G.Upper ? upper : lower;
      const whole: IShellCutTools['whole'] = (plane, bounds) => ({
        section,
        group,
        mode: SectionCutMode.REMOVE_SHELLS,
        plane,
        ...(bounds ? { bounds } : {}),
      });
      const out: IShellCutTools['out'] = (
        x,
        [back, front] = [-100, 100],
        [low, high] = [-1, 101],
      ) =>
        whole(
          { point: [at(x), 0, 0], normal: [Math.sign(x), 0, 0] },
          {
            lo: [half.lo[0], at(back), z(low)],
            hi: [half.hi[0], at(front), z(high)],
          },
        );
      const above: IShellCutTools['above'] = (height, side, back) =>
        whole(
          { point: [0, 0, z(height)], normal: [0, 0, 1] },
          {
            lo: [at(-side), at(back), z(height)],
            hi: [at(side), half.hi[1], half.hi[2]],
          },
        );
      return cutsOf(cut, { at, z, half, whole, out, above });
    });
  };
