/**
 * The Locust print's conversion waist runs through both hip drums. An
 * unbounded side-torso plane takes each drum's upper half with the hull
 * side and leaves the lower half standing on its leg with a flat dark top.
 * Bound each side-torso cut above the drum, at the underside of the hull
 * side, so the drum stays whole with the leg that survives the loss.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { createSectionGeometryCheck } from './verifySections';

const SIDES = [
  [S.LEFT_TORSO, -1],
  [S.RIGHT_TORSO, 1],
] as const;

/** The height between the drum's top and the hull side above it: the
 * drum is the upper geometry outboard of the cut within the lateral band
 * it occupies on the waist plane; the hull is everything outside that band. */
function drumClearance(
  surfaces: readonly IMiniatureSurface[],
  sign: number,
  reach: number,
  waist: number,
  unit: number,
): number | undefined {
  const points: number[][] = [];
  for (const { group, positions: p } of surfaces)
    if (group === G.Upper)
      for (let i = 0; i < p.length; i += 3)
        if (sign * p[i] > reach) points.push([p[i + 1], p[i + 2]]);
  const seat = points.filter(([, z]) => z <= waist + unit / 100);
  if (!seat.length) return;
  const lo = Math.min(...seat.map(([y]) => y)),
    hi = Math.max(...seat.map(([y]) => y));
  const band = (y: number) => y >= lo - unit / 10 && y <= hi + unit / 10;
  let hull = Infinity;
  for (const [y, z] of points) if (!band(y)) hull = Math.min(hull, z);
  let drum = -Infinity;
  for (const [y, z] of points)
    if (band(y) && z < hull) drum = Math.max(drum, z);
  if (!(drum > waist) || !(hull - drum > unit / 10)) return;
  return (drum + hull) / 2;
}

export function locustHipCuts(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== 'locust-primitive') return cuts;
  const upper = groupBounds(surfaces, G.Upper);
  const unit = (upper.hi[2] - groupBounds(surfaces, G.Lower).lo[2]) / 100;
  const waist = upper.lo[2];
  const check = createSectionGeometryCheck(surfaces);
  const changes = new Map<ISectionCut, ISectionCut>();
  for (const [section, sign] of SIDES) {
    const matches = cuts.filter((c) => c.section === section);
    const [cut] = matches;
    const [nx, ny, nz] = cut?.plane.normal ?? [];
    if (
      matches.length !== 1 ||
      cut.group !== G.Upper ||
      cut.mode !== SectionCutMode.CLIP_AND_CAP ||
      cut.bounds ||
      nx !== sign ||
      ny !== 0 ||
      nz !== 0
    )
      return cuts;
    const reach = sign * cut.plane.point[0];
    const floor = drumClearance(surfaces, sign, reach, waist, unit);
    if (floor === undefined) return cuts;
    const bounded: ISectionCut = {
      ...cut,
      bounds: {
        // Only the floor meets the print; the other walls clear it.
        lo: [upper.lo[0] - unit, upper.lo[1] - unit, floor],
        hi: [upper.hi[0] + unit, upper.hi[1] + unit, upper.hi[2] + unit],
      },
      clipBounds: true,
    };
    if (check(bounded).length) return cuts;
    changes.set(cut, bounded);
  }
  return cuts.map((c) => changes.get(c) ?? c);
}
