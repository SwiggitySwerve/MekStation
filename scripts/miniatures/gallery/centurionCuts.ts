/**
 * The Centurion's launcher bay crosses in front of the centre torso and its
 * hand and sleeve hang in front of the hips. Select whole parts by the
 * centres of their shells, in percent of the standing height.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

type Range = readonly [number, number];
/** Across from the centre line outward, then depth and height. */
type Zone = readonly [x: Range, y: Range, z: Range];

const FAR = 90;
const DEEP: Range = [-FAR, FAR];
const HEIGHT: Range = [-1, 101];

const HEAD: readonly Zone[] = [
  [
    [-5.8, 5.8],
    [-6.6, FAR],
    [87, 101],
  ],
  // Between the gorget in front and the plates behind the neck.
  [
    [-5.8, 5.8],
    [-3.4, FAR],
    [81.9, 101],
  ],
];
/** Back plates reach the centre line behind the spine. */
const BACK: Zone = [
  [1.2, FAR],
  [-FAR, -5.2],
  [69, 85],
];
const BAY: readonly Zone[] = [
  [
    [0.3, FAR],
    [9.5, FAR],
    [66, 82],
  ],
  [
    [0.3, FAR],
    [6.8, FAR],
    [70, 76],
  ],
];
/** The shoulder sockets between these heights belong to the torso. */
const ARM: readonly Zone[] = [
  [[18.4, FAR], DEEP, HEIGHT],
  [[17.3, FAR], DEEP, [84, 101]],
  [[17.3, FAR], DEEP, [40, 72]],
];
const LEG: readonly Zone[] = [
  [[11, FAR], DEEP, HEIGHT],
  [[9.9, FAR], DEEP, [-1, 47]],
];

const ZONES: Partial<Record<S, readonly Zone[]>> = {
  [S.HEAD]: HEAD,
  [S.LEFT_TORSO]: [[[6.8, FAR], DEEP, HEIGHT], BACK, ...BAY],
  [S.RIGHT_TORSO]: [[[7.2, FAR], DEEP, HEIGHT], BACK],
  [S.LEFT_UPPER_ARM]: ARM,
  [S.RIGHT_UPPER_ARM]: ARM,
  [S.LEFT_FOREARM]: [
    [[17.3, FAR], DEEP, [40, 69]],
    [
      [17.3, FAR],
      [2.2, FAR],
      [40, 71.5],
    ],
  ],
  [S.RIGHT_FOREARM]: [
    [[17.3, FAR], DEEP, [40, 68.2]],
    [
      [17.3, FAR],
      [3.75, FAR],
      [40, 72],
    ],
  ],
  [S.LEFT_HAND]: [
    [
      [15, 25],
      [9.6, FAR],
      [40, 69],
    ],
  ],
  [S.LEFT_THIGH]: LEG,
  [S.RIGHT_THIGH]: LEG,
  // The leading knee stands higher than the lowest rib behind its thigh.
  [S.LEFT_SHIN]: [
    [[9.9, FAR], DEEP, [-1, 32.7]],
    [
      [9.9, FAR],
      [7, FAR],
      [-1, 34.8],
    ],
  ],
  [S.RIGHT_SHIN]: [[[9.9, FAR], DEEP, [-1, 32.6]]],
  // The tab on each cuff rises beside the lowest plate of the shin.
  [S.LEFT_FOOT]: [
    [[9.9, FAR], DEEP, [-1, 11.7]],
    [
      [9.9, FAR],
      [12, FAR],
      [-1, 14.4],
    ],
  ],
  [S.RIGHT_FOOT]: [
    [[9.9, FAR], DEEP, [-1, 11.2]],
    [
      [9.9, FAR],
      [-3.5, FAR],
      [13, 14.4],
    ],
  ],
};

export function centurionCuts(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== 'centurion-original') return cuts;
  const lower = groupBounds(surfaces, G.Lower);
  const upper = groupBounds(surfaces, G.Upper);
  if (!lower.has || !upper.has) return cuts;
  const floor = lower.lo[2];
  const at = (percent: number) => (percent * (upper.hi[2] - floor)) / 100;
  return cuts.flatMap((cut): ISectionCut[] => {
    const zones = ZONES[cut.section];
    if (!zones) return [cut];
    const left = cut.section.startsWith('left-');
    const sign = left ? -1 : 1;
    return zones.map(([x, y, z]) => {
      const [inner, outer] = [sign * at(x[0]), sign * at(x[1])];
      return {
        section: cut.section,
        group: cut.group,
        mode: SectionCutMode.REMOVE_SHELLS,
        plane: { point: [inner, 0, 0], normal: [sign, 0, 0] },
        bounds: {
          lo: [Math.min(inner, outer), at(y[0]), floor + at(z[0])],
          hi: [Math.max(inner, outer), at(y[1]), floor + at(z[1])],
        },
      };
    });
  });
}
