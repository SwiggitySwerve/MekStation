/**
 * The Archer's two rack collars sit behind the neck plane, so both side
 * walls first stop there. Only a wall outboard of the head box is later
 * carried forward, and this print is about 0.08 off centre: the right wall
 * qualifies and the left one misses by 0.12, leaving half a vent housing
 * standing past its cut face. Carry both walls to the front of the print.
 * The body also holds a loose belt plate under each flank. It is hidden
 * until its side torso leaves, and then shows as a hairline beside the
 * waist. Where the wall shaves the hidden plate, the plate's cross-section
 * leaves a hole in the cut face, so the whole plate leaves with that side
 * instead of being trimmed.
 * The general checks pass with the leftovers in place, so stop when a later
 * body no longer fits this.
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

import { selectsExactly } from './cutsShell';
import { stripMesh } from './stripMesh';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

const SIDES = [
  [S.LEFT_TORSO, -1],
  [S.RIGHT_TORSO, 1],
] as const;

export function archerCutLeftovers(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== 'archer-primitive') return cuts;
  const front = groupBounds(surfaces, G.Upper).hi[1];
  const mesh = stripMesh(surfaces, G.Upper);
  const check = createSectionGeometryCheck(surfaces);
  const plan = [...cuts];
  const plates: ISectionCut[] = [];
  for (const [section, sign] of SIDES) {
    const index = cuts.findIndex(
      (c) =>
        c.section === section &&
        c.group === G.Upper &&
        c.mode === Mode.CLIP_AND_CAP &&
        c.plane.normal[0] === sign,
    );
    const wall = cuts[index];
    if (!wall?.bounds || !wall.clipBounds)
      throw Error('Archer cut leftovers: no bounded wall for ' + section);
    const { lo, hi } = wall.bounds;
    if (hi[1] < front)
      plan[index] = {
        ...wall,
        bounds: { lo, hi: [hi[0], front, hi[2]] },
      };
    // A plate the wall only shaves: all armor, nearly all of it inboard.
    const x = wall.plane.point[0];
    const loose = mesh.shells.filter((s) => {
      const outer = sign * ((sign < 0 ? s.lo[0] : s.hi[0]) - x);
      const inner = sign * ((sign < 0 ? s.hi[0] : s.lo[0]) - x);
      return (
        outer > 0 &&
        inner < 0 &&
        outer < (s.hi[0] - s.lo[0]) / 8 &&
        s.triangles.every((t) => mesh.materialByTriangle[t] === M.Armor)
      );
    });
    if (loose.length !== 1)
      throw Error('Archer cut leftovers: no single belt plate in ' + section);
    const [plate] = loose;
    const remove: ISectionCut = {
      section,
      group: G.Upper,
      mode: Mode.REMOVE_SHELLS,
      plane: { point: [0, 0, 0], normal: [sign, 0, 0] },
      bounds: {
        lo: [plate.lo[0], plate.lo[1], plate.lo[2]],
        hi: [plate.hi[0], plate.hi[1], plate.hi[2]],
      },
    };
    if (!selectsExactly(surfaces, mesh, remove, loose))
      throw Error('Archer cut leftovers: belt plate not separable, ' + section);
    plates.push(remove);
  }
  const result = [...plan, ...plates];
  if (
    plan.some(
      (c, i) =>
        c !== cuts[i] &&
        (check(c).length || !closedCascade(surfaces, result, c)),
    )
  )
    throw Error('Archer cut leftovers: the longer torso wall does not close');
  return result;
}
