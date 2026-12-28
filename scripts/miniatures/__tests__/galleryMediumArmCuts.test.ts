import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { galleryCutPlan } from '../gallery/cuts';
import { readGalleryJobs } from '../gallery/inputs';
import { mediumArmCuts } from '../gallery/mediumArmCuts';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import {
  closedCascade,
  createSectionGeometryCheck,
} from '../gallery/verifySections';
import { upperCorners } from './bodyShapes.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

it('keeps unsupported cuts unchanged', () => {
  const cuts = Object.freeze([]);
  expect(mediumArmCuts('another-print', [], cuts)).toBe(cuts);
  expect(mediumArmCuts('assassin-asn-21', [], cuts)).toBe(cuts);
  expect(mediumArmCuts('whitworth-wth-1', [], cuts)).toBe(cuts);
});

for (const [model, arm] of [
  ['whitworth-wth-1', S.LEFT_UPPER_ARM],
  ['assassin-asn-21', S.RIGHT_UPPER_ARM],
] as const) {
  itWithModels(
    'separates the entire arm without taking the neighboring armor on ' + model,
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs(
        [],
        model === 'assassin-asn-21' ? [model] : ['whitworth-wth-1s', model],
      );
      const rosters = new Map<string, IGalleryRoster>();
      for (const id of job.body.variantIds)
        rosters.set(id, await readGalleryRoster(id, C.BIPED));
      const print = selectGalleryPrint(job, recipes, rosters, directory);
      expect(print.asset.id).toBe(model);
      for (const source of [print.studio, print.board]) {
        const body = source.strip.surfaces;
        const before = (source.cutPlan ?? galleryCutPlan(body, print.geometry))
          .refined;
        const cuts = mediumArmCuts(model, body, before);
        const stump = segmentBodySurfaces(
          body,
          sectionSubtree(arm, C.BIPED),
          cuts,
        );
        const gone =
          arm === S.LEFT_UPPER_ARM
            ? (x: number, _y: number, z: number) => x < -8.3 && z < 34
            : (x: number, y: number, z: number) =>
                x > 9 && y > 7 && z > 30 && z < 37;
        const keep =
          arm === S.LEFT_UPPER_ARM
            ? (x: number, y: number, z: number) =>
                x > -6.9 && x < -3.8 && y > 3.7 && z > 35
            : (x: number, y: number, z: number) => x > 10.8 && y < 0 && z > 35;
        expect(upperCorners(body, gone).size).toBeGreaterThan(30);
        expect(upperCorners(stump.surfaces, gone).size).toBe(0);
        const armor = upperCorners(body, keep);
        expect(armor.size).toBeGreaterThan(10);
        expect(upperCorners(stump.surfaces, keep)).toEqual(armor);
        expect(cuts).toHaveLength(before.length);
        before.forEach((c, i) => {
          if (c.section !== arm) expect(cuts[i]).toBe(c);
        });
        const cut = cuts.find((c) => c.section === arm)!;
        expect(createSectionGeometryCheck(body)(cut)).toEqual([]);
        expect(closedCascade(body, cuts, cut, C.BIPED)).toBe(true);
        expect(mediumArmCuts('unknown', body, before)).toBe(before);
      }
    },
    90000,
  );
}
