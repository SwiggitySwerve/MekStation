/**
 * Extra crew seats of a combat vehicle through the editor: setting, copying,
 * drafts, saving and reopening, and BLK import and export (`extra_seats`,
 * MegaMek 48fcb2f64 BLKTankFile.java:135-137, BLKFile.java:1302-1304).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

import type { VehicleState } from '@/unit-editor/vehicleState';

import { getBlkExportService } from '@/services/conversion/BlkExportServiceCore';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { pickPersistedVehicleState } from '@/unit-editor/unitDraftPersistence';
import { projectEditorVehicleSourceRuleInput } from '@/utils/construction/vehicle/editorSourceRules';
import { validateVehicleSourceRules } from '@/utils/construction/vehicle/sourceRules';
import { selectVehicleBVState } from '@/utils/construction/vehicle/vehicleBVAdapter';
import { computeVehicleWeightBreakdown } from '@/utils/construction/vehicle/weightComposition';
import { serializeCustomVehicleState } from '@/utils/serialization/CustomUnitSerializer';

import { createNewVehicleStore } from '../useVehicleStore';
import {
  clearAllVehicleStores,
  duplicateVehicle,
  registerVehicleStore,
} from '../vehicleStoreRegistry';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});
afterEach(() => clearAllVehicleStores(true));

const newStore = (
  unitType:
    | UnitType.VEHICLE
    | UnitType.VTOL
    | UnitType.SUPPORT_VEHICLE = UnitType.VEHICLE,
) =>
  createNewVehicleStore({
    name: 'Seats',
    tonnage: 20,
    techBase: TechBase.INNER_SPHERE,
    unitType,
    motionType:
      unitType === UnitType.VTOL
        ? GroundMotionType.VTOL
        : GroundMotionType.TRACKED,
  });

const save = (state: VehicleState) =>
  JSON.parse(
    JSON.stringify(
      serializeCustomVehicleState(state, {
        id: 'custom-seats',
        chassis: 'Seats',
        variant: 'S',
        era: Era.LATE_SUCCESSION_WARS,
      }),
    ),
  ) as Record<string, unknown>;

const weigh = (state: VehicleState) =>
  computeVehicleWeightBreakdown(
    { ...state, ...selectVehicleBVState(state) },
    (id, isAmmo) =>
      getEquipmentLookupService().getMountedById(id, isAmmo === true),
  );

describe('vehicle store', () => {
  it('starts without seats and keeps a set count within the limit', () => {
    const store = newStore();
    expect(store.getState().extraCrewSeats).toBe(0);
    const crew = store.getState().crewSize!;
    store.getState().setExtraCrewSeats(2);
    expect(store.getState().extraCrewSeats).toBe(2);
    expect(store.getState().crewSize).toBe(crew + 2);
    store.getState().setExtraCrewSeats(-1);
    expect(store.getState().extraCrewSeats).toBe(0);
    store.getState().setExtraCrewSeats(500);
    expect(store.getState().extraCrewSeats).toBe(9);
  });

  it('gives a support vehicle none', () => {
    const store = newStore(UnitType.SUPPORT_VEHICLE);
    store.getState().setExtraCrewSeats(2);
    expect(store.getState().extraCrewSeats).toBe(0);
  });

  it('hands the seats to the status bar facts: weight and item slots', () => {
    const store = newStore();
    const without = weigh(store.getState());
    store.getState().setExtraCrewSeats(2);
    const state = store.getState();
    expect(selectVehicleBVState(state).extraCrewSeats).toBe(2);
    expect(weigh(state).exact).toBe(without.exact! + 1);
    // 9 seats fill the 9 item slots of 20 t; troop space takes one more.
    store.getState().setExtraCrewSeats(9);
    store.getState().setTransporters(['troopspace:1']);
    expect(
      validateVehicleSourceRules(
        projectEditorVehicleSourceRuleInput(store.getState()),
      ).errors.join(' '),
    ).toMatch(/item slots/);
  });

  it('copies the seats of a unit', () => {
    const store = newStore();
    store.getState().setExtraCrewSeats(3);
    registerVehicleStore(store);
    expect(duplicateVehicle(store.getState().id)!.getState()).toMatchObject({
      extraCrewSeats: 3,
    });
  });
});

describe('saved designs and drafts', () => {
  it('omit the field without seats, so old fingerprints stay equal', () => {
    const state = newStore().getState();
    expect(pickPersistedVehicleState(state)).not.toHaveProperty(
      'extraCrewSeats',
    );
    expect(JSON.stringify(save(state))).not.toContain('extraCrewSeats');
  });

  it('keep the seats through a draft, a save and a reopen', () => {
    const store = newStore(UnitType.VTOL);
    store.getState().setExtraCrewSeats(2);
    expect(pickPersistedVehicleState(store.getState())).toMatchObject({
      extraCrewSeats: 2,
    });
    const saved = save(store.getState());
    expect(saved.extraCrewSeats).toBe(2);
    const reopened = mapToVehicleState(saved);
    expect(reopened.extraCrewSeats).toBe(2);
    expect(reopened.crewSize).toBe(store.getState().crewSize);
  });

  it('open a design saved without the field with no seats', () => {
    expect(mapToVehicleState(save(newStore().getState())).extraCrewSeats).toBe(
      0,
    );
  });
});

describe('BLK', () => {
  const blk = (unitType: string, motion: string, extra: string) =>
    [
      ['UnitType', unitType],
      ['Name', 'Seats'],
      ['Model', 'S'],
      ['year', '3050'],
      ['type', 'IS Level 2'],
      ['motion_type', motion],
      ['tonnage', '20'],
      ['cruiseMP', '5'],
      ['engine_type', '0'],
      ['armor', unitType === 'VTOL' ? '4\n3\n3\n2\n2' : '4\n3\n3\n2'],
      ...(extra ? [['extra_seats', extra]] : []),
    ]
      .map(([tag, value]) => `<${tag}>\n${value}\n</${tag}>`)
      .join('\n');

  const load = async (text: string) => {
    const result = await importBLKDefinition(text);
    if (!result.success) throw new Error(JSON.stringify(result.error));
    return result.data.definition;
  };

  it.each([
    ['Tank', 'Tracked'],
    ['VTOL', 'VTOL'],
  ])('reads and writes extra_seats of a %s', async (unitType, motion) => {
    const state = mapToVehicleState(await load(blk(unitType, motion, '2')));
    expect(state.extraCrewSeats).toBe(2);
    const exported = getBlkExportService().export(state);
    expect(exported.errors).toEqual([]);
    expect(exported.content).toContain('<extra_seats>\n2\n</extra_seats>');
    expect(
      mapToVehicleState(await load(exported.content!)).extraCrewSeats,
    ).toBe(2);
  });

  it('writes no tag without seats', async () => {
    const state = mapToVehicleState(await load(blk('Tank', 'Tracked', '')));
    expect(state.extraCrewSeats).toBe(0);
    expect(getBlkExportService().export(state).content).not.toContain(
      'extra_seats',
    );
  });

  it('refuses a count that is no whole number', async () => {
    const result = await importBLKDefinition(blk('Tank', 'Tracked', 'two'));
    expect(result.success).toBe(false);
  });
});
