import type { TabInfo } from '@/stores/useTabManagerStore';

import {
  getLibrarySaveReadiness,
  getLibrarySaveTarget,
  saveUnitToLibrary,
} from '@/components/customizer/tabs/unitLibrarySave';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { getUnitStore } from '@/stores/unitStoreRegistry';
import { createNewUnitStore } from '@/stores/useUnitStore';
import { createVehicleStore } from '@/stores/useVehicleStore';
import { getVehicleStore } from '@/stores/vehicleStoreRegistry';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';

jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: { create: jest.fn(), save: jest.fn() },
}));
jest.mock('@/stores/unitStoreRegistry', () => ({ getUnitStore: jest.fn() }));
jest.mock('@/stores/vehicleStoreRegistry', () => ({
  getVehicleStore: jest.fn(),
}));
jest.mock('@/utils/logger', () => ({
  logger: { error: jest.fn(), warn: jest.fn() },
}));

const UNIT_ID = '66666666-6666-4666-8666-666666666666';
const NAME = 'New Chassis NEW-2';
const mockGetUnitStore = jest.mocked(getUnitStore);
const mockCreate = jest.mocked(customUnitApiService.create);
const mockSave = jest.mocked(customUnitApiService.save);
const renameTab = jest.fn();

let tabState: { open: boolean; unitType: UnitType };
const getTab = (tabId: string): TabInfo | undefined =>
  tabState.open && tabId === UNIT_ID
    ? {
        id: UNIT_ID,
        name: 'Old Chassis OLD-1',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
        unitType: tabState.unitType,
      }
    : undefined;

function mechStore() {
  const store = createNewUnitStore({
    id: UNIT_ID,
    name: 'Old Chassis OLD-1',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
  });
  store.setState({ chassis: 'Old Chassis', model: 'OLD-1', isModified: true });
  return store;
}

function invalidVehicleStore() {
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
  return store;
}

const save = (overwriteId?: string) =>
  saveUnitToLibrary({
    tabId: UNIT_ID,
    chassis: 'New Chassis',
    variant: 'NEW-2',
    overwriteId,
    getTab,
    renameTab,
  });

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  tabState = { open: true, unitType: UnitType.BATTLEMECH };
});

describe('getLibrarySaveTarget', () => {
  it('seeds the dialog from the store, falling back to name then New Mech', () => {
    const store = mechStore();
    mockGetUnitStore.mockReturnValue(store);
    expect(getLibrarySaveTarget(UNIT_ID, getTab)).toEqual({
      kind: 'ready',
      store,
      chassis: 'Old Chassis',
      variant: 'OLD-1',
    });
    store.setState({ chassis: '', model: '', name: 'Only Name' });
    expect(getLibrarySaveTarget(UNIT_ID, getTab)).toMatchObject({
      chassis: 'Only Name',
      variant: '',
    });
    store.setState({ name: '' });
    expect(getLibrarySaveTarget(UNIT_ID, getTab)).toMatchObject({
      chassis: 'New Mech',
    });
  });
});

describe('getLibrarySaveReadiness', () => {
  it('is ready when the draft serializes and not when it throws or is gone', () => {
    tabState.unitType = UnitType.VEHICLE;
    const store = invalidVehicleStore();
    jest.mocked(getVehicleStore).mockReturnValue(store);
    expect(getLibrarySaveReadiness(UNIT_ID, UnitType.VEHICLE)).toEqual({
      isValid: false,
      errorCount: 1,
    });
    store.setState({ crewSize: 4 });
    expect(getLibrarySaveReadiness(UNIT_ID, UnitType.VEHICLE)).toEqual({
      isValid: true,
      errorCount: 0,
    });
    jest.mocked(getVehicleStore).mockReturnValue(undefined);
    expect(getLibrarySaveReadiness(UNIT_ID, UnitType.VEHICLE)).toEqual({
      isValid: false,
      errorCount: 1,
    });
  });
});

describe('saveUnitToLibrary', () => {
  it.each([undefined, 'custom-existing'])(
    'refuses a write that would discard unresolved myomer cells (target %s)',
    async (overwriteId) => {
      const store = mechStore();
      store.setState({
        unrecoveredCriticalSlots: [
          {
            text: 'Triple Strength Myomer',
            location: MechLocation.LEFT_TORSO,
            slot: 0,
          },
        ],
      });
      mockGetUnitStore.mockReturnValue(store);
      await expect(save(overwriteId)).resolves.toEqual({
        kind: 'refused',
        reason: expect.stringContaining('Triple Strength Myomer'),
      });
      expect(mockCreate).not.toHaveBeenCalled();
      expect(mockSave).not.toHaveBeenCalled();
    },
  );

  it.each([
    [
      'no tab',
      () => {
        tabState.open = false;
      },
      'Select a unit before saving it to the library.',
    ],
    [
      'an unsupported family',
      () => {
        tabState.unitType = UnitType.DROPSHIP;
      },
      'Library save is not available for DropShip units. This view is read-only.',
    ],
    [
      'a missing store',
      () => {
        mockGetUnitStore.mockReturnValue(undefined);
      },
      'This unit is no longer available to save.',
    ],
  ])('refuses %s without writing', async (_label, arrange, reason) => {
    mockGetUnitStore.mockReturnValue(mechStore());
    arrange();
    await expect(save()).resolves.toEqual({ kind: 'refused', reason });
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockSave).not.toHaveBeenCalled();
  });

  it.each([
    [
      'an API error',
      () => mockCreate.mockResolvedValue({ success: false, error: 'offline' }),
      'Failed to save unit: offline',
    ],
    [
      'a rejection',
      () => mockCreate.mockRejectedValue(new Error('down')),
      'Failed to save unit. Please try again.',
    ],
    [
      'a response with no identity',
      () => mockCreate.mockResolvedValue({ success: true } as never),
      'The library did not return a saved identity. The draft was not marked as a library save.',
    ],
  ])(
    'fails on %s and leaves the store alone',
    async (_label, arrange, message) => {
      const store = mechStore();
      mockGetUnitStore.mockReturnValue(store);
      arrange();
      await expect(save()).resolves.toEqual({ kind: 'failed', message });
      expect(store.getState().librarySave).toBeUndefined();
      expect(renameTab).not.toHaveBeenCalled();
    },
  );

  it('fails before the API when the draft does not serialize', async () => {
    tabState.unitType = UnitType.VEHICLE;
    jest.mocked(getVehicleStore).mockReturnValue(invalidVehicleStore());
    await expect(save()).resolves.toEqual({
      kind: 'failed',
      message: 'Failed to save unit. Please try again.',
    });
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('saves a new entry, patches the store and renames the tab', async () => {
    const store = mechStore();
    mockGetUnitStore.mockReturnValue(store);
    mockCreate.mockResolvedValue({ success: true, id: 'lib-1', version: 1 });
    await expect(save()).resolves.toEqual({
      kind: 'saved',
      stillSaved: expect.any(Function),
      unitName: NAME,
      version: 1,
    });
    expect(store.getState()).toMatchObject({
      chassis: 'New Chassis',
      model: 'NEW-2',
      name: NAME,
      isModified: false,
      librarySave: { id: 'lib-1', version: 1 },
    });
    expect(renameTab).toHaveBeenCalledWith(UNIT_ID, NAME);
  });

  it('re-checks the saved content and the open tab after saving', async () => {
    const store = mechStore();
    mockGetUnitStore.mockReturnValue(store);
    mockCreate.mockResolvedValue({ success: true, id: 'lib-1', version: 1 });
    const outcome = await save();
    if (outcome.kind !== 'saved') throw new Error(`unexpected ${outcome.kind}`);
    expect(outcome.stillSaved()).toBe(true);
    store.setState({
      name: 'Edited After Save',
      lastModifiedAt: Date.now() + 1,
    });
    expect(outcome.stillSaved()).toBe(false);
  });

  it('reports the target closed after saving', async () => {
    mockGetUnitStore.mockReturnValue(mechStore());
    mockCreate.mockResolvedValue({ success: true, id: 'lib-1', version: 1 });
    const outcome = await save();
    if (outcome.kind !== 'saved') throw new Error(`unexpected ${outcome.kind}`);
    tabState.open = false;
    expect(outcome.stillSaved()).toBe(false);
  });

  it('overwrites under the given library id', async () => {
    mockGetUnitStore.mockReturnValue(mechStore());
    mockSave.mockResolvedValue({ success: true, id: 'lib-9', version: 4 });
    await expect(save('lib-9')).resolves.toEqual({
      kind: 'saved',
      stillSaved: expect.any(Function),
      unitName: NAME,
      version: 4,
    });
    expect(mockSave).toHaveBeenCalledWith(
      'lib-9',
      expect.objectContaining({ id: 'lib-9' }),
    );
    expect(mockCreate).not.toHaveBeenCalled();
  });

  describe('overwrite base version', () => {
    const receipt = {
      id: 'lib-9',
      version: 3,
      fingerprint: 'library-fingerprint',
      draftFingerprint: 'draft-fingerprint',
      writerVersion: 7,
    };

    it('sends the receipt version when overwriting the library unit this tab saved', async () => {
      const store = mechStore();
      store.setState({ librarySave: receipt });
      mockGetUnitStore.mockReturnValue(store);
      mockSave.mockResolvedValue({ success: true, id: 'lib-9', version: 4 });
      await expect(save('lib-9')).resolves.toMatchObject({
        kind: 'saved',
        version: 4,
      });
      expect(mockSave).toHaveBeenCalledWith(
        'lib-9',
        expect.objectContaining({ id: 'lib-9' }),
        undefined,
        3,
      );
      expect(store.getState().librarySave).toMatchObject({
        id: 'lib-9',
        version: 4,
      });
    });

    it('sends no base version when overwriting a different library unit', async () => {
      const store = mechStore();
      store.setState({ librarySave: receipt });
      mockGetUnitStore.mockReturnValue(store);
      mockSave.mockResolvedValue({ success: true, id: 'lib-2', version: 8 });
      await save('lib-2');
      expect(mockSave).toHaveBeenCalledWith(
        'lib-2',
        expect.objectContaining({ id: 'lib-2' }),
      );
    });

    it('reports a stale overwrite as a conflict and keeps the draft and receipt', async () => {
      const store = mechStore();
      store.setState({ librarySave: receipt });
      const before = store.getState();
      mockGetUnitStore.mockReturnValue(store);
      mockSave.mockResolvedValue({
        success: false,
        error: 'Unit changed',
        conflict: { currentVersion: 5 },
      });
      const outcome = await save('lib-9');
      expect(outcome).toEqual({
        kind: 'conflict',
        currentVersion: 5,
        message: expect.stringContaining(`"${NAME}"`),
      });
      if (outcome.kind !== 'conflict') throw new Error(outcome.kind);
      expect(outcome.message).toContain('v5');
      expect(outcome.message).toContain('v3');
      expect(outcome.message).toContain('Nothing was overwritten');
      expect(store.getState().librarySave).toBe(receipt);
      expect(store.getState()).toMatchObject({
        chassis: before.chassis,
        model: before.model,
        name: before.name,
        isModified: true,
      });
      expect(renameTab).not.toHaveBeenCalled();
    });
  });

  it('warns when the tab closed during the request', async () => {
    const store = mechStore();
    mockGetUnitStore.mockReturnValue(store);
    mockCreate.mockImplementation(async () => {
      tabState.open = false;
      return { success: true, id: 'lib-1', version: 1 };
    });
    await expect(save()).resolves.toEqual({
      kind: 'saved-with-warning',
      unitName: NAME,
      message: `Unit "${NAME}" saved, but its source tab is no longer open.`,
    });
    expect(store.getState().librarySave).toBeUndefined();
  });

  it('warns and keeps the draft dirty when newer edits arrived', async () => {
    const store = mechStore();
    mockGetUnitStore.mockReturnValue(store);
    mockCreate.mockImplementation(async () => {
      store.setState({ name: 'Newer', lastModifiedAt: Date.now() + 1 });
      return { success: true, id: 'lib-1', version: 1 };
    });
    await expect(save()).resolves.toEqual({
      kind: 'saved-with-warning',
      unitName: NAME,
      message: `Unit "${NAME}" saved, but newer browser draft changes remain.`,
    });
    expect(store.getState()).toMatchObject({
      name: 'Newer',
      isModified: true,
      librarySave: { id: 'lib-1', version: 1 },
    });
    expect(renameTab).not.toHaveBeenCalled();
  });

  it.each(['browser draft', 'tab caption'] as const)(
    'warns when the %s write throws',
    async (failing) => {
      const real = mechStore();
      const store =
        failing === 'browser draft'
          ? {
              getState: () => real.getState(),
              setState: () => {
                throw new Error('QuotaExceededError');
              },
              subscribe: real.subscribe,
            }
          : real;
      mockGetUnitStore.mockReturnValue(store as unknown as typeof real);
      if (failing === 'tab caption') {
        renameTab.mockImplementationOnce(() => {
          throw new Error('tab storage full');
        });
      }
      mockCreate.mockResolvedValue({ success: true, id: 'lib-1', version: 1 });
      await expect(save()).resolves.toEqual({
        kind: 'saved-with-warning',
        unitName: NAME,
        message: `Unit "${NAME}" saved to the library as v1, but the browser draft save failed. Keep this tab open and retry the browser draft.`,
      });
    },
  );
});
