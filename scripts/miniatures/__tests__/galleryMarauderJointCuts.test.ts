/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { galleryCutPlan } from '../gallery/cuts';
import { readGalleryJobs } from '../gallery/inputs';
import { marauderJointCuts } from '../gallery/marauderJointCuts';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripMesh, type IStripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

async function read() {
  const id = 'marauder-mad-3r';
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([], [id]);
  const roster = await readGalleryRoster(id, C.BIPED);
  return selectGalleryPrint(job, recipes, new Map([[id, roster]]), directory);
}
let source: ReturnType<typeof read> | undefined;

// Two overlapping round sleeves bridge the crossbar and left shoulder.
// Track the whole bearing, including the lip extending through the arm plane.
function bearings(mesh: IStripMesh) {
  return mesh.shells
    .filter(
      (s) =>
        s.lo[0] < -13.5 && s.hi[0] > -12.1 && s.lo[2] > 43 && s.hi[2] < 48.5,
    )
    .map(({ lo, hi, triangles }) => ({ lo, hi, faces: triangles.length }));
}

for (const level of ['studio', 'board'] as const)
  itWithModels(
    'removes the complete MAD-3R upper arm and keeps both bearings on ' + level,
    async () => {
      const print = await (source ??= read());
      const input = print[level];
      const body = input.strip.surfaces;
      const cuts = (input.cutPlan ?? galleryCutPlan(body, print.geometry))
        .refined;
      const before = surfaceDigest(body);
      const model = print.asset.id;
      expect(model).toBe('marauder-neutral');
      const plan = marauderJointCuts(model, body, cuts);
      const other = (c: (typeof cuts)[number]) =>
        c.section !== S.LEFT_UPPER_ARM;
      expect(plan.filter(other)).toEqual(cuts.filter(other));
      if (level === 'board') expect(plan).toBe(cuts);
      const lost = sectionSubtree(S.LEFT_UPPER_ARM, C.BIPED);
      const remaining = segmentBodySurfaces(body, lost, plan).surfaces;
      const mesh = stripMesh(remaining, G.Upper);
      // In the studio mesh the severed shoulder plate used to leave a
      // floating flange above the joint with all its corners beyond X -12.8.
      const detached = mesh.shells.filter((s) => s.hi[0] < -12.8);
      expect(detached.reduce((n, s) => n + s.triangles.length, 0)).toBe(0);
      const original = bearings(stripMesh(body, G.Upper));
      expect(original).toHaveLength(2);
      expect(bearings(mesh)).toEqual(original);
      expect(
        countOpenSeams(
          body,
          remaining,
          plan.filter((c) => lost.includes(c.section)),
        ),
      ).toBe(0);
      expect(marauderJointCuts('other', body, cuts)).toBe(cuts);
      expect(marauderJointCuts(model, body, plan)).toBe(plan);
      const ambiguous = [...cuts, cuts.find((c) => !other(c))!];
      expect(marauderJointCuts(model, body, ambiguous)).toBe(ambiguous);
      expect(surfaceDigest(body)).toBe(before);
    },
    60000,
  );
