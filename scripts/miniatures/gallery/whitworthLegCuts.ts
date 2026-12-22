/**
 * The WTH-1 thighs lean inward and join a broad hip block well above the
 * flat root cut, so that cut leaves the top of each thigh plate hanging.
 * Remove each side whole up to the waist, beside the crotch between them.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { bipedLegs, solePelvis } from './bipedLegCuts';
import { nestedLeg } from './cutsLegSeams';
import { jumpContours } from './jumpCuts';
import { stripMesh } from './stripMesh';
import { createSectionGeometryCheck } from './verifySections';

export function whitworthLegCuts(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== 'whitworth-wth-1') return cuts;
  const found = bipedLegs(surfaces, cuts);
  if (!found) return cuts;
  const { waist, center, legs } = found;
  const flat = legs[0].root.plane.point[2];
  if (flat !== legs[1].root.plane.point[2]) return cuts;

  // Just above the flat cut the crotch hangs alone between the two thighs.
  // Each wall stands midway across the gap between the crotch and a thigh.
  const mesh = stripMesh(surfaces, G.Lower);
  const slice = flat + (waist - flat) / 8;
  const profiles = jumpContours(mesh, slice);
  const crotch = profiles.filter((b) => b.min.x < center && b.max.x > center);
  if (crotch.length !== 1) return cuts;
  const [{ min, max }] = crotch;
  const inside = [
    Math.max(...profiles.filter((b) => b.max.x < min.x).map((b) => b.max.x)),
    Math.min(...profiles.filter((b) => b.min.x > max.x).map((b) => b.min.x)),
  ];
  if (!inside.every(Number.isFinite)) return cuts;
  const walls = [(inside[0] + min.x) / 2, (inside[1] + max.x) / 2];

  // A leaning thigh crossing either wall below the slice would leave its
  // inside face behind as a sliver. Every contour must clear both walls.
  const step = (slice - legs[0].knee.plane.point[2]) / 16;
  for (let z = legs[0].knee.plane.point[2]; z <= slice; z += step)
    for (const b of jumpContours(mesh, z))
      if (walls.some((w) => b.min.x < w && b.max.x > w)) return cuts;

  // Hinge a 45 degree plane on the top edge of each wall. The whole box
  // outside the wall lies below it, including faces level with the waist.
  const check = createSectionGeometryCheck(surfaces);
  const changes = new Map<ISectionCut, ISectionCut>();
  for (const [side, { root, bounds, knee, ankle }] of legs.entries()) {
    const sign = side ? 1 : -1,
      wall = walls[side];
    const { lo, hi } = bounds;
    const next: ISectionCut = {
      ...root,
      plane: {
        point: [wall, 0, waist],
        normal: [sign * Math.SQRT1_2, 0, -Math.SQRT1_2],
      },
      bounds: side
        ? { lo: [wall, lo[1], lo[2]], hi }
        : { lo, hi: [wall, hi[1], hi[2]] },
    };
    if (check(next).length || !nestedLeg(surfaces, next, [knee, ankle]))
      return cuts;
    changes.set(root, next);
  }

  // Both losses together must leave one closed pelvis that ends at the
  // crotch, with nothing hanging below the original root cut.
  const selected = [...changes.values()];
  const bridge = solePelvis(surfaces, selected);
  if (!bridge || bridge.shells[0].lo[2] <= flat) return cuts;
  return cuts.map((c) => changes.get(c) ?? c);
}
