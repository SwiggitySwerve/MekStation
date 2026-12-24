/**
 * Stock-only adjustments must survive serialization without leaking to
 * the donor, another variant or the body at the other detail level.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';

import type { IStockAdjustmentInput } from '../gallery/stockAdjustment';
import type { IArtistStock } from '../gallery/stockPieces';

import { fittingGate, placedGuns } from '../gallery/fittingIssues';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import {
  canFitStockAdjustment,
  fitStockAdjustment,
  stockAdjustmentHardware,
  verifiedStockAdjustment,
} from '../gallery/stockAdjustment';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

// No production family needs a hand fit. Exercise proof generation and
// replay on a real roster with a test-only change to the launcher mesh.
const mockLauncher: IArtistStock['hardware'] = (
  seat,
  styles,
  level,
  sizing,
) => {
  const hardware = seatHardware(seat, styles, level, sizing);
  if (seat.id !== 'rt-front') return hardware;
  return {
    ...hardware,
    weapons: hardware.weapons.map((gun) =>
      gun.map((surface) => ({
        ...surface,
        positions: surface.positions.map((value, i) =>
          i % 3 === 1 ? value + 0.01 : value,
        ),
      })),
    ),
  };
};
jest.mock('../gallery/stockAdjustmentFamilies', () => ({
  families: [
    ...jest.requireActual('../gallery/stockAdjustmentFamilies').families,
    {
      reference: 'warhammer-whm-6r',
      ids: ['warhammer-whm-11t'],
      resolve: (input: IStockAdjustmentInput) =>
        input.modelId === 'warhammer-primitive' ? mockLauncher : undefined,
    },
  ],
}));

/** Variants of each body: those whose stock guns are fitted by hand, and
 * those which must build from the table alone. */
for (const [reference, targets, plain] of [
  ['archer-arc-2r', [], ['archer-arc-2rb', 'archer-arc-5s', 'archer-arc-6w']],
  [
    'atlas-as7-d',
    [],
    ['atlas-as7-k', 'atlas-as7-k2', 'atlas-as7-s3', 'atlas-as8-d'],
  ],
  ['marauder-mad-3r', [], ['marauder-mad-9m', 'marauder-mad-9m2']],
  [
    'warhammer-whm-6r',
    ['warhammer-whm-11t'],
    [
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
      } = readGalleryJobs([], [reference, ...targets, ...plain]);
      const result = await prepareBody(job, recipes, directory, false);
      verifyGalleryResult(job, result, false);
      const record: typeof result.record = JSON.parse(
        JSON.stringify(result.record),
      );
      const donor = record.variants.find((v) => v.stockId === reference)!;
      expect(record.approved).toBe(false);
      expect(record.selection.identified).toBe(false);
      expect(donor.stockAdjustment).toBeUndefined();
      // Only a listed gun may be without a place.
      await expectListedGaps(record);
      expect(canFitStockAdjustment(job.body)).toBe(targets.length > 0);
      expect(
        record.variants.flatMap((v) => (v.stockAdjustment ? [v.stockId] : [])),
      ).toEqual(
        record.variants.flatMap((v) =>
          (targets as readonly string[]).includes(v.stockId) ? [v.stockId] : [],
        ),
      );
      for (const id of plain) {
        const row = record.variants.find((v) => v.stockId === id)!;
        expect(row.clear).toBe(!listedVariants(record).includes(id));
        for (const level of LEVELS)
          expect(stockAdjustmentHardware(record, row, level)).toBeUndefined();
      }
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
        expect(
          verifiedStockAdjustment(record, { ...row, clear: !row.clear }),
        ).toBe(false);
        // A hand fit answers for its own seat and the gun on it, and for no
        // other gun.
        const hand = 'rt-front';
        const gun = placedGuns(row.weapons, row.studio)[
          proof.studio.hardpointIds.indexOf(hand)
        ].instanceId;
        const gap = (issue: string) => ({
          ...row,
          clear: false,
          studio: [...row.studio, issue],
        });
        expect(verifiedStockAdjustment(record, gap('blocked:elsewhere'))).toBe(
          true,
        );
        for (const issue of [`blocked:${hand}[0]`, 'missing:' + gun])
          expect(verifiedStockAdjustment(record, gap(issue))).toBe(false);
        const gate = fittingGate(row.studio, row.board);
        const allows = jest.spyOn(gate, 'allows');
        expect(
          fitStockAdjustment(
            job.body,
            print,
            print.stock.find((s) => s.id === id)!,
            record.levels,
            print.studio.strip.surfaces,
            print.board.strip.surfaces,
            gate,
          ),
        ).toEqual(proof);
        expect(allows).toHaveBeenCalledTimes(LEVELS.length);
        for (const [, , own] of allows.mock.calls)
          expect(own).toEqual(expect.arrayContaining([hand, gun]));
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
            tonnage: job.body.tonnage,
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
