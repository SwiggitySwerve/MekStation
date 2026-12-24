/** @spec docs/miniature-weapon-mounts.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { FrameVec3 } from '@/components/gameplay/miniatureHierarchy/frames';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

/** Select shell centres in hundredths of standing height. The right fist
 * sits beside the launcher and the left wrist swings below the waist. */
export function commandoCuts(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== 'commando-original') return cuts;
  const upper = groupBounds(surfaces, G.Upper);
  const lower = groupBounds(surfaces, G.Lower);
  if (!upper.has || !lower.has) return cuts;
  const unit = (upper.hi[2] - lower.lo[2]) / 100;
  const shoulder = 17.55;
  const hip = 4.35;
  const at = (x: number, y: number, z: number): FrameVec3 => [
    x * unit,
    y * unit,
    lower.lo[2] + z * unit,
  ];
  return cuts.map((cut) => {
    const { section, group } = cut;
    const left = section.startsWith('left-');
    const side = left ? -1 : 1;
    const whole = (
      point: FrameVec3,
      normal: FrameVec3,
      bounds?: ISectionCut['bounds'],
    ): ISectionCut => ({
      section,
      group,
      mode: SectionCutMode.REMOVE_SHELLS,
      plane: { point, normal },
      ...(bounds ? { bounds } : {}),
    });
    const band = (start: number, end: number, top = 100) => ({
      lo: at(left ? -end : start, -40, 0),
      hi: at(left ? -start : end, 40, top),
    });
    switch (section) {
      case S.HEAD:
        return whole(at(0, 0, 77), [0, 0, 1], band(-9.8, 9.8));
      case S.LEFT_TORSO:
      case S.RIGHT_TORSO:
        return whole(
          at(side * 6.7, 0, 0),
          [side, 0, 0],
          band(6.7, shoulder, 80),
        );
      case S.LEFT_UPPER_ARM:
      case S.RIGHT_UPPER_ARM:
        return whole(at(side * shoulder, 0, 0), [side, 0, 0]);
      case S.RIGHT_FOREARM:
        return whole(at(0, 9.3, 0), [0, 1, 0], band(shoulder, 40));
      case S.RIGHT_HAND:
        return whole(at(0, 23, 0), [0, 1, 0], band(shoulder, 25.3));
      case S.LEFT_FOREARM:
      case S.LEFT_HAND:
        return whole(
          at(0, 0, section === S.LEFT_HAND ? 48.1 : 60.8),
          [0, 0, -1],
          band(shoulder, 40),
        );
      case S.LEFT_THIGH:
      case S.RIGHT_THIGH:
        return whole(at(side * hip, 0, 0), [side, 0, 0]);
      case S.LEFT_SHIN:
      case S.RIGHT_SHIN:
        return whole(at(0, 0, left ? 29.3 : 33.2), [0, 0, -1], band(hip, 40));
      case S.LEFT_FOOT:
      case S.RIGHT_FOOT:
        return whole(at(0, 0, 11.3), [0, 0, -1], band(hip, 40));
      default:
        return cut;
    }
  });
}
