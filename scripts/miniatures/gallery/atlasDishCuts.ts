/**
 * The Atlas R3 carries a sensor dish beside the head on its right side.
 * An upright right-torso plane through the dish leaves half of it with a
 * flat cap. Tilt the plane outward at the top so the whole dish remains.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Vec = readonly [number, number, number];

// Measured on both levels of atlas-r3: the dish and its housing are the
// only geometry right of the head, forward of the collar and above the
// shoulder caps. The rim reaches X 6.32 (studio) and X 6.27 (board).
const DISH = { x: 2, y: 2.5, z: 47.6 } as const;

function dishPoints(surfaces: readonly IMiniatureSurface[]) {
  const points: Vec[] = [];
  for (const s of surfaces) {
    if (s.group !== G.Upper) continue;
    for (const v of s.indices) {
      const x = s.positions[3 * v],
        y = s.positions[3 * v + 1],
        z = s.positions[3 * v + 2];
      if (x > DISH.x && y > DISH.y && z > DISH.z) points.push([x, y, z]);
    }
  }
  return points;
}

/** Lowest upper-body vertex between the center line and the plane. */
function hullFloor(surfaces: readonly IMiniatureSurface[], edge: number) {
  let floor = Infinity;
  for (const s of surfaces) {
    if (s.group !== G.Upper) continue;
    for (const v of s.indices) {
      const x = s.positions[3 * v];
      if (x >= 0 && x <= edge) floor = Math.min(floor, s.positions[3 * v + 2]);
    }
  }
  return floor;
}

const side = (cut: ISectionCut, [x, y, z]: Vec) => {
  const { point: p, normal: n } = cut.plane;
  return (x - p[0]) * n[0] + (y - p[1]) * n[1] + (z - p[2]) * n[2];
};

// Gentlest slope first. Each pivot sits just outside the rim at its base.
const SLOPES = Array.from({ length: 10 }, (_, i) => (i + 1) / 100);
const MARGINS = [0.05, 0.125, 0.25];

export function atlasDishCuts(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== 'atlas-r3') return cuts;
  const matches = cuts.filter((c) => c.section === S.RIGHT_TORSO);
  if (matches.length !== 1) return cuts;
  const torso = matches[0];
  const dish = dishPoints(surfaces);
  if (!dish.length || dish.every((q) => side(torso, q) < 0)) return cuts;
  const [nx, ny, nz] = torso.plane.normal;
  if (
    torso.group !== G.Upper ||
    torso.mode !== Mode.CLIP_AND_CAP ||
    torso.bounds ||
    nx !== 1 ||
    ny !== 0 ||
    nz !== 0
  )
    return cuts;

  const width = torso.plane.point[0];
  const rim = Math.max(...dish.map((q) => q[0]));
  // One percent of body height, the fitter's travel unit.
  const top = groupBounds(surfaces, G.Upper);
  const legs = groupBounds(surfaces, G.Lower);
  const unit =
    (Math.max(top.hi[2], legs.hi[2]) - Math.min(top.lo[2], legs.lo[2])) / 100;
  // Keep four fifths of the hull width at the waist, as the fitter does.
  const floor = hullFloor(surfaces, width);
  const check = createSectionGeometryCheck(surfaces);
  for (const slope of SLOPES)
    for (const margin of MARGINS) {
      const x = rim + margin * unit;
      if (x - slope * (DISH.z - floor) < 0.8 * width) continue;
      const length = Math.hypot(1, slope);
      const candidate: ISectionCut = {
        ...torso,
        plane: {
          point: [x, 0, DISH.z],
          normal: [1 / length, 0, -slope / length],
        },
      };
      const plan = cuts.map((c) => (c === torso ? candidate : c));
      if (
        dish.every((q) => side(candidate, q) < 0) &&
        !check(candidate).length &&
        closedCascade(surfaces, plan, candidate)
      )
        return plan;
    }
  return cuts;
}
