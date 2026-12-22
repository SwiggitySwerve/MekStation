/**
 * The Warhammer's searchlight post and rack base rise from the shoulders
 * between the head box and each side wall. The welded-fixture cut floor
 * sits a little above the shoulder, so a side torso loss left a capped tab
 * on the shoulder line. Lower each floor to just above the surrounding
 * shoulder, measured away from the fixture's own walls.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Vec = readonly [number, number, number];

// Half a model unit: wider than the post's lean, narrower than the gap to
// the next shoulder detail (1.5 units on the left, 1 on the right).
const CELL = 0.5;

function upperPoints(surfaces: readonly IMiniatureSurface[]) {
  const points: Vec[] = [];
  for (const s of surfaces)
    if (s.group === G.Upper)
      for (let i = 0; i < s.positions.length; i += 3)
        points.push([s.positions[i], s.positions[i + 1], s.positions[i + 2]]);
  return points;
}

/** A fixture cut removes everything outboard of the head box above a base. */
function isFixture(c: ISectionCut) {
  const [nx, ny, nz] = c.plane.normal;
  return (
    c.group === G.Upper &&
    c.mode === Mode.CLIP_AND_CAP &&
    c.clipBounds === true &&
    !!c.bounds &&
    c.bounds.lo[2] === c.plane.point[2] &&
    Math.abs(nx) === 1 &&
    ny === 0 &&
    nz === 0
  );
}

function lowered(
  fixture: ISectionCut,
  wall: ISectionCut,
  points: readonly Vec[],
): ISectionCut | undefined {
  const sign = fixture.plane.normal[0];
  const inner = sign * fixture.plane.point[0],
    outer = sign * wall.plane.point[0];
  const base = fixture.plane.point[2];
  if (!(inner < outer)) return;
  const strip = points.filter(([x]) => sign * x > inner && sign * x < outer);
  // Ignore the shoulder within a cell of the fixture's own walls; a
  // decimated or leaning wall can dip below the floor beside the post.
  const post = strip.filter(([, , z]) => z >= base);
  if (!post.length) return;
  const cell = ([x, y]: Vec) => [Math.floor(x / CELL), Math.floor(y / CELL)];
  const cells = new Set(post.map((p) => cell(p).join(',')));
  const near = (p: Vec) => {
    const [i, j] = cell(p);
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        if (cells.has(i + a + ',' + (j + b))) return true;
    return false;
  };
  let shoulder = -Infinity;
  for (const p of strip)
    if (p[2] < base && !near(p)) shoulder = Math.max(shoulder, p[2]);
  if (!(shoulder < base)) return;
  const floor = shoulder + (base - shoulder) / 8;
  const { lo: blo, hi: bhi } = fixture.bounds!;
  return {
    ...fixture,
    plane: {
      point: [fixture.plane.point[0], fixture.plane.point[1], floor],
      normal: fixture.plane.normal,
    },
    bounds: { lo: [blo[0], blo[1], floor], hi: bhi },
  };
}

export function warhammerShoulderCuts(
  modelId: string,
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
): readonly ISectionCut[] {
  if (modelId !== 'warhammer-primitive') return cuts;
  const points = upperPoints(surfaces);
  const changes = new Map<ISectionCut, ISectionCut>();
  for (const section of [S.LEFT_TORSO, S.RIGHT_TORSO]) {
    const own = cuts.filter((c) => c.section === section);
    const fixtures = own.filter(isFixture);
    // The side wall reaches below the fixture base on the same side.
    const walls = own.filter(
      (c) =>
        c !== fixtures[0] &&
        c.group === G.Upper &&
        c.mode === Mode.CLIP_AND_CAP &&
        c.plane.normal[0] === fixtures[0]?.plane.normal[0] &&
        (!c.bounds || c.bounds.lo[2] < fixtures[0].plane.point[2]),
    );
    if (fixtures.length !== 1 || walls.length !== 1) return cuts;
    const next = lowered(fixtures[0], walls[0], points);
    if (!next) return cuts;
    changes.set(fixtures[0], next);
  }
  const plan = cuts.map((c) => changes.get(c) ?? c);
  const check = createSectionGeometryCheck(surfaces);
  return [...changes.values()].every(
    (c) => !check(c).length && closedCascade(surfaces, plan, c),
  )
    ? plan
    : cuts;
}
