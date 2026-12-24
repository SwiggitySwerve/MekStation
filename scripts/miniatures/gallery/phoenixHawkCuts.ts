/**
 * Keep the helmet between the intakes, the heels with the feet and the
 * raised grip in front of the armoured cuff. Dimensions are percentages
 * of the standing height, measured at the centres of complete shells.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { GalleryTable } from './refine';

const body = 'phoenix-hawk-original';

/** Both arm batteries are carried on the gauntlet, clear of the hand. */
export function phoenixHawkArmSeats(table: GalleryTable): GalleryTable {
  if (table.chassisId !== body) return table;
  return {
    ...table,
    hardpoints: table.hardpoints.map((seat) => {
      if (seat.id === 'la-front') return { ...seat, section: S.LEFT_FOREARM };
      if (seat.id === 'ra-front') return { ...seat, section: S.RIGHT_FOREARM };
      return seat;
    }),
  };
}

export function phoenixHawkCuts(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== body) return cuts;
  const lower = groupBounds(surfaces, G.Lower);
  const upper = groupBounds(surfaces, G.Upper);
  if (!lower.has || !upper.has) return cuts;
  const at = (p: number) => (p * (upper.hi[2] - lower.lo[2])) / 100;
  const z = (p: number) => lower.lo[2] + at(p);
  return cuts.flatMap((cut): ISectionCut[] => {
    const { section, group } = cut;
    const { lo, hi } = group === G.Upper ? upper : lower;
    const sign = section.startsWith('left-') ? -1 : 1;
    const side = (x: number, bounds?: ISectionCut['bounds']): ISectionCut => ({
      section,
      group,
      mode: SectionCutMode.REMOVE_SHELLS,
      plane: { point: [sign * at(x), 0, 0], normal: [sign, 0, 0] },
      ...(bounds ? { bounds } : {}),
    });
    const below = (x: number, height: number) =>
      side(x, { lo, hi: [hi[0], hi[1], z(height)] });
    switch (section) {
      case S.HEAD: {
        const above = (height: number, half: number, back: number) => ({
          section,
          group,
          mode: SectionCutMode.REMOVE_SHELLS,
          plane: {
            point: [0, 0, z(height)] as const,
            normal: [0, 0, 1] as const,
          },
          bounds: {
            lo: [at(-half), back, z(height)] as const,
            hi: [at(half), hi[1], hi[2]] as const,
          },
        });
        // The socket under the jaw hangs lower than the collar behind it.
        return [above(77, 7.6, lo[1]), above(75.5, 2, at(11))];
      }
      case S.LEFT_TORSO:
      case S.RIGHT_TORSO:
        return [side(7.6)];
      case S.LEFT_UPPER_ARM:
      case S.RIGHT_UPPER_ARM:
        return [side(17.8)];
      case S.LEFT_FOREARM:
      case S.RIGHT_FOREARM:
        // The receiver on the raised arm stands above its elbow.
        return [
          below(17.8, 63),
          ...(sign > 0 ? [side(17.8, { lo: [lo[0], at(9), lo[2]], hi })] : []),
        ];
      case S.RIGHT_HAND:
        return [side(17.8, { lo: [lo[0], at(21), lo[2]], hi })];
      case S.LEFT_HAND:
        return [below(17.8, 49.5)];
      case S.LEFT_THIGH:
      case S.RIGHT_THIGH:
        // The ball reaches inward past the belt but behind its front hinge.
        return [
          side(7.1),
          side(5.5, { lo: [lo[0], at(-3), z(49)], hi: [hi[0], at(3), z(52)] }),
        ];
      case S.LEFT_SHIN:
      case S.RIGHT_SHIN:
        return [below(0, 33)];
      case S.LEFT_FOOT:
        return [below(0, 10)];
      case S.RIGHT_FOOT:
        return [below(0, 14.7)];
      default:
        return [cut];
    }
  });
}
