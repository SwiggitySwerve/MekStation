/**
 * Replace both thigh cuts of a biped print, each beside its own hip wall.
 * Separate from the leg chains so those stay free of the section checks.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import type { IBipedLegs } from './bipedLegCuts';

import { nestedLeg } from './cutsLegSeams';
import { createSectionGeometryCheck } from './verifySections';

interface IThighFit {
  /** The inner face of the thigh's box. */
  readonly wall: number;
  readonly plane: ISectionCut['plane'];
}

/** The new cut for each old root, left first, or nothing when either new
 * cut fails the section check or no longer contains the leg below it. */
export function replaceThighRoots(
  surfaces: readonly IMiniatureSurface[],
  { legs }: IBipedLegs,
  fits: readonly IThighFit[],
): ReadonlyMap<ISectionCut, ISectionCut> | undefined {
  const check = createSectionGeometryCheck(surfaces);
  const changes = new Map<ISectionCut, ISectionCut>();
  for (const [side, { root, bounds, knee, ankle }] of legs.entries()) {
    const { wall, plane } = fits[side];
    const { lo, hi } = bounds;
    const next: ISectionCut = {
      ...root,
      plane,
      bounds: side
        ? { lo: [wall, lo[1], lo[2]], hi }
        : { lo, hi: [wall, hi[1], hi[2]] },
    };
    if (check(next).length || !nestedLeg(surfaces, next, [knee, ankle])) return;
    changes.set(root, next);
  }
  return changes;
}
