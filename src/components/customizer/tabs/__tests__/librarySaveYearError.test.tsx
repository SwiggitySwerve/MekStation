/**
 * A design-year error informs in the editor and never refuses a library save.
 */
import { act, render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { TargetedSaveUnitDialog } from '@/components/customizer/tabs/MultiUnitTabs';
import { useUnitValidation } from '@/hooks/useUnitValidation';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { UnitStoreContext } from '@/stores/unit/useUnitStore';
import {
  clearAllStores,
  createUnitFromFullState,
} from '@/stores/unitStoreRegistry';
import { useTabManagerStore } from '@/stores/useTabManagerStore';

import zeusX from '../../../../../public/data/units/battlemechs/4-clan-invasion/standard/Zeus-X ZEU-X.json';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));
jest.mock('@/services/units/UnitNameValidator', () => ({
  unitNameValidator: {
    validateUnitName: async () => ({
      isValid: true,
      isCanonicalConflict: false,
      isCustomConflict: false,
    }),
    buildFullName: (chassis: string, variant: string) =>
      `${chassis} ${variant}`,
  },
}));

function EditorProblems(): React.ReactElement {
  const { result } = useUnitValidation({ debounceMs: 0 });
  const errors = result?.results.flatMap((rule) => rule.errors) ?? [];
  return (
    <ul aria-label="Problems">
      {errors.map((error, index) => (
        <li key={index}>{error.message}</li>
      ))}
    </ul>
  );
}

afterEach(() => {
  clearAllStores();
  localStorage.clear();
  useTabManagerStore.setState({ tabs: [], activeTabId: null });
});

it('saves a copy of the Zeus-X with its year errors, and still refuses another construction error', async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
  const state = new UnitLoaderService().mapToUnitState(parseUnit(zeusX), true);
  const store = createUnitFromFullState(state);
  const { id, name, tonnage, techBase, unitType } = state;
  useTabManagerStore.setState({
    tabs: [{ id, name, tonnage, techBase, unitType }],
    activeTabId: id,
  });

  render(
    <UnitStoreContext.Provider value={store}>
      <EditorProblems />
      <TargetedSaveUnitDialog
        isOpen
        currentUnitId={id}
        initialChassis="Zeus-X"
        initialVariant="ZEU-X Copy"
        onSave={jest.fn()}
        onCancel={jest.fn()}
      />
    </UnitStoreContext.Provider>,
  );

  const save = await screen.findByRole('button', { name: 'Save' });
  await waitFor(() => expect(save).toBeEnabled());
  expect(
    screen.getAllByRole('listitem').map((item) => item.textContent),
  ).toEqual([
    'CASE II has intro date of 3064',
    'Composite has intro date of 3061',
  ]);

  act(() => store.setState({ armorTonnage: state.armorTonnage + 40 }));
  expect(
    await screen.findByText(/^Fix \d+ construction errors? before saving/),
  ).toBeInTheDocument();
  expect(save).toBeDisabled();
});
