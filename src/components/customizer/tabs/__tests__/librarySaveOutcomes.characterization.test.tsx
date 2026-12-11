/**
 * Characterization of every library save outcome as the user sees it: toasts,
 * dialog state, the store receipt, the tab caption and close-after-save. These
 * were written against the hook before the save domain moved into
 * unitLibrarySave.ts, and must keep passing unchanged.
 */
import { act, renderHook } from '@testing-library/react';

import type { TabInfo } from '@/stores/useTabManagerStore';

import { useDialogHandlers } from '@/components/customizer/tabs/useMultiUnitTabsController.dialogs';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { getUnitStore } from '@/stores/unitStoreRegistry';
import { createNewUnitStore } from '@/stores/useUnitStore';
import { createVehicleStore } from '@/stores/useVehicleStore';
import { createDefaultVehicleState } from '@/stores/vehicleState';
import { getVehicleStore } from '@/stores/vehicleStoreRegistry';
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

const showToastMock = jest.fn();

jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: showToastMock }),
}));

jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: {
    create: jest.fn(),
    save: jest.fn(),
  },
}));

jest.mock('@/stores/unitStoreRegistry', () => ({
  getUnitStore: jest.fn(),
}));
jest.mock('@/stores/vehicleStoreRegistry', () => ({
  getVehicleStore: jest.fn(),
}));

jest.mock('@/utils/logger', () => ({
  logger: { error: jest.fn() },
}));

const UNIT_ID = '55555555-5555-4555-8555-555555555555';
const SAVED_NAME = 'New Chassis NEW-2';
const NO_TARGET = 'Select a unit before saving it to the library.';
const STORE_GONE = 'This unit is no longer available to save.';
const DROPSHIP_REASON =
  'Library save is not available for DropShip units yet. Your browser draft remains open.';
const TAB_CLOSED = `Unit "${SAVED_NAME}" saved, but its source tab is no longer open.`;
const NEWER_EDITS = `Unit "${SAVED_NAME}" saved, but newer browser draft changes remain.`;
const BROWSER_FAILED = `Unit "${SAVED_NAME}" saved to the library as v1, but the browser draft save failed. Keep this tab open and retry the browser draft.`;

const mockGetUnitStore = jest.mocked(getUnitStore);
const mockCreate = jest.mocked(customUnitApiService.create);
const mockSave = jest.mocked(customUnitApiService.save);
const performCloseTab = jest.fn();
const renameTab = jest.fn();

/** Mutable tab-manager view the hook reads through getTabById. */
let tabState: { open: boolean; unitType: UnitType };
const getTabById = jest.fn((tabId: string): TabInfo | undefined =>
  tabState.open && tabId === UNIT_ID
    ? {
        id: UNIT_ID,
        name: 'Old Chassis OLD-1',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
        unitType: tabState.unitType,
      }
    : undefined,
);

function makeMechStore() {
  const store = createNewUnitStore({
    id: UNIT_ID,
    name: 'Old Chassis OLD-1',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
  });
  store.setState({
    chassis: 'Old Chassis',
    model: 'OLD-1',
    name: 'Old Chassis OLD-1',
    isModified: true,
  });
  return store;
}

type MechStore = ReturnType<typeof makeMechStore>;

function renderHandlers() {
  return renderHook(() =>
    useDialogHandlers(performCloseTab, renameTab, getTabById),
  );
}

type Handlers = ReturnType<typeof renderHandlers>['result'];

function openSave(result: Handlers, closeAfterSave: boolean) {
  if (closeAfterSave) {
    act(() => result.current.openCloseDialog(UNIT_ID, 'Old Chassis OLD-1'));
    act(() => result.current.handleCloseDialogSave());
  } else {
    act(() => result.current.openSaveDialog(UNIT_ID));
  }
}

async function submit(result: Handlers, overwriteId?: string) {
  await act(async () => {
    await result.current.handleSaveDialogSave(
      'New Chassis',
      'NEW-2',
      overwriteId,
    );
  });
}

function toasts() {
  return showToastMock.mock.calls.map(([toast]) => toast);
}

/** Resolve the API write once `during` has run, mimicking a change mid-request. */
function resolveCreateAfter(during: () => void, version = 1) {
  mockCreate.mockImplementation(async () => {
    during();
    return { success: true, id: 'library-id', version };
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  tabState = { open: true, unitType: UnitType.BATTLEMECH };
});

describe('library save outcome: refused', () => {
  it('opening with no tab says to select a unit', () => {
    tabState.open = false;
    const { result } = renderHandlers();
    act(() => result.current.openSaveDialog(UNIT_ID));
    expect(toasts()).toEqual([{ message: NO_TARGET, variant: 'error' }]);
    expect(result.current.saveDialog.isOpen).toBe(false);
  });

  it('opening an unsupported family names the family and keeps the close choice', () => {
    tabState.unitType = UnitType.DROPSHIP;
    const { result } = renderHandlers();
    act(() => result.current.openCloseDialog(UNIT_ID, 'Ship'));
    act(() => result.current.handleCloseDialogSave());
    expect(toasts()).toEqual([{ message: DROPSHIP_REASON, variant: 'error' }]);
    expect(result.current.saveDialog.isOpen).toBe(false);
    expect(result.current.closeDialog.isOpen).toBe(true);
  });

  it('opening when the store is gone says the unit is unavailable', () => {
    mockGetUnitStore.mockReturnValue(undefined);
    const { result } = renderHandlers();
    act(() => result.current.openSaveDialog(UNIT_ID));
    expect(toasts()).toEqual([{ message: STORE_GONE, variant: 'error' }]);
    expect(result.current.saveDialog.isOpen).toBe(false);
  });

  it('opening seeds the dialog from the store names', () => {
    mockGetUnitStore.mockReturnValue(makeMechStore());
    const { result } = renderHandlers();
    openSave(result, true);
    expect(result.current.saveDialog).toEqual({
      isOpen: true,
      tabId: UNIT_ID,
      chassis: 'Old Chassis',
      variant: 'OLD-1',
      closeAfterSave: true,
    });
    expect(result.current.closeDialog.isOpen).toBe(false);
    expect(toasts()).toEqual([]);
  });

  it.each([
    [
      'the tab closed before submit',
      () => {
        tabState.open = false;
      },
      NO_TARGET,
    ],
    [
      'the store is gone before submit',
      () => {
        mockGetUnitStore.mockReturnValue(undefined);
      },
      STORE_GONE,
    ],
    [
      'the family became unsupported before submit',
      () => {
        tabState.unitType = UnitType.DROPSHIP;
      },
      DROPSHIP_REASON,
    ],
  ])('submitting after %s writes nothing', async (_label, change, message) => {
    const store = makeMechStore();
    mockGetUnitStore.mockReturnValue(store);
    const { result } = renderHandlers();
    openSave(result, false);
    change();
    await submit(result);
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockSave).not.toHaveBeenCalled();
    expect(toasts()).toEqual([{ message, variant: 'error' }]);
    expect(result.current.saveDialog.isOpen).toBe(true);
    expect(result.current.isSaving).toBe(false);
    expect(store.getState().librarySave).toBeUndefined();
  });
});

describe('library save outcome: failed', () => {
  it.each([
    [
      'an API error',
      () => mockCreate.mockResolvedValue({ success: false, error: 'offline' }),
      'Failed to save unit: offline',
    ],
    [
      'a rejected request',
      () => mockCreate.mockRejectedValue(new Error('network down')),
      'Failed to save unit. Please try again.',
    ],
    [
      'a response with no identity',
      () => mockCreate.mockResolvedValue({ success: true } as never),
      'The library did not return a saved identity. The draft was not marked as a library save.',
    ],
    [
      'a blank id',
      () =>
        mockCreate.mockResolvedValue({ success: true, id: ' ', version: 1 }),
      'The library did not return a saved identity. The draft was not marked as a library save.',
    ],
    [
      'version 0',
      () =>
        mockCreate.mockResolvedValue({ success: true, id: 'lib', version: 0 }),
      'The library did not return a saved identity. The draft was not marked as a library save.',
    ],
    [
      'a fractional version',
      () =>
        mockCreate.mockResolvedValue({
          success: true,
          id: 'lib',
          version: 1.5,
        }),
      'The library did not return a saved identity. The draft was not marked as a library save.',
    ],
  ])(
    '%s keeps the dialog, draft and tab untouched',
    async (_label, arrange, message) => {
      const store = makeMechStore();
      mockGetUnitStore.mockReturnValue(store);
      arrange();
      const { result } = renderHandlers();
      openSave(result, true);
      await submit(result);
      expect(mockCreate).toHaveBeenCalledTimes(1);
      expect(toasts()).toEqual([{ message, variant: 'error' }]);
      expect(result.current.saveDialog.isOpen).toBe(true);
      expect(result.current.isSaving).toBe(false);
      expect(store.getState()).toMatchObject({
        chassis: 'Old Chassis',
        isModified: true,
      });
      expect(store.getState().librarySave).toBeUndefined();
      expect(renameTab).not.toHaveBeenCalled();
      expect(performCloseTab).not.toHaveBeenCalled();
    },
  );

  it('a payload the serializer rejects never reaches the API', async () => {
    tabState.unitType = UnitType.VEHICLE;
    const store = createVehicleStore(
      createDefaultVehicleState({
        id: UNIT_ID,
        name: 'Carrier C',
        tonnage: 60,
        techBase: TechBase.INNER_SPHERE,
        unitType: UnitType.VEHICLE,
      }),
    );
    store.setState({ crewSize: -1 });
    jest.mocked(getVehicleStore).mockReturnValue(store);
    const { result } = renderHandlers();
    openSave(result, false);
    await submit(result);
    expect(mockCreate).not.toHaveBeenCalled();
    expect(toasts()).toEqual([
      { message: 'Failed to save unit. Please try again.', variant: 'error' },
    ]);
    expect(result.current.saveDialog.isOpen).toBe(true);
    expect(result.current.isSaving).toBe(false);
  });
});

describe('library save outcome: saved', () => {
  function expectSaved(store: MechStore, libraryId: string, version: number) {
    expect(store.getState()).toMatchObject({
      chassis: 'New Chassis',
      model: 'NEW-2',
      name: SAVED_NAME,
      isModified: false,
      librarySave: { id: libraryId, version },
    });
    expect(renameTab).toHaveBeenCalledWith(UNIT_ID, SAVED_NAME);
    expect(toasts()).toEqual([
      {
        message: `Unit "${SAVED_NAME}" saved successfully!`,
        variant: 'success',
      },
    ]);
  }

  it('creates a new library entry keyed by the draft id', async () => {
    const store = makeMechStore();
    mockGetUnitStore.mockReturnValue(store);
    mockCreate.mockResolvedValue({ success: true, id: 'lib-1', version: 1 });
    const { result } = renderHandlers();
    openSave(result, false);
    await submit(result);
    expect(mockSave).not.toHaveBeenCalled();
    expect(mockCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        id: UNIT_ID,
        chassis: 'New Chassis',
        variant: 'NEW-2',
      }),
      'New Chassis',
      'NEW-2',
    );
    expectSaved(store, 'lib-1', 1);
    expect(result.current.saveDialog.isOpen).toBe(false);
    expect(performCloseTab).not.toHaveBeenCalled();
  });

  it('overwrites an existing entry under its library id', async () => {
    const store = makeMechStore();
    mockGetUnitStore.mockReturnValue(store);
    mockSave.mockResolvedValue({ success: true, id: 'lib-9', version: 4 });
    const { result } = renderHandlers();
    openSave(result, false);
    await submit(result, 'lib-9');
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockSave).toHaveBeenCalledWith(
      'lib-9',
      expect.objectContaining({ id: 'lib-9', chassis: 'New Chassis' }),
    );
    expectSaved(store, 'lib-9', 4);
  });

  it('closes the tab after the success toast when save-and-close was asked', async () => {
    const store = makeMechStore();
    mockGetUnitStore.mockReturnValue(store);
    mockCreate.mockResolvedValue({ success: true, id: 'lib-1', version: 1 });
    const { result } = renderHandlers();
    openSave(result, true);
    await submit(result);
    expectSaved(store, 'lib-1', 1);
    expect(performCloseTab).toHaveBeenCalledTimes(1);
    expect(performCloseTab).toHaveBeenCalledWith(UNIT_ID);
    expect(performCloseTab.mock.invocationCallOrder[0]).toBeGreaterThan(
      showToastMock.mock.invocationCallOrder[0],
    );
    expect(result.current.saveDialog.isOpen).toBe(false);
  });
});

describe('library save outcome: saved, then edited by the success toast', () => {
  it('re-checks after the toast and keeps the tab open when the draft changed', async () => {
    const store = makeMechStore();
    mockGetUnitStore.mockReturnValue(store);
    mockCreate.mockResolvedValue({ success: true, id: 'lib-1', version: 1 });
    showToastMock.mockImplementationOnce(() => {
      store.setState({
        name: 'Edited In Toast',
        lastModifiedAt: Date.now() + 1,
      });
    });
    const { result } = renderHandlers();
    openSave(result, true);
    await submit(result);
    expect(toasts()).toEqual([
      {
        message: `Unit "${SAVED_NAME}" saved successfully!`,
        variant: 'success',
      },
    ]);
    expect(store.getState()).toMatchObject({
      name: 'Edited In Toast',
      librarySave: { id: 'lib-1', version: 1 },
    });
    expect(renameTab).toHaveBeenCalledWith(UNIT_ID, SAVED_NAME);
    expect(performCloseTab).not.toHaveBeenCalled();
    expect(result.current.saveDialog.isOpen).toBe(false);
  });
});

describe('library save outcome: saved with a warning', () => {
  it.each([false, true])(
    'the tab closed during the request (close after save %s)',
    async (closeAfterSave) => {
      const store = makeMechStore();
      mockGetUnitStore.mockReturnValue(store);
      resolveCreateAfter(() => {
        tabState.open = false;
      });
      const { result } = renderHandlers();
      openSave(result, closeAfterSave);
      await submit(result);
      expect(toasts()).toEqual([{ message: TAB_CLOSED, variant: 'warning' }]);
      expect(store.getState().librarySave).toBeUndefined();
      expect(store.getState().chassis).toBe('Old Chassis');
      expect(renameTab).not.toHaveBeenCalled();
      expect(performCloseTab).not.toHaveBeenCalled();
      expect(result.current.saveDialog.isOpen).toBe(false);
      expect(result.current.isSaving).toBe(false);
    },
  );

  it('the tab now holds a different store', async () => {
    const store = makeMechStore();
    mockGetUnitStore.mockReturnValue(store);
    resolveCreateAfter(() => {
      mockGetUnitStore.mockReturnValue(makeMechStore());
    });
    const { result } = renderHandlers();
    openSave(result, true);
    await submit(result);
    expect(toasts()).toEqual([{ message: TAB_CLOSED, variant: 'warning' }]);
    expect(store.getState().librarySave).toBeUndefined();
    expect(renameTab).not.toHaveBeenCalled();
    expect(performCloseTab).not.toHaveBeenCalled();
  });

  it('the tab closed while the receipt was written', async () => {
    const store = makeMechStore();
    mockGetUnitStore.mockReturnValue(store);
    mockCreate.mockImplementation(async () => {
      store.subscribe(() => {
        tabState.open = false;
      });
      return { success: true, id: 'lib-1', version: 1 };
    });
    const { result } = renderHandlers();
    openSave(result, true);
    await submit(result);
    expect(toasts()).toEqual([{ message: TAB_CLOSED, variant: 'warning' }]);
    expect(store.getState().librarySave).toMatchObject({
      id: 'lib-1',
      version: 1,
    });
    expect(renameTab).not.toHaveBeenCalled();
    expect(performCloseTab).not.toHaveBeenCalled();
    expect(result.current.saveDialog.isOpen).toBe(false);
  });

  it('newer draft edits remain: the receipt is kept, the draft stays dirty', async () => {
    const store = makeMechStore();
    mockGetUnitStore.mockReturnValue(store);
    resolveCreateAfter(() => {
      store.setState({ name: 'Newer Draft', lastModifiedAt: Date.now() + 1 });
    });
    const { result } = renderHandlers();
    openSave(result, true);
    await submit(result);
    expect(toasts()).toEqual([{ message: NEWER_EDITS, variant: 'warning' }]);
    expect(store.getState()).toMatchObject({
      name: 'Newer Draft',
      chassis: 'Old Chassis',
      isModified: true,
      librarySave: { id: 'library-id', version: 1 },
    });
    expect(renameTab).not.toHaveBeenCalled();
    expect(performCloseTab).not.toHaveBeenCalled();
    expect(result.current.saveDialog.isOpen).toBe(false);
  });

  it('the browser draft write throws', async () => {
    const real = makeMechStore();
    const failing = {
      getState: () => real.getState(),
      setState: () => {
        throw new Error('QuotaExceededError');
      },
      subscribe: real.subscribe,
    };
    mockGetUnitStore.mockReturnValue(failing as unknown as MechStore);
    mockCreate.mockResolvedValue({ success: true, id: 'lib-1', version: 1 });
    const { result } = renderHandlers();
    openSave(result, true);
    await submit(result);
    expect(toasts()).toEqual([{ message: BROWSER_FAILED, variant: 'warning' }]);
    expect(real.getState().librarySave).toBeUndefined();
    expect(renameTab).not.toHaveBeenCalled();
    expect(performCloseTab).not.toHaveBeenCalled();
    expect(result.current.saveDialog.isOpen).toBe(false);
  });

  it('the tab caption write throws', async () => {
    const store = makeMechStore();
    mockGetUnitStore.mockReturnValue(store);
    mockCreate.mockResolvedValue({ success: true, id: 'lib-1', version: 1 });
    renameTab.mockImplementationOnce(() => {
      throw new Error('tab storage full');
    });
    const { result } = renderHandlers();
    openSave(result, true);
    await submit(result);
    expect(toasts()).toEqual([{ message: BROWSER_FAILED, variant: 'warning' }]);
    expect(store.getState()).toMatchObject({
      chassis: 'New Chassis',
      isModified: false,
      librarySave: { id: 'lib-1', version: 1 },
    });
    expect(renameTab).toHaveBeenCalledTimes(1);
    expect(performCloseTab).not.toHaveBeenCalled();
    expect(result.current.saveDialog.isOpen).toBe(false);
  });
});
