/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster } from '../gallery/rosters';
import {
  canFitStockAdjustment,
  stockAdjustmentHardware,
} from '../gallery/stockAdjustment';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels(
  'draws the same Warhammer launchers from the table in the gallery and game',
  async () => {
    const donor = 'warhammer-whm-6r';
    const cases = [
      ['11t', 'missile.mml.s1.r5', 1, 0],
      ['7cs', 'streak.srm.s1.r2', 3, 0],
      ['7k', 'streak.srm.s1.r2', 2, 0],
      ['7s', 'streak.srm.s1.r2', 2, 1],
      ['8m', 'gauss.light.s1', 1, 0],
    ] as const;
    const ids = cases.map(([suffix]) => 'warhammer-whm-' + suffix);
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([], [donor, ...ids]);
    expect(canFitStockAdjustment(job.body)).toBe(false);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record).toMatchObject({
      modelId: 'warhammer-primitive',
      stockId: donor,
      checks: { paired: 3, requested: 9, geometry: false },
    });
    const omittedSections = sectionSubtree(S.RIGHT_TORSO, C.BIPED);
    for (const [suffix, style, count, remaining] of cases) {
      const id = 'warhammer-whm-' + suffix;
      const row = record.variants.find((v) => v.stockId === id)!;
      expect(row.stockAdjustment).toBeUndefined();
      const { loadout } = await readGalleryRoster(id, C.BIPED);
      for (const level of LEVELS) {
        expect(stockAdjustmentHardware(record, row, level)).toBeUndefined();
        const input = {
          assetId: record.modelId,
          level,
          table: record.levels[level].table,
          tonnage: job.body.tonnage,
          bodySurfaces: [],
          loadout,
        };
        const fit = assembleCustomMount(input);
        expect(fit.leftOff).toEqual([]);
        const guns = fit.placements.filter((p) => p.style === style);
        expect(guns).toHaveLength(count);
        expect(
          guns.some(
            (p) =>
              p.hardpointId === (suffix === '8m' ? 'rt-front-5' : 'rt-front'),
          ),
        ).toBe(true);
        const damaged = assembleCustomMount({ ...input, omittedSections });
        const survivors = damaged.placements.filter((p) => p.style === style);
        expect(survivors).toHaveLength(remaining);
        expect(survivors).toEqual(
          guns.filter((p) => p.section === S.LEFT_TORSO),
        );
      }
    }
  },
  180000,
);
