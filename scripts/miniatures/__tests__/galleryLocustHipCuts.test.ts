/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { measureLevel } from '../gallery/measure';
import { readGalleryRoster } from '../gallery/rosters';
import { galleryPrints } from '../gallery/selection';
import { countOpenSeams } from '../gallery/verifySeams';
import { expectListedBuild } from './listedBuild.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

// The classic gallery scope for the Locust body.
const variants = [
  '1e',
  '1m',
  '1s',
  '1v',
  '1vb',
  '3d',
  '3m',
  '3s',
  '3v',
  '5m',
  '5m2',
  '5m3',
  '5s',
  '5t',
  '5v',
  '5w',
  '5w2',
  '6m',
].map((v) => 'locust-lct-' + v);
const modelId = 'locust-primitive';
// The conversion waist (z 25.07) splits each hip drum. The drum's upper
// half reaches z 27.24 within |y| < 3.6 of the hip axis. The hull side
// above it begins at z 27.6 (right) and 27.96 (left) at both levels.
const WAIST = 25.07;
const DRUM_TOP = 27.25;
const HULL = 27.6;

async function measure() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([], variants);
  const rosters = new Map();
  for (const id of job.body.variantIds)
    rosters.set(id, await readGalleryRoster(id, C.BIPED));
  let print;
  for (const p of galleryPrints(job, recipes, rosters, directory))
    if (p.asset.id === modelId) {
      print = p;
      break;
    }
  if (!print) throw Error('Missing print ' + modelId);
  const { asset, geometry, stockId, stock } = print;
  const input = {
    asset,
    body: job.body,
    geometry,
    stockId,
    loadouts: stock.map(({ roster }) => roster.loadout),
    heldInstances: stock.map(() => undefined),
    secondInstances: stock.map(() => undefined),
    alternateTools: stock.map(({ alternate }) => alternate),
    views: false,
  };
  const studio = await measureLevel(input, MountLevel.Studio, print.studio);
  const board = await measureLevel(
    input,
    MountLevel.Board,
    print.board,
    studio.record.table.hardpoints,
  );
  return {
    studio,
    board,
    tonnage: job.body.tonnage,
    stockIds: stock.map(({ id }) => id),
  };
}
let source: ReturnType<typeof measure> | undefined;

function upperVertices(
  body: readonly IMiniatureSurface[],
  include: (x: number, y: number, z: number) => boolean,
) {
  let n = 0;
  for (const { group, positions: p } of body)
    if (group === G.Upper)
      for (let i = 0; i < p.length; i += 3)
        if (include(p[i], p[i + 1], p[i + 2])) n++;
  return n;
}

for (const level of ['studio', 'board'] as const)
  itWithModels(
    'keeps each Locust hip drum whole when its side torso is lost on ' + level,
    async () => {
      const prints = await (source ??= measure());
      const measured = prints[level];
      const body = measured.surfaces;
      const { table, sectionIssues } = measured.record;
      expect(sectionIssues).toEqual([]);
      expect([...prints.stockIds].sort()).toEqual([...variants].sort());
      await expectListedBuild(
        modelId,
        prints.tonnage,
        prints.stockIds,
        measured,
      );
      const cuts = table.sectionCuts!;
      for (const [root, sign] of [
        [S.LEFT_TORSO, -1],
        [S.RIGHT_TORSO, 1],
      ] as const) {
        const cut = cuts.find((c) => c.section === root)!;
        expect(cut.plane.normal).toEqual([sign, 0, 0]);
        const reach = sign * cut.plane.point[0];
        const outboard = (x: number) => sign * x > reach + 0.01;
        const drum = (x: number, y: number, z: number) =>
          outboard(x) && Math.abs(y) < 3.6 && z > WAIST + 0.01 && z < DRUM_TOP;
        const hull = (x: number, _y: number, z: number) =>
          outboard(x) && z > HULL;
        expect(upperVertices(body, drum)).toBeGreaterThan(100);
        expect(upperVertices(body, hull)).toBeGreaterThan(1000);
        const gone = sectionSubtree(root, C.BIPED);
        const lost = segmentBodySurfaces(body, gone, cuts);
        // The hull side and its arm pod leave completely.
        expect(upperVertices(lost.surfaces, hull)).toBe(0);
        // The drum's upper half stays on the lower half and its leg.
        expect(upperVertices(lost.surfaces, drum)).toBeGreaterThanOrEqual(
          upperVertices(body, drum),
        );
        expect(
          countOpenSeams(
            body,
            lost.surfaces,
            cuts.filter((c) => gone.includes(c.section)),
          ),
        ).toBe(0);
      }
    },
    240000,
  );
