/**
 * The Dervish's studio fit slid the right torso wall inboard to pass fewer
 * open edges left by the removed weapons. The sculpt matches on both sides,
 * so return that wall to the measure of its own side. Only its x changes.
 *
 * Near that measure a slice can crack beside the chest door cut at one
 * position and close at the next. Take the first position outward whose
 * whole neighbourhood closes.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { defaultBipedSectionCuts } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  type ISectionCut,
  SectionCutMode as Mode,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { BODY_SIDES } from './bodySides';
import { loseSections } from './sectionLoss';
import { countOpenSeams } from './verifySeams';
import { createSectionGeometryCheck } from './verifySections';

// As a share of the body width. A wall this close to its own measure stays
// where the fitter put it.
const SLIDE = 0.0075;
// In body units (the body is 49.5 tall). Every sample this far apart, this
// many to each side of the wall, must close.
const STEP = 0.005;
const BAND = 10;
// Steps outward from the measure before giving up.
const TRAVEL = 60;

const [LEFT, RIGHT] = BODY_SIDES;

/** The print closes without the right torso, and without both. */
function closes(
  surfaces: readonly IMiniatureSurface[],
  plan: readonly ISectionCut[],
): boolean {
  return [[RIGHT.torso], [LEFT.torso, RIGHT.torso]].every((lost) => {
    const { selected, after } = loseSections(surfaces, lost, plan);
    return !countOpenSeams(surfaces, after, selected);
  });
}

export function dervishTorsoCuts(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== 'dervish-dv-6m') return cuts;
  const { has, lo, hi } = groupBounds(surfaces, G.Upper);
  const walls = cuts.filter(
    (c) =>
      c.section === RIGHT.torso &&
      c.group === G.Upper &&
      c.mode === Mode.CLIP_AND_CAP &&
      c.plane.normal[1] === 0 &&
      c.plane.normal[0] > 0.99,
  );
  if (!has || walls.length !== 1) return cuts;
  const seed = defaultBipedSectionCuts(surfaces).find(
    (c) => c.section === RIGHT.torso,
  );
  if (!seed) return cuts;
  const [wall] = walls;
  const [x, y, z] = wall.plane.point;
  // The fitter's share of the half width, taken to this side's own edge.
  const width = hi[0] - lo[0];
  const share =
    Math.abs(seed.plane.point[0] - (lo[0] + hi[0]) / 2) / (width / 2);
  const own = hi[0] * share;
  if (own - x <= width * SLIDE) return cuts;
  const at = (steps: number) => {
    const point: [number, number, number] = [own + steps * STEP, y, z];
    const moved = { ...wall, plane: { ...wall.plane, point } };
    return { moved, plan: cuts.map((c) => (c === wall ? moved : c)) };
  };
  const check = createSectionGeometryCheck(surfaces);
  let clean = 0;
  for (let i = -BAND; i <= TRAVEL + BAND; i++) {
    clean = closes(surfaces, at(i).plan) ? clean + 1 : 0;
    if (clean <= 2 * BAND) continue;
    const { moved, plan } = at(i - BAND);
    if (!check(moved).length) return plan;
  }
  return cuts;
}
