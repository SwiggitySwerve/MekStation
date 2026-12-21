/**
 * The WTH-1 thighs lean inward and join a broad hip block well above the
 * flat root cut, so that cut leaves the top of each thigh plate hanging.
 * Remove each side whole up to the waist, beside the crotch between them.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  type ISectionCut,
  SectionCutMode as Mode,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { legChainsForConfiguration } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { nestedLeg } from './cutsLegSeams';
import { jumpContours } from './jumpCuts';
import { stripMesh } from './stripMesh';
import { countOpenSeams } from './verifySeams';
import { createSectionGeometryCheck } from './verifySections';

export function whitworthLegCuts(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== 'whitworth-wth-1') return cuts;
  const lower = groupBounds(surfaces, G.Lower);
  if (!lower.has || !surfaces.some((s) => s.group === G.Upper)) return cuts;
  const waist = lower.hi[2];
  const legs = [];
  for (const { thigh, shin, foot } of legChainsForConfiguration(C.BIPED)) {
    const chain = [thigh, shin, foot].map((id) =>
      cuts.filter((c) => c.section === id),
    );
    if (chain.some((row) => row.length !== 1)) return cuts;
    const [root, knee, ankle] = chain.map((row) => row[0]);
    if (
      [root, knee, ankle].some(
        (c) =>
          c.group !== G.Lower ||
          c.mode !== Mode.CLIP_AND_CAP ||
          !c.clipBounds ||
          !c.bounds ||
          c.plane.normal[2] !== -1,
      ) ||
      !root.bounds ||
      root.bounds.hi[2] !== waist ||
      ankle.plane.point[2] >= knee.plane.point[2] ||
      knee.plane.point[2] >= root.plane.point[2]
    )
      return cuts;
    legs.push({ root, bounds: root.bounds, knee, ankle });
  }
  const center = legs[0].bounds.hi[0];
  if (center !== legs[1].bounds.lo[0]) return cuts;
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
  const result = segmentBodySurfaces(
    surfaces,
    selected.map((c) => c.section),
    selected,
  );
  const bridge = stripMesh(result.surfaces, G.Lower);
  if (
    bridge.shells.length !== 1 ||
    bridge.shells[0].lo[2] <= flat ||
    countOpenSeams(surfaces, result.surfaces, selected)
  )
    return cuts;
  return cuts.map((c) => changes.get(c) ?? c);
}
