/**
 * P0 trailer/vehicle `hasNoControlSystems` fidelity across UnitContract,
 * BLK import, native handler, editor mapping, weight/validation, save/reopen,
 * and BLK export.
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587`) and `mm-data`
 * (`50f7efef0c9f775b0258f8283525ed4f906e1985`):
 * - `BLKTankFile.java:268-274` (`dataFile.exists("hasNoControlSystems")`)
 * - `BLKLargeSupportTankFile.java:188-190`, `BLKSupportVTOLFile.java:189-191`
 * - `BLKVTOLFile.java:140-200`, `BLKSupportTankFile.java:160-206` (never read tag)
 * - `BLKFile.java:1289-1301` (`writeBlockData("hasNoControlSystems", 1)`)
 * - `BuildingBlock.java:148,773-779` (case-insensitive block presence)
 * - `TestTank.java:243-250,415-418` (`getWeightControls()` returns `0` iff `hasNoControlSystems()`)
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import { exportVehicleUnit } from '@/services/conversion/BlkExportVehicle';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { VehicleUnitHandler } from '@/services/units/handlers/VehicleUnitHandler';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { UnitContract } from '@/types/contracts';
import {
  customCombatSnapshotSchema,
  projectCustomCombatSnapshot,
} from '@/types/contracts/CustomCombatSnapshot';

import { mapToVehicleState } from '../vehicleMapping';
import pinnedVehicles from './fixtures/vehicles.pinned.json';
import {
  readCatalogVehicle,
  saveAsJson,
  j27Blk,
} from './vehicleHasNoControlSystems.roundTrip.test-helpers';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));
const vtolBlk = pinnedVehicles.rows.find(
  (row) => row.kind === 'VTOL chin',
)!.content;
const supportTankBlk = pinnedVehicles.rows.find(
  (row) => row.kind === 'SupportTank',
)!.content;

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

describe('UnitContract and CustomCombatSnapshot hasNoControlSystems schema', () => {
  const j27Stock = readCatalogVehicle('J-27 Ordnance Transport (Trailer).json');

  it('distinguishes explicit true, explicit false, and absent on UnitContract', () => {
    const withTrue = UnitContract.parse(j27Stock);
    const withFalse = UnitContract.parse({
      ...j27Stock,
      hasNoControlSystems: false,
    });
    const { hasNoControlSystems: _omitted, ...legacyTrailer } = j27Stock;
    const absent = UnitContract.parse(legacyTrailer);

    expect(withTrue.hasNoControlSystems).toBe(true);
    expect(withFalse.hasNoControlSystems).toBe(false);
    expect(absent.hasNoControlSystems).toBeUndefined();
    expect('hasNoControlSystems' in absent).toBe(false);
  });

  it.each(['1', 'true', 1, null])(
    'rejects non-boolean hasNoControlSystems value %p',
    (invalid) => {
      expect(
        UnitContract.safeParse({ ...j27Stock, hasNoControlSystems: invalid })
          .success,
      ).toBe(false);
    },
  );

  it('keeps BattleMech customCombatSnapshotSchema pinned at 22 keys while preserving vehicle flag', () => {
    expect(Object.keys(customCombatSnapshotSchema.shape)).toHaveLength(22);
    expect(Object.keys(customCombatSnapshotSchema.shape)).not.toContain(
      'hasNoControlSystems',
    );

    const state = mapToVehicleState({ ...j27Stock, hasNoControlSystems: true });
    const saved = saveAsJson(state, 'custom-j27-snapshot');
    const projected = projectCustomCombatSnapshot(saved);
    expect(projected).not.toBeNull();
    expect(
      projected && 'hasNoControlSystems' in projected
        ? projected.hasNoControlSystems
        : undefined,
    ).toBe(true);
  });
});

describe('BLK import, native handler, and BLK export round-trip', () => {
  it('preserves hasNoControlSystems on native VehicleUnitHandler -> BlkExportVehicle', () => {
    const parsed = new BlkParserService().parse(j27Blk);
    if (!parsed.success) throw new Error(parsed.error.errors.join('; '));
    const handled = new VehicleUnitHandler().parse(parsed.data.document);
    if (!handled.success) throw new Error(handled.error.errors.join('; '));
    expect(handled.data.unit.hasNoControlSystems).toBe(true);

    const exported = exportVehicleUnit(handled.data.unit);
    expect(exported.success).toBe(true);
    expect(exported.content).toContain(
      '<hasNoControlSystems>\n1\n</hasNoControlSystems>',
    );
  });

  it.each([
    ['VTOL', vtolBlk],
    ['SupportTank', supportTankBlk],
  ])(
    'ignores synthetic <hasNoControlSystems> on %s BLK (loader never reads tag)',
    async (_label, sourceBlk) => {
      const tagged = `${sourceBlk}\n<hasNoControlSystems>\n1\n</hasNoControlSystems>\n`;
      const imported = await importBLKDefinition(tagged);
      if (!imported.success) throw new Error(imported.error.message);
      expect(imported.data.definition.hasNoControlSystems).toBeUndefined();
      expect('hasNoControlSystems' in imported.data.definition).toBe(false);
    },
  );
});
