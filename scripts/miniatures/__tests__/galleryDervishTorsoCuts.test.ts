/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { BODY_SIDES } from '../gallery/bodySides';
import { dervishTorsoCuts } from '../gallery/dervishTorsoCuts';
import { readGalleryJobs } from '../gallery/inputs';
import { newlyLoose } from '../gallery/loosePieces';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster } from '../gallery/rosters';
import { loseSections } from '../gallery/sectionLoss';
import { selectGalleryPrint } from '../gallery/selection';
import * as seams from '../gallery/verifySeams';
import * as sections from '../gallery/verifySections';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
// Passed through, so one test can make the module's two checks fail.
jest.mock('../gallery/verifySeams', () => {
  const actual = jest.requireActual<typeof seams>('../gallery/verifySeams');
  return { ...actual, countOpenSeams: jest.fn(actual.countOpenSeams) };
});
jest.mock('../gallery/verifySections', () => {
  const actual = jest.requireActual<typeof sections>(
    '../gallery/verifySections',
  );
  return {
    ...actual,
    createSectionGeometryCheck: jest.fn(actual.createSectionGeometryCheck),
  };
});

const model = 'dervish-dv-6m';

// Measured on the print, in body units (the body is 49.5 tall). The side
// torso starts above 28.35. Losing it leaves nothing further out than 6.65
// there, and nothing at any height beyond 11.1, where only the arm reaches.
// The arm's own cut face sits at 12.21.
const TORSO_BOTTOM = 28.35;
const TORSO_BEYOND = 6.65;
const ARM_BEYOND = 11.1;
const SEVERED_BEYOND = 12.25;
// Where each side torso wall stands. Only the studio right one moved.
const WALLS = {
  studio: [-6.5092236328125, 6.589948120117188],
  board: [-6.510401000976563, 6.265795288085938],
};
const FITTED_STUDIO_RIGHT = 5.396198120117187;
// The studio walls match the sculpt's two equal sides this closely.
const STUDIO_TOLERANCE = 0.1;
// All four walls, where they meet the torso underside. Board right tilts and
// sits at 6.295 there; it is left as fitted because moving it opens holes.
const WALL_TOLERANCE = 0.35;
// The band around the studio right wall that must not crack.
const BAND = 0.05;
const SAMPLE = 0.002;

const [LEFT, RIGHT] = BODY_SIDES;
const LOSSES: readonly (readonly S[])[] = [
  ...BODY_SIDES.flatMap((s) => [[s.arm], [s.torso], [s.thigh]]),
  [LEFT.torso, RIGHT.torso],
  [S.HEAD],
];

async function read() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([], [model]);
  const roster = await readGalleryRoster(model, C.BIPED);
  const print = selectGalleryPrint(
    job,
    recipes,
    new Map([[model, roster]]),
    directory,
  );
  const { record } = await prepareBody(job, recipes, directory, false);
  return { print, record };
}
let pending: ReturnType<typeof read> | undefined;

/** The bare body and its final cuts, exactly as the gallery builds them. */
async function load(level: MountLevel) {
  const { print, record } = await (pending ??= read());
  expect(record.modelId).toBe(model);
  const body = print[level].strip.surfaces;
  const { table, surfaceHash } = record.levels[level];
  expect(surfaceDigest(body)).toBe(surfaceHash);
  return {
    body,
    cuts: table.sectionCuts!,
    configuration: table.configuration,
  };
}

/** The side wall of a torso cut, not the chest door cut beside it. */
function wall(cuts: readonly ISectionCut[], section: S) {
  const found = cuts.filter(
    (c) => c.section === section && Math.abs(c.plane.normal[0]) > 0.9,
  );
  expect(found).toHaveLength(1);
  return found[0];
}

/** Distance from the center line where the wall meets the torso underside. */
function reach({ plane: { point, normal } }: ISectionCut) {
  return Math.abs(
    point[0] - (normal[2] * (TORSO_BOTTOM - point[2])) / normal[0],
  );
}

/** The cuts with the studio right wall at another x. */
function withRightAt(cuts: readonly ISectionCut[], x: number) {
  const right = wall(cuts, RIGHT.torso);
  const [, y, z] = right.plane.point;
  const point: [number, number, number] = [x, y, z];
  const moved = { ...right, plane: { ...right.plane, point } };
  return cuts.map((c) => (c === right ? moved : c));
}

/** Upper-body triangles reaching past x (outward on one side) and above z. */
function beyond(
  mesh: readonly IMiniatureSurface[],
  sign: number,
  x: number,
  z: number,
) {
  let total = 0;
  for (const { group, positions: p, indices } of mesh) {
    if (group !== G.Upper) continue;
    for (let i = 0; i < indices.length; i += 3) {
      const corners = [0, 1, 2].map((j) => 3 * indices[i + j]);
      if (
        corners.some((v) => sign * p[v] > x) &&
        corners.some((v) => p[v + 2] > z)
      )
        total++;
    }
  }
  return total;
}

const triangles = (mesh: readonly IMiniatureSurface[]) =>
  mesh.reduce((sum, s) => sum + s.indices.length / 3, 0);

for (const level of LEVELS) {
  itWithModels(
    'stands the Dervish side torso walls where they belong at ' + level,
    async () => {
      const { cuts } = await load(level);
      const [left, right] = [LEFT, RIGHT].map((s) => wall(cuts, s.torso));
      expect(left.plane.point[0]).toBeCloseTo(WALLS[level][0], 4);
      expect(right.plane.point[0]).toBeCloseTo(WALLS[level][1], 4);
    },
    600000,
  );

  itWithModels(
    'drops only what is lost from the Dervish, closed, at ' + level,
    async () => {
      const { body, cuts, configuration } = await load(level);
      const intact = surfaceDigest(body);
      const loose = newlyLoose(body);
      for (const lost of LOSSES) {
        const { after, selected } = loseSections(
          body,
          lost,
          cuts,
          configuration,
        );
        const seen = { lost, open: 0, loose: [] as readonly string[] };
        expect({
          lost,
          open: seams.countOpenSeams(body, after, selected),
          loose: loose(after),
        }).toEqual(seen);
        expect(triangles(after)).toBeLessThan(triangles(body));
        for (const { sign, arm, torso } of BODY_SIDES) {
          if (lost.includes(torso)) {
            expect(
              beyond(body, sign, TORSO_BEYOND, TORSO_BOTTOM),
            ).toBeGreaterThan(100);
            expect(beyond(after, sign, TORSO_BEYOND, TORSO_BOTTOM)).toBe(0);
            expect(beyond(after, sign, ARM_BEYOND, 0)).toBe(0);
          }
          if (lost.includes(arm)) {
            expect(beyond(body, sign, SEVERED_BEYOND, 0)).toBeGreaterThan(100);
            expect(beyond(after, sign, SEVERED_BEYOND, 0)).toBe(0);
          }
        }
      }
      expect(loseSections(body, [], cuts, configuration).after).toBe(body);
      expect(surfaceDigest(body)).toBe(intact);
    },
    600000,
  );
}

itWithModels(
  'cuts both Dervish sides alike at studio and board',
  async () => {
    const walls: ISectionCut[] = [];
    for (const level of LEVELS) {
      const { cuts } = await load(level);
      for (const { torso } of BODY_SIDES) walls.push(wall(cuts, torso));
    }
    const reaches = walls.map(reach);
    const [studioLeft, studioRight] = [0, 1].map(
      (side) => reaches[2 * LEVELS.indexOf(MountLevel.Studio) + side],
    );
    expect(Math.abs(studioLeft - studioRight)).toBeLessThan(STUDIO_TOLERANCE);
    expect(Math.max(...reaches) - Math.min(...reaches)).toBeLessThan(
      WALL_TOLERANCE,
    );
  },
  600000,
);

itWithModels(
  'keeps a clean band around the Dervish studio right wall',
  async () => {
    const { body, cuts, configuration } = await load(MountLevel.Studio);
    const [x] = wall(cuts, RIGHT.torso).plane.point;
    const cracked: string[] = [];
    const steps = Math.round(BAND / SAMPLE);
    for (let i = -steps; i <= steps; i++) {
      const moved = withRightAt(cuts, x + i * SAMPLE);
      for (const lost of [[RIGHT.torso], [LEFT.torso, RIGHT.torso]]) {
        const { after, selected } = loseSections(
          body,
          lost,
          moved,
          configuration,
        );
        if (seams.countOpenSeams(body, after, selected))
          cracked.push((x + i * SAMPLE).toFixed(3) + ' ' + lost.join('+'));
      }
    }
    expect(cracked).toEqual([]);
  },
  600000,
);

itWithModels(
  'moves only the x of the Dervish studio right wall',
  async () => {
    const studio = await load(MountLevel.Studio);
    const fitted = withRightAt(studio.cuts, FITTED_STUDIO_RIGHT);
    const original = JSON.stringify(fitted);
    const fixed = dervishTorsoCuts(model, studio.body, fitted);
    expect(fixed).toEqual(studio.cuts);
    expect(fixed.filter((c, i) => c !== fitted[i])).toEqual([
      wall(fixed, RIGHT.torso),
    ]);
    expect(JSON.stringify(fitted)).toBe(original);
    expect(dervishTorsoCuts(model, studio.body, studio.cuts)).toBe(studio.cuts);

    const board = await load(MountLevel.Board);
    expect(dervishTorsoCuts(model, board.body, board.cuts)).toBe(board.cuts);
  },
  600000,
);

itWithModels(
  'leaves other prints and unfit Dervish plans alone',
  async () => {
    const { body, cuts } = await load(MountLevel.Studio);
    const fitted = withRightAt(cuts, FITTED_STUDIO_RIGHT);
    for (const other of ['other-print', 'clint-clnt-2-3t'])
      expect(dervishTorsoCuts(other, body, fitted)).toBe(fitted);
    const oneSide = fitted.filter((c) => c.section !== RIGHT.torso);
    expect(dervishTorsoCuts(model, body, oneSide)).toBe(oneSide);
    const legs = body.filter((s) => s.group === G.Lower);
    expect(dervishTorsoCuts(model, legs, fitted)).toBe(fitted);
    // No position closes: keep the fitted cuts.
    const leak = jest.mocked(seams.countOpenSeams);
    leak.mockClear();
    leak.mockReturnValue(3);
    expect(dervishTorsoCuts(model, body, fitted)).toBe(fitted);
    expect(leak).toHaveBeenCalled();
    leak.mockImplementation(
      jest.requireActual<typeof seams>('../gallery/verifySeams').countOpenSeams,
    );
    // The moved wall fails the section check: keep the fitted cuts.
    const check = jest.mocked(sections.createSectionGeometryCheck);
    check.mockClear();
    check.mockReturnValue(() => ['cut-failed']);
    expect(dervishTorsoCuts(model, body, fitted)).toBe(fitted);
    expect(check).toHaveBeenCalled();
    check.mockImplementation(
      jest.requireActual<typeof sections>('../gallery/verifySections')
        .createSectionGeometryCheck,
    );
  },
  600000,
);
