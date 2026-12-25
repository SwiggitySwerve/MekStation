import * as fs from 'fs';
import * as path from 'path';

import type { VehicleStore } from '@/unit-editor/vehicleState';

import { exportVehicle } from '@/services/conversion/BlkExportServiceCore.exporters';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { SupportVehicleUnitHandler } from '@/services/units/handlers/SupportVehicleUnitHandler';
import { VehicleUnitHandler } from '@/services/units/handlers/VehicleUnitHandler';
import { VTOLUnitHandler } from '@/services/units/handlers/VTOLUnitHandler';
import fixtures from '@/services/units/unitLoaderService/__tests__/fixtures/vehicles.pinned.json';
import { supported } from '@/services/units/unitLoaderService/__tests__/vehicleMapping.test-helpers';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { createVehicleStore } from '@/stores/useVehicleStore';
import { VehicleOnlyEngineType } from '@/types/construction/EngineType';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { getVehicleWeightClass } from '@/utils/construction/vehicle/weightClass';
import { computeVehicleWeightBreakdown } from '@/utils/construction/vehicle/weightComposition';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

it.each(supported)(
  'maps pinned $kind into the existing vehicle store',
  (row) => {
    const state = mapToVehicleState(row.definition);
    const store = createVehicleStore(state);
    expect(store.getState()).toMatchObject({
      chassis: row.definition.chassis,
      model: row.definition.model,
      tonnage: row.definition.tonnage,
      year: row.definition.year,
      motionType: row.definition.motionType,
      engineRating: row.definition.engine.rating,
      cruiseMP: row.definition.movement.cruiseMP,
      flankMP: row.definition.movement.flankMP,
      isTrailer: row.definition.isTrailer ?? false,
      isModified: false,
    });
    expect(store.getState().equipment).toHaveLength(
      row.definition.equipment.length,
    );
    const parsed = new BlkParserService().parse(row.content);
    if (!parsed.success) throw new Error(JSON.stringify(parsed.error));
    const doc = parsed.data.document;
    const result =
      doc.mappedUnitType === UnitType.SUPPORT_VEHICLE
        ? new SupportVehicleUnitHandler().parse(doc)
        : doc.mappedUnitType === UnitType.VTOL
          ? new VTOLUnitHandler().parse(doc)
          : new VehicleUnitHandler().parse(doc);
    if (!result.success) throw new Error(JSON.stringify(result.error));
    const unit = result.data.unit;
    expect(
      getVehicleWeightClass(state.tonnage, state.unitType, state.motionType),
    ).toBe(unit.weightClass);
    expect(state.motionType).toBe(unit.motionType);
    expect(state.cruiseMP).toBe(unit.movement.cruiseMP);
    expect(state.flankMP).toBe(unit.movement.flankMP);
    for (const [location, points] of Object.entries(unit.armorByLocation)) {
      expect(state.armorAllocation[location] ?? 0).toBe(points);
    }
  },
);

it.each([
  // MegaMek 48fcb2f6 getWeightEngine from the UL-16 coord-r3 oracle.
  ['NONE', VehicleOnlyEngineType.NONE, 8, 0],
  ['STEAM', VehicleOnlyEngineType.STEAM, 10, 0.28],
] as const)(
  'maps pinned %s engines with Java weight, rating and BLK code',
  (kind, engineType, code, javaEngineTons) => {
    const row = fixtures.rows.find((row) => row.kind === kind)!;
    const state = mapToVehicleState(row.definition);
    expect(state.engineType).toBe(engineType);
    expect(state.engineTechRating).toBe(row.definition.engineTechRating);
    expect(computeVehicleWeightBreakdown(state, () => undefined).engine).toBe(
      javaEngineTons,
    );
    const store = createVehicleStore(state);
    for (const edit of [
      () => store.getState().setCruiseMP(state.cruiseMP),
      () => store.getState().setMotionType(state.motionType),
      // setTonnage still clamps every support rating to 10 or more.
      () => kind === 'NONE' && store.getState().setTonnage(state.tonnage),
    ]) {
      edit();
      expect(store.getState().engineRating).toBe(row.definition.engine.rating);
    }
    // createVehicleStore wraps persist but returns a plain StoreApi type.
    const { persist } = store as typeof store & {
      persist: {
        getOptions: () => {
          partialize: (state: VehicleStore) => Partial<VehicleStore>;
        };
      };
    };
    expect(
      persist.getOptions().partialize(store.getState()).engineTechRating,
    ).toBe(row.definition.engineTechRating);
    expect(exportVehicle(state).content).toContain(
      `<engine_type>\n${code}\n</engine_type>`,
    );
  },
);
