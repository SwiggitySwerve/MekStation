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

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

// The classic gallery scope for the Jenner body.
const variants = ['c', 'c2', 'c3', 'd', 'f', 'k', 'n'].map(
  (v) => 'jenner-jr7-' + v,
);
const modelId = 'jenner-jr7-f';
// The JR7-F print closes each shoulder with a flat outer wall at
// |x| = 12.61 (338 studio and 396 board vertices on that plane). The
// upper arm begins outside it.
const WALL = 12.61;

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
  return { studio, board };
}
let source: ReturnType<typeof measure> | undefined;

function upperVertices(
  body: readonly IMiniatureSurface[],
  include: (x: number, z: number) => boolean,
) {
  let n = 0;
  for (const { group, positions: p } of body)
    if (group === G.Upper)
      for (let i = 0; i < p.length; i += 3) if (include(p[i], p[i + 2])) n++;
  return n;
}

for (const level of ['studio', 'board'] as const)
  itWithModels(
    'removes the JR7-F upper arm without leaving a shoulder fin on ' + level,
    async () => {
      const measured = (await (source ??= measure()))[level];
      const body = measured.surfaces;
      const { table, sectionIssues } = measured.record;
      expect(sectionIssues).toEqual([]);
      expect(measured.stockIssues).toEqual(variants.map(() => []));
      const cuts = table.sectionCuts!;
      for (const [root, torso, sign] of [
        [S.LEFT_UPPER_ARM, S.LEFT_TORSO, -1],
        [S.RIGHT_UPPER_ARM, S.RIGHT_TORSO, 1],
      ] as const) {
        const cut = cuts.find((c) => c.section === root)!;
        const side = cuts.find((c) => c.section === torso)!;
        expect(cut.plane.normal).toEqual([sign, 0, 0]);
        const fin = (x: number, z: number) => sign * x > WALL + 0.01 && z > 34;
        const shoulder = (x: number, z: number) =>
          sign * x > 9.5 && sign * x < WALL - 0.2 && z > 34;
        expect(upperVertices(body, fin)).toBeGreaterThan(200);
        const gone = sectionSubtree(root, C.BIPED);
        const lost = segmentBodySurfaces(body, gone, cuts);
        expect(lost.removedTriangles).toBeGreaterThan(0);
        // No sliver of the arm's shell stays outside the capped wall.
        expect(upperVertices(lost.surfaces, fin)).toBe(0);
        // The shoulder block inside the wall survives intact.
        expect(upperVertices(lost.surfaces, shoulder)).toBeGreaterThanOrEqual(
          upperVertices(body, shoulder),
        );
        expect(
          countOpenSeams(
            body,
            lost.surfaces,
            cuts.filter((c) => gone.includes(c.section)),
          ),
        ).toBe(0);
        // The plane sits just inside the outer shoulder wall.
        const reach = sign * cut.plane.point[0];
        expect(reach).toBeLessThan(WALL);
        expect(reach).toBeGreaterThan(WALL - 0.2);
        expect(reach).toBeGreaterThan(sign * side.plane.point[0]);
      }
    },
    240000,
  );
