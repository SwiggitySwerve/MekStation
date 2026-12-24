/**
 * The Crusader leans and carries its right arm higher than its left. The low
 * left gauntlet hangs beside the hip, so no ordinary cut line parts the limbs.
 * Select whole parts by their shell centres in percent of standing height.
 * @spec docs/miniature-weapon-mounts.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { GalleryTable } from './refine';

const body = 'crusader-original';

/** The arm guns stand on the gauntlets and the leg racks on the hip pods. */
const CARRIERS: Readonly<Record<string, S>> = {
  'la-front': S.LEFT_FOREARM,
  'ra-front': S.RIGHT_FOREARM,
  'll-front': S.LEFT_THIGH,
  'rl-front': S.RIGHT_THIGH,
};

export function crusaderSeats(table: GalleryTable): GalleryTable {
  if (table.chassisId !== body) return table;
  return {
    ...table,
    hardpoints: table.hardpoints.map((seat) => ({
      ...seat,
      section: CARRIERS[seat.id] ?? seat.section,
    })),
  };
}

/** The band of a cut: height first, then depth from back to front. */
interface IBand {
  readonly low?: number;
  readonly top?: number;
  readonly back?: number;
  readonly front?: number;
}

export function crusaderCuts(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== body) return cuts;
  const upper = groupBounds(surfaces, G.Upper);
  const lower = groupBounds(surfaces, G.Lower);
  if (!upper.has || !lower.has) return cuts;
  const floor = lower.lo[2];
  const at = (n: number) => (n * (upper.hi[2] - floor)) / 100;
  const z = (n: number) => floor + at(n);
  return cuts.flatMap((cut): ISectionCut[] => {
    const { section, group } = cut;
    const { lo, hi } = group === G.Lower ? lower : upper;
    const sign = section.startsWith('left-') ? -1 : 1;
    /** Whole parts farther outboard than x within the band. */
    const beyond = (
      x: number,
      { low = 0, top = 100, back = -40, front = 40 }: IBand = {},
    ): ISectionCut => ({
      section,
      group,
      mode: SectionCutMode.REMOVE_SHELLS,
      plane: { point: [sign * at(x), 0, 0], normal: [sign, 0, 0] },
      bounds: {
        lo: [lo[0], at(back), z(low)],
        hi: [hi[0], at(front), z(top) + 0.01],
      },
    });
    switch (section) {
      case S.HEAD:
        return [
          {
            section,
            group,
            mode: SectionCutMode.REMOVE_SHELLS,
            plane: { point: [0, 0, z(82.7)], normal: [0, 0, 1] },
            bounds: {
              lo: [at(-8.4), at(0.7), z(82.7)],
              hi: [at(5.5), hi[1], hi[2]],
            },
          },
        ];
      case S.RIGHT_TORSO:
        // The spine reaches out behind the flanks and under the housings.
        return [
          beyond(5.7, { low: 82 }),
          beyond(6.9, { low: 76, top: 82 }),
          beyond(8, { top: 76 }),
          beyond(5.5, { top: 76, front: -10 }),
          beyond(5.5, { top: 76, back: 6 }),
        ];
      case S.LEFT_TORSO:
        return [
          beyond(8.35, { low: 82 }),
          beyond(8.8, { low: 76, top: 82 }),
          beyond(9.2, { low: 69, top: 76 }),
          beyond(7.9, { top: 69 }),
          beyond(6, { top: 76, front: -10 }),
          beyond(6.5, { top: 76, back: 6 }),
        ];
      case S.RIGHT_UPPER_ARM:
        return [beyond(17.3)];
      case S.LEFT_UPPER_ARM:
        return [beyond(20)];
      case S.RIGHT_FOREARM:
        return [
          beyond(25, { top: 82, back: 3 }),
          beyond(29, { top: 71, front: 3 }),
        ];
      case S.LEFT_FOREARM:
        return [
          beyond(24, { top: 74, back: 3 }),
          beyond(24, { top: 63, front: 3 }),
        ];
      case S.RIGHT_HAND:
        return [beyond(25, { top: 70, back: 20.4 })];
      case S.LEFT_HAND:
        return [beyond(24, { top: 60.6, back: 20 })];
      case S.LEFT_THIGH:
      case S.RIGHT_THIGH:
        return [beyond(8.3, { top: 62 })];
      case S.RIGHT_SHIN:
        return [beyond(8.3, { top: 37.4 })];
      case S.LEFT_SHIN:
        // The leading knee guard stands higher than the foot of the thigh.
        return [beyond(8.3, { top: 39 }), beyond(8.3, { top: 45, back: 14 })];
      case S.LEFT_FOOT:
      case S.RIGHT_FOOT:
        return [beyond(8.3, { top: 11.4 })];
      default:
        return [cut];
    }
  });
}
