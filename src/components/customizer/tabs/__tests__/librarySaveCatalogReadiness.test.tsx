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

import {
  DEFERRED_SAVE_TIMEOUT_MESSAGE,
  DEFERRED_SAVE_WAITING_MESSAGE,
} from '@/components/customizer/dialogs/useDeferredSave';
import { TargetedSaveUnitDialog } from '@/components/customizer/tabs/MultiUnitTabs';
import { useDialogHandlers } from '@/components/customizer/tabs/useMultiUnitTabsController.dialogs';
import { useEquipmentRegistry } from '@/hooks/useEquipmentRegistry';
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
import {
  clearAllStores,
  createUnitFromFullState,
} from '@/stores/unitStoreRegistry';
import { useTabManagerStore, type TabInfo } from '@/stores/useTabManagerStore';
import { createVehicleStore } from '@/stores/useVehicleStore';
import {
  clearAllVehicleStores,
  registerVehicleStore,
} from '@/stores/vehicleStoreRegistry';
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { getEditorSaveState } from '@/unit-editor/unitSaveStateAdapters';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';

import madCat from '../../../../../public/data/units/battlemechs/6-dark-age/experimental/Mad Cat Mk IV (Prime).json';

// A reloaded page fetches the catalog while the restored draft is already
// open. The gate holds those reads, as a slow runner's network does.
let catalogGate: Promise<void> = Promise.resolve();
// A failing catalog read, as an offline page or a 503 gives.
let mockCatalogFails = false;
jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) => {
    await catalogGate;
    if (mockCatalogFails) throw new Error(`503 for ${file}`);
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

/** The page's catalog Retry (the customizer boundary's button). */
function CatalogRetry() {
  const { retry } = useEquipmentRegistry();
  return <button onClick={retry}>Retry equipment catalog</button>;
}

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
  mockCatalogFails = false;
  jest.mocked(customUnitApiService.create).mockReset();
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
  await waitFor(() =>
    expect(customUnitApiService.create).toHaveBeenCalledTimes(1),
  );

  const written = jest.mocked(customUnitApiService.create).mock
    .calls[0][0] as unknown as ISerializedUnit;
  // The writer's native ammunition token needs the catalog.
  expect(written.criticalSlots['Left Torso']?.[8]).toBe(
    'Clan Streak SRM 6 Ammo (OMNIPOD)',
  );
  for (const [location, first] of [
    ['Right Torso', 4],
    ['Center Torso', 10],
  ] as const) {
    expect(written.criticalSlots[location]?.slice(first, first + 2)).toEqual([
      'CLDoubleHeatSink (OMNIPOD)',
      'CLDoubleHeatSink (OMNIPOD)',
    ]);
  }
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

it('blocks a library save while the equipment catalog has failed, then saves once after a Retry', async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
  const state = new UnitLoaderService().mapToUnitState(parseUnit(madCat), true);
  createUnitFromFullState(state);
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
    .mockResolvedValue({ success: true, id: 'after-retry', version: 1 });

  // Reload with the catalog failing.
  mockCatalogFails = true;
  resetEquipmentLoader();
  resetEquipmentRegistry();
  resetEquipmentLookupService();

  render(
    <>
      <Harness tab={tab} />
      <CatalogRetry />
    </>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Begin save' }));
  const alert = await screen.findByText(/Can't load equipment data/);
  expect(alert.closest('[role="alert"]')).not.toBeNull();
  const save = screen.getByRole('button', { name: 'Save' });
  await waitFor(() => expect(save).toBeDisabled());
  fireEvent.click(save);
  // Nothing was queued, so no wait message and no timeout refusal can follow.
  expect(screen.queryByText(DEFERRED_SAVE_WAITING_MESSAGE)).toBeNull();
  expect(screen.queryByText(DEFERRED_SAVE_TIMEOUT_MESSAGE)).toBeNull();
  expect(screen.queryByText(/Checking construction readiness/)).toBeNull();
  expect(customUnitApiService.create).not.toHaveBeenCalled();

  mockCatalogFails = false;
  fireEvent.click(
    screen.getByRole('button', { name: 'Retry equipment catalog' }),
  );
  await waitFor(() => expect(save).toBeEnabled());
  expect(screen.queryByText(/Can't load equipment data/)).toBeNull();
  fireEvent.click(save);
  await waitFor(() =>
    expect(customUnitApiService.create).toHaveBeenCalledTimes(1),
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(customUnitApiService.create).toHaveBeenCalledTimes(1);
});

it('blocks a non-mech library save while the equipment catalog has failed', async () => {
  const store = createVehicleStore(
    createDefaultVehicleState({
      id: '66666666-6666-4666-8666-666666666666',
      name: 'Carrier D',
      tonnage: 60,
      techBase: TechBase.INNER_SPHERE,
      unitType: UnitType.VEHICLE,
    }),
  );
  store.setState({ chassis: 'Carrier', model: 'D' });
  registerVehicleStore(store);
  const tab = {
    id: store.getState().id,
    name: 'Carrier D',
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

  mockCatalogFails = true;
  resetEquipmentLoader();
  resetEquipmentRegistry();
  resetEquipmentLookupService();

  render(<Harness tab={tab} />);
  fireEvent.click(screen.getByRole('button', { name: 'Begin save' }));
  expect(
    (await screen.findByText(/Can't load equipment data/)).closest(
      '[role="alert"]',
    ),
  ).not.toBeNull();
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled(),
  );
  expect(customUnitApiService.create).not.toHaveBeenCalled();
});
