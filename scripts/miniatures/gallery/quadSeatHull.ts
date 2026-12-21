/**
 * Limit weapon fitting to the hull between a rigid quadruped's raised legs.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type {
  ISectionCut,
  ISectionCutBounds,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';

import {
  legChainsForConfiguration,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IGalleryGeometry } from './types';

export interface IQuadSeatHull {
  readonly left: number;
  readonly right: number;
  readonly hip: number;
  elevation(location: L, rear: boolean): number | undefined;
}

/** Only a measured, narrowed pair of flanks distinguishes the body from
 * its knees. A recipe waist may describe the turret, above the whole hull. */
export function quadSeatHull(
  geometry: IGalleryGeometry,
  cuts: readonly ISectionCut[],
  lower: ISectionCutBounds,
): IQuadSeatHull | undefined {
  if (
    !geometry.rigid ||
    legChainsForConfiguration(geometry.configuration).length !== 4
  )
    return;
  const left = cuts.find((c) => c.section === S.LEFT_TORSO);
  const right = cuts.find((c) => c.section === S.RIGHT_TORSO);
  if (!left?.bounds || !right?.bounds) return;
  const leftBounds = left.bounds,
    rightBounds = right.bounds;
  if (leftBounds.lo[0] <= lower.lo[0] || rightBounds.hi[0] >= lower.hi[0])
    return;
  return {
    left: left.plane.point[0],
    right: right.plane.point[0],
    hip: Math.max(leftBounds.lo[2], rightBounds.lo[2]),
    // A fused arch can hide the end of a flank. Try projecting just
    // above the obstructing hip, keeping the muzzle predominantly level.
    elevation(location: L, rear: boolean): number | undefined {
      const side =
        location === L.LEFT_TORSO
          ? leftBounds
          : location === L.RIGHT_TORSO
            ? rightBounds
            : undefined;
      if (side && (rear ? side.lo[1] > lower.lo[1] : side.hi[1] < lower.hi[1]))
        return Math.PI / 12;
    },
  };
}
