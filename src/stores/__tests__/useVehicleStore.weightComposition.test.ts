import vehicleSources from '@/services/units/unitLoaderService/__tests__/fixtures/vehicles.pinned.json';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { createVehicleStore } from '@/stores/useVehicleStore';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';
import { computeVehicleWeightBreakdown } from '@/utils/construction/vehicle/weightComposition';
import { serializeCustomVehicleState } from '@/utils/serialization/CustomUnitSerializer';

it('keeps carrying-space source facts through save, reopen and persistence', () => {
  const identity = {
    id: 'carrying-roundtrip',
    chassis: 'Carrying',
    variant: 'Test',
    era: Era.DARK_AGE,
  };
  const state = createDefaultVehicleState({
    name: 'Carrying Test',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
  });
  const saved = serializeCustomVehicleState(state, identity);
  const transporters = [
    'troopspace:3.0',
    'cargobay:2.0:0:1',
    'crewquarters:7.0:0:2',
  ];
  const loaded = mapToVehicleState({ ...saved, transporters });
  expect(loaded).toMatchObject({ transporters });
  const weights = computeVehicleWeightBreakdown(loaded, () => undefined);
  expect(weights).toMatchObject({ carryingSpace: 5, isComplete: true });
  const resaved = serializeCustomVehicleState(loaded, identity);
  expect(resaved.transporters).toEqual(transporters);
  expect(mapToVehicleState(resaved)).toMatchObject({ transporters });
  const store = createVehicleStore(loaded);
  store.setState({ transporters: [...transporters] });
  expect(
    JSON.parse(localStorage.getItem(`megamek-vehicle-${loaded.id}`)!),
  ).toMatchObject({ state: { transporters } });
});

it('retains structural tech A through mapping and persistence', () => {
  const source = vehicleSources.rows.find((row) => row.kind === 'STEAM')!;
  const state = mapToVehicleState({
    ...source.definition,
    structuralTechRating: 0,
  });
  expect(state.structuralTechRating).toBe(0);
  const store = createVehicleStore(state);
  const { persist } = store as typeof store & {
    persist: {
      getOptions: () => {
        partialize: (value: typeof state) => Partial<typeof state>;
      };
    };
  };
  expect(
    persist.getOptions().partialize(store.getState()).structuralTechRating,
  ).toBe(0);
});
