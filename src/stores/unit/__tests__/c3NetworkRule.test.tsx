/** The C3 network rule as the 'Mech and the aerospace editor show it. */
import { act, renderHook } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';

import { getAerospaceBuildGuidance } from '@/components/customizer/aerospace/aerospaceBuildGuidance';
import { useAerospaceValidationErrors } from '@/components/customizer/aerospace/useAerospaceValidationErrors';
import {
  calculateWeightBreakdown,
  validateStatusBarState,
} from '@/components/customizer/vehicle/VehicleStatusBar';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import {
  initializeUnitValidationRules,
  resetUnitValidationRules,
} from '@/services/validation/initializeUnitValidation';
import { validateUnit } from '@/services/validation/UnitValidationOrchestrator';
import {
  AerospaceStoreContext,
  createNewAerospaceStore,
} from '@/stores/useAerospaceStore';
import { createUnitStore } from '@/stores/useUnitStore';
import { createVehicleStore } from '@/stores/useVehicleStore';
import { TechBase } from '@/types/enums';
import { createDefaultUnitState } from '@/unit-editor/unitState';
import { projectMechValidation } from '@/utils/validation/mechValidationProjection';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

function item(id: string) {
  const found = getEquipmentLookupService().getById(id);
  if (!found) throw new Error(`No catalog item ${id}`);
  return found;
}

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
  initializeUnitValidationRules();
});
afterAll(() => resetUnitValidationRules());

it.each([
  [['c3-slave', 'c3-slave'], []],
  [['c3-slave', 'c3i'], ['C3 slave and C3i']],
  [['c3-master', 'c3i'], ['C3 master and C3i']],
])("VAL-BM-019: a 'Mech with %j", (ids, networks) => {
  const store = createUnitStore(
    createDefaultUnitState({
      id: 'c3-test',
      name: 'C3 Test',
      tonnage: 75,
      techBase: TechBase.INNER_SPHERE,
    }),
  );
  ids.forEach((id) => store.getState().addEquipment(item(id)));
  const unit = projectMechValidation(store.getState(), {
    totalStructuralWeight: 20,
    equipmentRegistryReady: true,
    equipmentCatalog: getEquipmentLookupService().getAllEquipment(),
  });
  const errors = validateUnit(unit).results.flatMap((result) =>
    result.ruleId === 'VAL-BM-019' ? result.errors.map((e) => e.message) : [],
  );
  expect(errors).toEqual(
    networks.map((n) => `Only one C3 network can be mounted, not ${n}.`),
  );
});

it.each([
  ['a tank', 'AC-2 Carrier.json'],
  ['a VTOL', 'Aeron Strike VTOL.json'],
  ['a support vehicle', 'Adelante Passenger-Cargo Train.json'],
])('refuses %s with a C3 slave and C3i in the editor', (_kind, file) => {
  const loaded = mapToVehicleState(
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/units/vehicles', file),
        'utf8',
      ),
    ),
  );
  const networkErrors = (ids: string[]) => {
    const store = createVehicleStore(loaded);
    ids.forEach((id) => store.getState().addEquipment(item(id)));
    const state = store.getState();
    return validateStatusBarState(state, calculateWeightBreakdown(state, true))
      .errors.map(({ message }) => message)
      .filter((message) => message.includes('C3 network'));
  };
  expect(networkErrors(['c3-slave'])).toEqual([]);
  expect(networkErrors(['c3-slave', 'c3i'])).toEqual([
    'Only one C3 network can be mounted, not C3 slave and C3i.',
  ]);
});

function novaCraft(isSmallCraft: boolean) {
  const store = createNewAerospaceStore({
    name: 'Nova Craft',
    tonnage: isSmallCraft ? 150 : 50,
    techBase: TechBase.CLAN,
    isSmallCraft,
  });
  const { result } = renderHook(() => useAerospaceValidationErrors(), {
    wrapper: ({ children }: { children: React.ReactNode }) => (
      <AerospaceStoreContext.Provider value={store}>
        {children}
      </AerospaceStoreContext.Provider>
    ),
  });
  const issues = () =>
    getAerospaceBuildGuidance(result.current, undefined).filter(
      ({ ruleId }) => ruleId === 'VAL-AERO-NETWORK',
    );
  const nova = item('nova-combined-electronic-warfare-system-cews');
  const mountNova = () => act(() => void store.getState().addEquipment(nova));
  return { store, issues, mountNova };
}

it('accepts a small craft with two Nova CEWS', () => {
  const { store, issues, mountNova } = novaCraft(true);
  mountNova();
  mountNova();
  expect(store.getState().equipment).toHaveLength(2);
  expect(issues()).toEqual([]);
});

it('sends a fighter with two Nova CEWS to the Equipment tab', () => {
  const { issues, mountNova } = novaCraft(false);
  mountNova();
  expect(issues()).toEqual([]);

  mountNova();
  expect(issues()).toEqual([
    expect.objectContaining({
      message:
        'Only one C3 network can be mounted, not Nova CEWS and Nova CEWS.',
      field: expect.objectContaining({ tabId: 'equipment' }),
    }),
  ]);
});
