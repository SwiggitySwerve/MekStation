/**
 * The Archer and Atlas conversions split the print above the leg armor.
 * The frame band between the armor and the waist is the underside of the
 * torso, yet it stays in the lower group. A side torso loss used to leave
 * that band standing outboard of the cut as a flat-topped wedge. Clip it
 * on a vertical plane through the same wall at the waist, just above the
 * armor, so the legs stay whole. A tilted wall clipped as-is would leave
 * its bounded floor open where it crosses the band.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { closedCascade, createSectionGeometryCheck } from './verifySections';

// Measured on both levels: the band is frame only. Archer 24.23 to 26.01,
// Atlas 28.43 to 30.24.
const MODELS = new Set(['archer-primitive', 'atlas-r3']);

function armorTop(surfaces: readonly IMiniatureSurface[]) {
  let top = -Infinity;
  for (const s of surfaces)
    if (s.group === G.Lower && s.material === M.Armor)
      for (let i = 2; i < s.positions.length; i += 3)
        top = Math.max(top, s.positions[i]);
  return top;
}

/** The side wall that reaches lowest, which owns the torso's flank. */
function sideWall(cuts: readonly ISectionCut[], section: S) {
  const walls = cuts.filter(
    (c) =>
      c.section === section &&
      c.group === G.Upper &&
      c.mode === Mode.CLIP_AND_CAP &&
      Math.abs(c.plane.normal[0]) > 0.9,
  );
  return walls.sort(
    (a, b) => (a.bounds?.lo[2] ?? -Infinity) - (b.bounds?.lo[2] ?? -Infinity),
  )[0];
}

export function waistTrimCuts(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (!MODELS.has(modelId)) return cuts;
  const sides = [S.LEFT_TORSO, S.RIGHT_TORSO];
  if (cuts.some((c) => c.group === G.Lower && sides.includes(c.section)))
    return cuts;
  const lower = groupBounds(surfaces, G.Lower);
  const waist = lower.hi[2],
    armor = armorTop(surfaces);
  if (!lower.has || !(armor < waist)) return cuts;
  // Stay clear of the armor so the clip never cuts a leg plate.
  const floor = armor + (waist - armor) / 64;
  const trims: ISectionCut[] = [];
  for (const section of sides) {
    const wall = sideWall(cuts, section);
    if (!wall) return cuts;
    // The wall's own point where it crosses y = 0 at the waist.
    const [nx, ny, nz] = wall.plane.normal,
      [px, py, pz] = wall.plane.point;
    const x = px + (ny * py - nz * (waist - pz)) / nx;
    const sign = Math.sign(nx);
    trims.push({
      section,
      group: G.Lower,
      mode: Mode.CLIP_AND_CAP,
      clipBounds: true,
      plane: { point: [x, 0, waist], normal: [sign, 0, 0] },
      bounds: {
        lo: [lower.lo[0] - 1, lower.lo[1] - 1, floor],
        hi: [lower.hi[0] + 1, lower.hi[1] + 1, waist + 1],
      },
    });
  }
  const plan = [...cuts, ...trims];
  const check = createSectionGeometryCheck(surfaces);
  return trims.every(
    (t) => !check(t).length && closedCascade(surfaces, plan, t),
  )
    ? plan
    : cuts;
}
