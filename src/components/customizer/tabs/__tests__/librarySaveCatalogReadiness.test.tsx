import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { ISerializedUnit } from '@/types/unit/UnitSerialization';

import { TargetedSaveUnitDialog } from '@/components/customizer/tabs/MultiUnitTabs';
import { useDialogHandlers } from '@/components/customizer/tabs/useMultiUnitTabsController.dialogs';
import { resetEquipmentLoader } from '@/services/equipment/EquipmentLoaderService';
import {
  getEquipmentLookupService,
  resetEquipmentLookupService,
} from '@/services/equipment/EquipmentLookupService';
import {
  getEquipmentRegistry,
  resetEquipmentRegistry,
} from '@/services/equipment/EquipmentRegistry';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { unitNameValidator } from '@/services/units/UnitNameValidator';
import { getEditorSaveState } from '@/stores/unitSaveStateAdapters';
import {
  clearAllStores,
  createUnitFromFullState,
} from '@/stores/unitStoreRegistry';
import { useTabManagerStore, type TabInfo } from '@/stores/useTabManagerStore';
import { createVehicleStore } from '@/stores/useVehicleStore';
import { createDefaultVehicleState } from '@/stores/vehicleState';
import {
  clearAllVehicleStores,
  registerVehicleStore,
} from '@/stores/vehicleStoreRegistry';
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import madCat from '../../../../../public/data/units/battlemechs/6-dark-age/experimental/Mad Cat Mk IV (Prime).json';

// A reloaded page fetches the catalog while the restored draft is already
// open. The gate holds those reads, as a slow runner's network does.
let catalogGate: Promise<void> = Promise.resolve();
jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) => {
    await catalogGate;
    return JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    );
  },
}));
jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: { create: jest.fn(), save: jest.fn() },
}));
jest.mock('@/services/units/UnitNameValidator', () => ({
  unitNameValidator: {
    validateUnitName: jest.fn(),
    buildFullName: (chassis: string, variant: string) =>
      `${chassis} ${variant}`,
  },
}));
jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: jest.fn() }),
}));
jest.mock('@/hooks/useUnitValidation', () => ({
  useUnitValidation: () => ({
    isValid: true,
    isLoading: false,
    isValidating: false,
    errorCount: 0,
  }),
}));

function Harness({ tab }: { tab: TabInfo }) {
  const handlers = useDialogHandlers(jest.fn(), jest.fn(), () => tab);
  return (
    <>
      <button onClick={() => handlers.openSaveDialog(tab.id)}>
        Begin save
      </button>
      <TargetedSaveUnitDialog
        isOpen={handlers.saveDialog.isOpen}
        isSaving={handlers.isSaving}
        currentUnitId={handlers.saveDialog.tabId ?? undefined}
        initialChassis={handlers.saveDialog.chassis}
        initialVariant={handlers.saveDialog.variant}
        onSave={handlers.handleSaveDialogSave}
        onCancel={handlers.handleSaveDialogCancel}
      />
    </>
  );
}

afterEach(() => {
  catalogGate = Promise.resolve();
  clearAllStores();
  clearAllVehicleStores();
  localStorage.clear();
  useTabManagerStore.setState({ tabs: [], activeTabId: null });
});

it('holds a library save clicked before the equipment catalog loads, then writes catalog tokens', async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
  const state = new UnitLoaderService().mapToUnitState(parseUnit(madCat), true);
  const store = createUnitFromFullState(state);
  const tab = {
    id: state.id,
    name: state.name,
    tonnage: state.tonnage,
    techBase: state.techBase,
    unitType: state.unitType,
  };
  useTabManagerStore.setState({ tabs: [tab], activeTabId: tab.id });
  jest.mocked(unitNameValidator.validateUnitName).mockResolvedValue({
    isValid: true,
    isCanonicalConflict: false,
    isCustomConflict: false,
  });
  jest
    .mocked(customUnitApiService.create)
    .mockResolvedValue({ success: true, id: 'new-library', version: 1 });

  // Reload: the draft is restored, the catalog is still loading.
  let releaseCatalog!: () => void;
  catalogGate = new Promise((resolve) => {
    releaseCatalog = resolve;
  });
  resetEquipmentLoader();
  resetEquipmentRegistry();
  resetEquipmentLookupService();

  render(<Harness tab={tab} />);
  fireEvent.click(screen.getByRole('button', { name: 'Begin save' }));
  const save = await screen.findByRole('button', { name: 'Save' });
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  // The click is queued, not submitted from the half-loaded page.
  expect(
    screen.queryByRole('dialog', {
      name: 'Save with missing critical-slot entries?',
    }),
  ).toBeNull();
  expect(customUnitApiService.create).not.toHaveBeenCalled();

  await act(async () => {
    releaseCatalog();
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Save anyway' }));
  await waitFor(() =>
    expect(customUnitApiService.create).toHaveBeenCalledTimes(1),
  );

  const written = jest.mocked(customUnitApiService.create).mock
    .calls[0][0] as unknown as ISerializedUnit;
  // The writer's native ammunition token needs the catalog.
  expect(written.criticalSlots['Left Torso']?.[8]).toBe(
    'Clan Streak SRM 6 Ammo (OMNIPOD)',
  );
  await waitFor(() =>
    expect(store.getState().librarySave).toMatchObject({
      id: 'new-library',
      version: 1,
    }),
  );
  expect(
    getEditorSaveState({ store: 'battlemech', state: store.getState() }).library
      .state,
  ).toBe('matched');
});

it('holds a non-mech library save until the equipment catalog loads', async () => {
  const store = createVehicleStore(
    createDefaultVehicleState({
      id: '55555555-5555-4555-8555-555555555555',
      name: 'Carrier C',
      tonnage: 60,
      techBase: TechBase.INNER_SPHERE,
      unitType: UnitType.VEHICLE,
    }),
  );
  store.setState({ chassis: 'Carrier', model: 'C' });
  registerVehicleStore(store);
  const tab = {
    id: store.getState().id,
    name: 'Carrier C',
    tonnage: 60,
    techBase: TechBase.INNER_SPHERE,
    unitType: UnitType.VEHICLE,
  };
  useTabManagerStore.setState({ tabs: [tab], activeTabId: tab.id });
  jest.mocked(unitNameValidator.validateUnitName).mockResolvedValue({
    isValid: true,
    isCanonicalConflict: false,
    isCustomConflict: false,
  });
  jest
    .mocked(customUnitApiService.create)
    .mockResolvedValue({ success: true, id: 'carrier-library', version: 1 });

  let releaseCatalog!: () => void;
  catalogGate = new Promise((resolve) => {
    releaseCatalog = resolve;
  });
  resetEquipmentLoader();
  resetEquipmentRegistry();
  resetEquipmentLookupService();

  render(<Harness tab={tab} />);
  fireEvent.click(screen.getByRole('button', { name: 'Begin save' }));
  const save = await screen.findByRole('button', { name: 'Save' });
  await waitFor(() => expect(save).toBeEnabled());
  fireEvent.click(save);
  expect(customUnitApiService.create).not.toHaveBeenCalled();

  await act(async () => {
    releaseCatalog();
  });
  await waitFor(() =>
    expect(customUnitApiService.create).toHaveBeenCalledTimes(1),
  );
});
