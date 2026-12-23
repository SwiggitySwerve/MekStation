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

import type { VehicleState } from '@/unit-editor/vehicleState';

import {
  calculateWeightBreakdown,
  validateStatusBarState,
} from '@/components/customizer/vehicle/VehicleStatusBar';
import { exportVehicleUnit } from '@/services/conversion/BlkExportVehicle';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { VehicleUnitHandler } from '@/services/units/handlers/VehicleUnitHandler';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { createVehicleStore } from '@/stores/useVehicleStore';
import { UnitContract } from '@/types/contracts';
import {
  customCombatSnapshotSchema,
  projectCustomCombatSnapshot,
} from '@/types/contracts/CustomCombatSnapshot';
import { Era } from '@/types/temporal/Era';
import { serializeCustomVehicleState } from '@/utils/serialization/CustomUnitSerializer';

import { mapToVehicleState } from '../vehicleMapping';
import pinnedVehicles from './fixtures/vehicles.pinned.json';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

function readCatalogVehicle(fileName: string): Record<string, unknown> {
  return JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/vehicles', fileName),
      'utf8',
    ),
  ) as Record<string, unknown>;
}

function saveAsJson(state: VehicleState, id: string): Record<string, unknown> {
  return JSON.parse(
    JSON.stringify(
      serializeCustomVehicleState(state, {
        id,
        chassis: state.chassis,
        variant: state.model,
        era: Era.LATE_SUCCESSION_WARS,
      }),
    ),
  ) as Record<string, unknown>;
}

const j27Blk = pinnedVehicles.rows.find((row) =>
  row.path.endsWith('J-27 Ordnance Transport (Trailer).blk'),
)!.content;
const bokkusuTrailerBlk = pinnedVehicles.rows.find((row) =>
  row.path.endsWith('Bokkusu Support Trailer.blk'),
)!.content;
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

describe('vehicleMapping and CustomUnitSerializer distinguish true, false, and absent', () => {
  const j27Stock = readCatalogVehicle('J-27 Ordnance Transport (Trailer).json');

  it('maps explicit true to 0t controls, valid 10t weight, and round-trips top-level and editor save', () => {
    const state = mapToVehicleState(j27Stock);
    expect(state.hasNoControlSystems).toBe(true);
    expect(state.isTrailer).toBe(true);

    const breakdown = calculateWeightBreakdown(state, true);
    const validation = validateStatusBarState(state, breakdown);
    expect(breakdown.controls).toBe(0);
    expect(breakdown.exact).toBe(10);
    expect(breakdown.remaining).toBe(0);
    expect(validation.isValid).toBe(true);
    expect(validation.errors).toEqual([]);

    const saved = saveAsJson(state, 'custom-j27-true');
    expect(saved.hasNoControlSystems).toBe(true);
    expect(
      (saved.vehicleEditor as Record<string, unknown>).hasNoControlSystems,
    ).toBe(true);

    // Full reopen (with vehicleEditor)
    const reopened = mapToVehicleState(saved);
    const reopenedW = calculateWeightBreakdown(reopened, true);
    expect(reopened.hasNoControlSystems).toBe(true);
    expect(reopenedW.controls).toBe(0);
    expect(reopenedW.exact).toBe(10);

    // Top-level contract reopen (without vehicleEditor)
    const { vehicleEditor: _stripped, ...topLevelOnly } = saved;
    const reopenedTopOnly = mapToVehicleState(topLevelOnly);
    const topOnlyW = calculateWeightBreakdown(reopenedTopOnly, true);
    expect(reopenedTopOnly.hasNoControlSystems).toBe(true);
    expect(topOnlyW.controls).toBe(0);
    expect(topOnlyW.exact).toBe(10);
  });

  it('preserves explicit false (standard 0.5t controls) without coercing to absent or true', () => {
    const state = mapToVehicleState({
      ...j27Stock,
      hasNoControlSystems: false,
    });
    expect(state.hasNoControlSystems).toBe(false);
    expect(calculateWeightBreakdown(state, true).controls).toBe(0.5);

    const saved = saveAsJson(state, 'custom-j27-false');
    expect(saved.hasNoControlSystems).toBe(false);
    expect(
      (saved.vehicleEditor as Record<string, unknown>).hasNoControlSystems,
    ).toBe(false);

    const reopened = mapToVehicleState(saved);
    expect(reopened.hasNoControlSystems).toBe(false);
    expect(calculateWeightBreakdown(reopened, true).controls).toBe(0.5);

    const exported = exportVehicleUnit(reopened);
    expect(exported.success).toBe(true);
    expect(exported.content).not.toContain('<hasNoControlSystems>');
  });

  it('keeps absent value absent (never guessed from isTrailer) and charges standard controls', () => {
    const { hasNoControlSystems: _omitted, ...legacyTrailer } = j27Stock;
    expect('hasNoControlSystems' in legacyTrailer).toBe(false);
    expect(legacyTrailer.isTrailer).toBe(true);

    const state = mapToVehicleState(legacyTrailer);
    expect(state.hasNoControlSystems).toBeUndefined();
    expect(calculateWeightBreakdown(state, true).controls).toBe(0.5);

    const saved = saveAsJson(state, 'custom-j27-absent');
    expect('hasNoControlSystems' in saved).toBe(false);
    expect(
      'hasNoControlSystems' in (saved.vehicleEditor as Record<string, unknown>),
    ).toBe(false);

    const reopened = mapToVehicleState(saved);
    expect(reopened.hasNoControlSystems).toBeUndefined();
    expect(calculateWeightBreakdown(reopened, true).controls).toBe(0.5);
  });

  it('preserves editor toggles from true -> false and back across save and BLK export', () => {
    const initial = mapToVehicleState({
      ...j27Stock,
      hasNoControlSystems: true,
    });
    const store = createVehicleStore(initial);

    store.getState().setHasNoControlSystems(false);
    const savedFalse = saveAsJson(store.getState(), 'custom-j27-toggle-false');
    expect(savedFalse.hasNoControlSystems).toBe(false);
    expect(mapToVehicleState(savedFalse).hasNoControlSystems).toBe(false);
    expect(exportVehicleUnit(store.getState()).content).not.toContain(
      '<hasNoControlSystems>',
    );

    store.getState().setHasNoControlSystems(true);
    const savedTrue = saveAsJson(store.getState(), 'custom-j27-toggle-true');
    expect(savedTrue.hasNoControlSystems).toBe(true);
    expect(mapToVehicleState(savedTrue).hasNoControlSystems).toBe(true);
    expect(exportVehicleUnit(store.getState()).content).toContain(
      '<hasNoControlSystems>\n1\n</hasNoControlSystems>',
    );
  });

  it('ignores synthetic hasNoControlSystems on combat VTOL (BLKVTOLFile never reads tag)', () => {
    const ferrett = readCatalogVehicle('Ferret Light Scout VTOL.json');
    const state = mapToVehicleState({ ...ferrett, hasNoControlSystems: true });
    expect(state.hasNoControlSystems).toBeUndefined();
    expect(calculateWeightBreakdown(state, true).controls).toBe(0.5);

    const saved = saveAsJson(state, 'custom-vtol-controls');
    expect('hasNoControlSystems' in saved).toBe(false);

    const exported = exportVehicleUnit({ ...state, hasNoControlSystems: true });
    expect(exported.success).toBe(true);
    expect(exported.content).not.toContain('<hasNoControlSystems>');
  });
});

describe('BLK import, native handler, and BLK export round-trip', () => {
  it('round-trips pinned J-27 Trailer BLK through import -> map -> save -> reopen -> export -> reimport', async () => {
    const imported = await importBLKDefinition(j27Blk);
    if (!imported.success) throw new Error(imported.error.message);
    expect(imported.data.definition.hasNoControlSystems).toBe(true);

    const state = mapToVehicleState(imported.data.definition);
    const breakdown = calculateWeightBreakdown(state, true);
    const validation = validateStatusBarState(state, breakdown);
    expect(state.hasNoControlSystems).toBe(true);
    expect(breakdown.controls).toBe(0);
    expect(breakdown.exact).toBe(10);
    expect(validation.isValid).toBe(true);

    const saved = saveAsJson(state, 'custom-j27-blk-roundtrip');
    const reopened = mapToVehicleState(saved);
    expect(reopened.hasNoControlSystems).toBe(true);
    expect(calculateWeightBreakdown(reopened, true).controls).toBe(0);

    const exported = exportVehicleUnit(reopened);
    expect(exported.success).toBe(true);
    expect(exported.content).toContain(
      '<hasNoControlSystems>\n1\n</hasNoControlSystems>',
    );

    const reimported = await importBLKDefinition(exported.content!);
    if (!reimported.success) throw new Error(reimported.error.message);
    expect(reimported.data.definition.hasNoControlSystems).toBe(true);
  });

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

  it('treats BLKTankFile tag presence as true even for payload "false", and leaves absent trailer tag absent', async () => {
    const falsePayload = j27Blk.replace(
      /<hasNoControlSystems>\s*1\s*<\/hasNoControlSystems>/,
      '<hasNoControlSystems>\nfalse\n</hasNoControlSystems>',
    );
    const importedFalsePayload = await importBLKDefinition(falsePayload);
    if (!importedFalsePayload.success)
      throw new Error(importedFalsePayload.error.message);
    expect(importedFalsePayload.data.definition.hasNoControlSystems).toBe(true);

    const absentTag = j27Blk.replace(
      /<hasNoControlSystems>\s*1\s*<\/hasNoControlSystems>/,
      '',
    );
    const importedAbsent = await importBLKDefinition(absentTag);
    if (!importedAbsent.success) throw new Error(importedAbsent.error.message);
    expect(importedAbsent.data.definition.hasNoControlSystems).toBeUndefined();
    expect('hasNoControlSystems' in importedAbsent.data.definition).toBe(false);
    expect(
      calculateWeightBreakdown(
        mapToVehicleState(importedAbsent.data.definition),
        true,
      ).controls,
    ).toBe(0.5);

    // Pinned trailer without <hasNoControlSystems>: Bokkusu Support Trailer must
    // stay absent and retain standard controls (never guessed from <trailer>).
    const importedBokkusu = await importBLKDefinition(bokkusuTrailerBlk);
    if (!importedBokkusu.success)
      throw new Error(importedBokkusu.error.message);
    expect(importedBokkusu.data.definition.isTrailer).toBe(true);
    expect(importedBokkusu.data.definition.hasNoControlSystems).toBeUndefined();
    expect('hasNoControlSystems' in importedBokkusu.data.definition).toBe(
      false,
    );
    const bokkusuState = mapToVehicleState(importedBokkusu.data.definition);
    expect(bokkusuState.hasNoControlSystems).toBeUndefined();
    expect(calculateWeightBreakdown(bokkusuState, true).controls).toBe(4);
    expect(exportVehicleUnit(bokkusuState).content).not.toContain(
      '<hasNoControlSystems>',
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
