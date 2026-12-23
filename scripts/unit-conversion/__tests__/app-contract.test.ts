/** Converted units as the app reads them: its contract, its editor state, and a save with a reopen. */
import * as fs from 'node:fs';
import * as path from 'node:path';

import type { VehicleState } from '../../../packages/engine/src/unit-editor/vehicleState';

import { getEquipmentLookupService } from '../../../packages/engine/src/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '../../../packages/engine/src/services/equipment/EquipmentRegistry';
import pinnedVehicles from '../../../packages/engine/src/services/units/unitLoaderService/__tests__/fixtures/vehicles.pinned.json';
import { mapToVehicleState } from '../../../packages/engine/src/services/units/unitLoaderService/vehicleMapping';
import { UnitContract } from '../../../packages/engine/src/types/contracts';
import { Era } from '../../../packages/engine/src/types/temporal/Era';
import { serializeCustomVehicleState } from '../../../packages/engine/src/utils/serialization/CustomUnitSerializer';
import {
  calculateWeightBreakdown,
  validateStatusBarState,
} from '../../../src/components/customizer/vehicle/VehicleStatusBar';
import infantryFixtures from '../../__tests__/fixtures/blk_infantry.json';
import protomechFixtures from '../../__tests__/fixtures/protomechs.pinned.json';
import { infantry } from '../families/infantry';
import { protomech } from '../families/protomech';
import { vehicle } from '../families/vehicle';
import { blkUnit } from './helpers';

jest.mock(
  '../../../packages/engine/src/services/equipment/EquipmentFileReader',
  () => ({
    readJsonFile: async (file: string) =>
      JSON.parse(
        fs.readFileSync(
          path.join(process.cwd(), 'public/data/equipment/official', file),
          'utf8',
        ),
      ),
  }),
);

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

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

it('retains every field from the pinned ProtoMech converter fixtures', () => {
  const units = protomechFixtures.map(({ blk }) => blkUnit(protomech, blk));
  expect(units).toHaveLength(31);
  for (const raw of units) {
    const parsed = UnitContract.parse(raw);
    expect(parsed.unitType).toBe('ProtoMech');
    expect(parsed.armor?.sourceTechLevel).toEqual(expect.any(Number));
    expect(parsed).toMatchObject(raw);
    expect(parsed.equipment).toHaveLength((raw.equipment as unknown[]).length);
  }
});

it('accepts and retains every infantry source fact', () => {
  const units = infantryFixtures.map(({ body }) => blkUnit(infantry, body));
  expect(units).toHaveLength(45);
  for (const unit of units) {
    const parsed = UnitContract.parse(unit);
    expect(parsed).toEqual(unit);
    for (const invalid of [
      { ...parsed, damageDivisor: -1 },
      { ...parsed, specializations: 'Mountain' },
      { ...parsed, augmentations: [true] },
      { ...parsed, prostheticEnhancementCounts: { slot: 0 } },
      { ...parsed, secondaryWeapon: { id: 'tag', name: 'TAG', count: 0.5 } },
      { ...parsed, platoon: { squadSize: 7, squadCount: 4 } },
    ]) {
      expect(UnitContract.safeParse(invalid).success).toBe(false);
    }
  }
});

it('proves fresh converter -> UnitContract -> mapToVehicleState -> save -> reopen for J-27 and Bokkusu trailers', () => {
  const freshJ27 = blkUnit(vehicle, j27Blk);
  expect(freshJ27.isTrailer).toBe(true);
  expect(freshJ27.hasNoControlSystems).toBe(true);

  const j27State = mapToVehicleState(freshJ27);
  const j27Weights = calculateWeightBreakdown(j27State, true);
  const j27Validation = validateStatusBarState(j27State, j27Weights);
  expect(j27State.hasNoControlSystems).toBe(true);
  expect(j27Weights.controls).toBe(0);
  expect(j27Weights.exact).toBe(10);
  expect(j27Weights.remaining).toBe(0);
  expect(j27Validation.isValid).toBe(true);
  expect(j27Validation.errors).toEqual([]);

  const j27Saved = saveAsJson(j27State, 'custom-fresh-j27');
  expect(j27Saved.hasNoControlSystems).toBe(true);
  const j27Reopened = mapToVehicleState(j27Saved);
  const j27ReopenedW = calculateWeightBreakdown(j27Reopened, true);
  const j27ReopenedV = validateStatusBarState(j27Reopened, j27ReopenedW);
  expect(j27Reopened.hasNoControlSystems).toBe(true);
  expect(j27ReopenedW.controls).toBe(0);
  expect(j27ReopenedW.exact).toBe(10);
  expect(j27ReopenedV.isValid).toBe(true);

  const freshBokkusu = blkUnit(vehicle, bokkusuTrailerBlk);
  expect(freshBokkusu.isTrailer).toBe(true);
  expect('hasNoControlSystems' in freshBokkusu).toBe(false);
  const bokkusuState = mapToVehicleState(freshBokkusu);
  expect(bokkusuState.hasNoControlSystems).toBeUndefined();
  expect(calculateWeightBreakdown(bokkusuState, true).controls).toBe(4);
  const bokkusuSaved = saveAsJson(bokkusuState, 'custom-fresh-bokkusu');
  expect('hasNoControlSystems' in bokkusuSaved).toBe(false);
  expect(mapToVehicleState(bokkusuSaved).hasNoControlSystems).toBeUndefined();
});
