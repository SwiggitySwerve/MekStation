/** The C3 network rule as the 'Mech and the aerospace editor show it. */
import { act, renderHook } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import React from 'react';

import { getAerospaceBuildGuidance } from '@/components/customizer/aerospace/aerospaceBuildGuidance';
import { useAerospaceValidationErrors } from '@/components/customizer/aerospace/useAerospaceValidationErrors';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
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

it('sends a fighter with two Nova CEWS to the Equipment tab', () => {
  const store = createNewAerospaceStore({
    name: 'Nova Fighter',
    tonnage: 50,
    techBase: TechBase.CLAN,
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
  act(() => void store.getState().addEquipment(nova));
  expect(issues()).toEqual([]);

  act(() => void store.getState().addEquipment(nova));
  expect(issues()).toEqual([
    expect.objectContaining({
      message:
        'Only one C3 network can be mounted, not Nova CEWS and Nova CEWS.',
      field: expect.objectContaining({ tabId: 'equipment' }),
    }),
  ]);
});
