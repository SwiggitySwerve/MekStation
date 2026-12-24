/**
 * The Vindicator strides with one hip shield hanging beside its gun arm and a
 * lens pod on the helmet. Select whole parts by their shell centres, in percent
 * of print height.
 * @spec docs/miniature-weapon-mounts.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { GalleryTable } from './refine';

export const VINDICATOR = 'vindicator-original';

/** The gun arm has no hand, and the left case lies beside the hand: both arm
 * guns belong to the forearm. */
export function vindicatorArmSeats(table: GalleryTable): GalleryTable {
  if (table.chassisId !== VINDICATOR) return table;
  return {
    ...table,
    hardpoints: table.hardpoints.map((seat) => {
      if (seat.id === 'la-front') return { ...seat, section: S.LEFT_FOREARM };
      if (seat.id === 'ra-front') return { ...seat, section: S.RIGHT_FOREARM };
      return seat;
    }),
  };
}

interface IWhole {
  readonly lo: FrameVec3;
  readonly hi: FrameVec3;
  /** Direction and distance of a plane; without it the box is enough. */
  readonly beyond?: readonly [normal: FrameVec3, offset: number];
}

/** Boxes and planes that hold exactly the shell centres of one section. */
const WHOLE: Partial<Record<S, IWhole>> = {
  [S.HEAD]: {
    lo: [-11.2, -10.3, 83.6],
    hi: [8, 11.7, 98.9],
    beyond: [[0.78, 0.119, 0.614], 45.67],
  },
  [S.LEFT_TORSO]: { lo: [-36.8, -10.9, 52.9], hi: [-5.8, 18.8, 84.8] },
  [S.RIGHT_TORSO]: { lo: [7.2, -11.4, 53.6], hi: [31, 8.4, 84.8] },
  [S.LEFT_UPPER_ARM]: {
    lo: [-36.8, -7, 52.9],
    hi: [-14.8, 18.8, 84.5],
    beyond: [[-0.687, -0.726, 0.004], 7.31],
  },
  [S.RIGHT_UPPER_ARM]: { lo: [14.8, -11.4, 53.6], hi: [31, 7.7, 84.5] },
  [S.LEFT_FOREARM]: {
    lo: [-36.8, -7, 52.9],
    hi: [-23.5, 18.8, 67.5],
    beyond: [[-0.417, -0.072, -0.906], -48.46],
  },
  [S.RIGHT_FOREARM]: { lo: [22.1, -11.4, 53.6], hi: [31, 7.7, 65.5] },
  [S.LEFT_HAND]: { lo: [-36.2, 8.1, 52.9], hi: [-30.7, 18.8, 63.3] },
  [S.LEFT_THIGH]: { lo: [-23, -25.4, 0.4], hi: [-5.9, 7.1, 60.1] },
  [S.RIGHT_THIGH]: {
    lo: [1.7, -5.5, 0.4],
    hi: [19.7, 31, 60.7],
    beyond: [[0.96, 0.107, -0.259], -8.34],
  },
  [S.LEFT_SHIN]: { lo: [-23, -25.4, 0.4], hi: [-5.9, 7.1, 33.3] },
  [S.RIGHT_SHIN]: {
    lo: [1.7, 8.9, 0.4],
    hi: [17.2, 31, 44.5],
    beyond: [[-0.128, 0.662, -0.738], -21.52],
  },
  [S.LEFT_FOOT]: { lo: [-23, -25.4, 0.4], hi: [-6.8, -4.6, 7.4] },
  [S.RIGHT_FOOT]: { lo: [1.7, 11.6, 0.4], hi: [17.2, 31, 7.4] },
};

export function vindicatorCuts(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== VINDICATOR) return cuts;
  const upper = groupBounds(surfaces, G.Upper);
  const lower = groupBounds(surfaces, G.Lower);
  if (!upper.has || !lower.has) return cuts;
  const floor = lower.lo[2];
  const unit = (upper.hi[2] - floor) / 100;
  const place = ([x, y, z]: FrameVec3): FrameVec3 => [
    x * unit,
    y * unit,
    floor + z * unit,
  ];
  return cuts
    .filter((cut) => cut.section !== S.RIGHT_HAND)
    .map((cut): ISectionCut => {
      const part = WHOLE[cut.section];
      if (!part) return cut;
      const lo = place(part.lo);
      const [n, d] = part.beyond ?? [[0, 0, 1], part.lo[2]];
      const l = Math.hypot(...n);
      const normal: FrameVec3 = [n[0] / l, n[1] / l, n[2] / l];
      return {
        section: cut.section,
        group: cut.group,
        mode: SectionCutMode.REMOVE_SHELLS,
        plane: {
          point: place([normal[0] * d, normal[1] * d, normal[2] * d]),
          normal,
        },
        bounds: { lo, hi: place(part.hi) },
      };
    });
}
