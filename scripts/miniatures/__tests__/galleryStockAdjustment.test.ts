/**
 * Stock-only adjustments must survive serialization without leaking to
 * the donor, another variant or the body at the other detail level.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import {
  stockAdjustmentHardware,
  verifiedStockAdjustment,
} from '../gallery/stockAdjustment';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 70;

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

for (const [reference, targets] of [
  ['archer-arc-2r', ['archer-arc-2rb', 'archer-arc-5s', 'archer-arc-6w']],
  [
    'atlas-as7-d',
    ['atlas-as7-k', 'atlas-as7-k2', 'atlas-as7-s3', 'atlas-as8-d'],
  ],
  ['marauder-mad-3r', ['marauder-mad-9m', 'marauder-mad-9m2']],
  [
    'warhammer-whm-6r',
    [
      'warhammer-whm-11t',
      'warhammer-whm-7cs',
      'warhammer-whm-7k',
      'warhammer-whm-7s',
      'warhammer-whm-8m',
    ],
  ],
] as const) {
  itWithModels(
    'retains only the measured variant hardware on ' + reference,
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs([], [reference, ...targets]);
      const result = await prepareBody(job, recipes, directory, false);
      verifyGalleryResult(job, result, false);
      const record: typeof result.record = JSON.parse(
        JSON.stringify(result.record),
      );
      const donor = record.variants.find((v) => v.stockId === reference)!;
      expect(record.approved).toBe(false);
      expect(record.selection.identified).toBe(false);
      expect(donor.stockAdjustment).toBeUndefined();
      const rosters = new Map(
        await Promise.all(
          job.body.variantIds.map(
            async (id) =>
              [id, await readGalleryRoster(id, record.configuration)] as const,
          ),
        ),
      );
      const print = selectGalleryPrint(job, recipes, rosters, directory);
      for (const id of targets) {
        const row = record.variants.find((v) => v.stockId === id)!;
        expect(row.stockAdjustment).toBeDefined();
        const proof = row.stockAdjustment!;
        expect(verifiedStockAdjustment(record, row)).toBe(true);
        expect(
          verifiedStockAdjustment(record, { ...donor, stockAdjustment: proof }),
        ).toBe(false);
        expect(
          verifiedStockAdjustment(record, {
            ...row,
            weapons: row.weapons.slice(1),
          }),
        ).toBe(false);
        expect(verifiedStockAdjustment(record, { ...row, clear: false })).toBe(
          false,
        );
        expect(
          verifiedStockAdjustment({ ...record, modelId: reference }, row),
        ).toBe(false);
        expect(
          verifiedStockAdjustment(
            { ...record, selection: { identified: true } },
            row,
          ),
        ).toBe(false);
        for (const level of LEVELS) {
          expect(stockAdjustmentHardware(record, donor, level)).toBeUndefined();
          const fit = proof[level];
          for (const change of [
            { carrierHash: '0'.repeat(64) },
            { stockHash: '0'.repeat(64) },
            { hardwareHash: '0'.repeat(64) },
            { hardpointIds: [] },
            { hardpointIds: fit.hardpointIds.map(() => fit.hardpointIds[0]) },
          ]) {
            const stale = {
              ...row,
              stockAdjustment: { ...proof, [level]: { ...fit, ...change } },
            };
            expect(verifiedStockAdjustment(record, stale)).toBe(false);
            expect(() => stockAdjustmentHardware(record, stale, level)).toThrow(
              /adjustment/,
            );
          }
          const hardware = stockAdjustmentHardware(record, row, level);
          expect(hardware).toBeDefined();
          const data = record.levels[level];
          const bodySurfaces = print[level].strip.surfaces;
          expect(surfaceDigest(bodySurfaces)).toBe(data.surfaceHash);
          const input = {
            tonnage: TONNAGE,
            assetId: record.modelId,
            bodySurfaces,
            table: data.table,
            level,
            loadout: rosters.get(id)!.loadout,
          };
          const changed = assembleCustomMount(input, hardware);
          const normal = assembleCustomMount(input);
          expect(changed.placements).toEqual(normal.placements);
          expect(surfaceDigest(changed.surfaces)).toBe(fit.stockHash);
          expect(surfaceDigest(normal.surfaces)).not.toBe(fit.stockHash);
        }
      }
    },
    240_000,
  );
}
