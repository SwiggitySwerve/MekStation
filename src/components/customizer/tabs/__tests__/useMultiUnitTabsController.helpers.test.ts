import type { IUnitIndexEntry } from '@/services/common/types';

import { unitLoaderService } from '@/services/units/unitLoaderService';
import { createUnitFromFullState } from '@/stores/unitStoreRegistry';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import { TechBase } from '@/types/enums/TechBase';

import { loadUnitIntoTab } from '../useMultiUnitTabsController.helpers';

jest.mock('@/services/units/unitLoaderService', () => ({
  unitLoaderService: { loadUnit: jest.fn() },
}));
jest.mock('@/stores/unitStoreRegistry', () => ({
  createUnitFromFullState: jest.fn(),
  getUnitStore: jest.fn(),
}));
jest.mock('@/utils/logger', () => ({ logger: { error: jest.fn() } }));

async function toastFor(
  errorCode: string,
  source: 'canonical' | 'custom' = 'canonical',
): Promise<string> {
  jest.clearAllMocks();
  jest.mocked(unitLoaderService.loadUnit).mockResolvedValue({
    success: false,
    errorCode,
  } as never);
  const showToast = jest.fn();
  await loadUnitIntoTab({
    unit: {
      id: 'atlas-as7-d',
      chassis: 'Atlas',
      variant: 'AS7-D',
    } as IUnitIndexEntry,
    source,
    createTab: jest.fn(),
    navigateToTab: jest.fn(),
    setIsLoadDialogOpen: jest.fn(),
    setIsLoadingUnit: jest.fn(),
    showToast,
  });
  expect(showToast).toHaveBeenCalledTimes(1);
  expect(showToast).toHaveBeenCalledWith(
    expect.objectContaining({ variant: 'error' }),
  );
  return showToast.mock.calls[0][0].message as string;
}

it.each([
  ['not-found', 'Atlas AS7-D is no longer in the catalog.'],
  ['read-failed', "Couldn't read Atlas AS7-D; try again."],
  [
    'family-not-found',
    'The catalog for this unit family is unavailable right now.',
  ],
] as const)('gives %s its own message', async (errorCode, message) => {
  expect(await toastFor(errorCode)).toBe(message);
});

it('names the user library, not the catalog, when a saved design is gone', async () => {
  expect(await toastFor('not-found', 'custom')).toBe(
    'Atlas AS7-D is no longer in the library.',
  );
});

it('tells not-found, read-failed and family-not-found apart', async () => {
  const messages = [
    await toastFor('not-found'),
    await toastFor('read-failed'),
    await toastFor('family-not-found'),
  ];
  expect(new Set(messages).size).toBe(3);
});

it('keeps the invalid-definition toast', async () => {
  expect(await toastFor('invalid-definition')).toBe(
    'This library entry contains invalid unit data. Choose another entry or correct the saved definition.',
  );
});

it('keeps the generic failure toast for a code it has no message for', async () => {
  expect(await toastFor('session-failed')).toBe(
    'Failed to load Atlas AS7-D. Please try again.',
  );
});

it.each([
  [
    'unknown-family',
    'This library entry uses an unknown unit family. Choose another entry or correct the saved definition.',
  ],
] as const)(
  'explains %s without suggesting a retry',
  async (errorCode, message) => {
    jest.clearAllMocks();
    jest.mocked(unitLoaderService.loadUnit).mockResolvedValue({
      success: false,
      errorCode,
    });
    const params = {
      unit: {
        id: 'atlas-as7-d',
        chassis: 'Atlas',
        variant: 'AS7-D',
      } as IUnitIndexEntry,
      source: 'canonical' as const,
      createTab: jest.fn(),
      navigateToTab: jest.fn(),
      setIsLoadDialogOpen: jest.fn(),
      setIsLoadingUnit: jest.fn(),
      showToast: jest.fn(),
    };
    await loadUnitIntoTab(params);
    expect(params.showToast).toHaveBeenCalledWith({
      variant: 'error',
      message,
    });
    expect(params.setIsLoadDialogOpen).not.toHaveBeenCalledWith(false);
    expect(params.navigateToTab).not.toHaveBeenCalled();
    expect(createUnitFromFullState).not.toHaveBeenCalled();
    expect(params.setIsLoadingUnit).toHaveBeenLastCalledWith(false);
  },
);

it('keeps the load dialog open and reports failure instead of substituting a template', async () => {
  (unitLoaderService.loadUnit as jest.Mock).mockResolvedValue({
    success: false,
    error: 'Catalog entry unavailable',
  });
  const createTab = jest.fn();
  const navigateToTab = jest.fn();
  const setIsLoadDialogOpen = jest.fn();
  const setIsLoadingUnit = jest.fn();
  const showToast = jest.fn();
  await loadUnitIntoTab({
    unit: {
      id: 'atlas-as7-d',
      chassis: 'Atlas',
      variant: 'AS7-D',
      tonnage: 100,
      techBase: TechBase.INNER_SPHERE,
    } as IUnitIndexEntry,
    source: 'canonical',
    createTab,
    navigateToTab,
    setIsLoadDialogOpen,
    setIsLoadingUnit,
    showToast,
  });
  expect(createTab).not.toHaveBeenCalled();
  expect(navigateToTab).not.toHaveBeenCalled();
  expect(setIsLoadDialogOpen).not.toHaveBeenCalledWith(false);
  expect(showToast).toHaveBeenCalledWith(
    expect.objectContaining({
      variant: 'error',
      message: expect.stringMatching(/failed to load/i),
    }),
  );
  expect(setIsLoadingUnit).toHaveBeenLastCalledWith(false);
});

describe('pending source requests', () => {
  beforeEach(() => jest.clearAllMocks());

  it.each(['success', 'failure', 'throw'] as const)(
    'ignores a canceled %s response without affecting the newer request',
    async (outcome) => {
      let resolve!: (value: unknown) => void;
      let reject!: (reason: Error) => void;
      (unitLoaderService.loadUnit as jest.Mock).mockReturnValue(
        new Promise((yes, no) => {
          resolve = yes;
          reject = no;
        }),
      );
      let current = true;
      const params = {
        unit: {
          id: 'atlas-as7-d',
          chassis: 'Atlas',
          variant: 'AS7-D',
        } as IUnitIndexEntry,
        source: 'canonical' as const,
        createTab: jest.fn(),
        navigateToTab: jest.fn(),
        setIsLoadDialogOpen: jest.fn(),
        setIsLoadingUnit: jest.fn(),
        showToast: jest.fn(),
        isCurrent: () => current,
      };
      const pending = loadUnitIntoTab(params);
      current = false;
      if (outcome === 'throw') reject(new Error('offline'));
      else
        resolve(
          outcome === 'success'
            ? {
                success: true,
                state: {
                  id: 'late-editor',
                  name: 'Atlas',
                  tonnage: 100,
                  techBase: TechBase.INNER_SPHERE,
                },
              }
            : { success: false, error: 'offline' },
        );
      await pending;
      expect(createUnitFromFullState).not.toHaveBeenCalled();
      expect(params.navigateToTab).not.toHaveBeenCalled();
      expect(params.setIsLoadDialogOpen).not.toHaveBeenCalled();
      expect(params.showToast).not.toHaveBeenCalled();
      expect(params.setIsLoadingUnit.mock.calls).toEqual([[true]]);
    },
  );
});

it.each(['canonical', 'custom'] as const)(
  'UL-10 forwards family for %s and preserves the failed dialog',
  async (source) => {
    jest.clearAllMocks();
    const loadUnit = jest.mocked(unitLoaderService.loadUnit);
    loadUnit.mockResolvedValue({
      success: false,
      errorCode: 'unsupported-store-family',
    });
    const params = {
      unit: {
        id: 'tomahawk-c',
        family: 'aerospace',
        chassis: 'Tomahawk',
        variant: 'C',
      } as IUnitIndexEntry,
      source,
      createTab: jest.fn(),
      navigateToTab: jest.fn(),
      setIsLoadDialogOpen: jest.fn(),
      setIsLoadingUnit: jest.fn(),
      showToast: jest.fn(),
    };
    await loadUnitIntoTab(params);
    expect(unitLoaderService.loadUnit).toHaveBeenCalledWith(
      'tomahawk-c',
      source,
      'aerospace',
    );
    expect(params.showToast).toHaveBeenCalledWith(
      expect.objectContaining({
        variant: 'error',
        message: expect.stringMatching(/cannot be opened/i),
      }),
    );
    expect(params.setIsLoadDialogOpen).not.toHaveBeenCalledWith(false);
    expect(createUnitFromFullState).not.toHaveBeenCalled();
  },
);

describe('a unit opened from another page', () => {
  const unit = {
    id: 'atlas-as7-d',
    chassis: 'Atlas',
    variant: 'AS7-D',
    tonnage: 100,
    techBase: TechBase.INNER_SPHERE,
    unitType: 'BattleMech',
  } as IUnitIndexEntry;
  const saved = {
    id: '00000000-0000-4000-8000-000000000001',
    name: 'Saved',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
    unitType: 'BattleMech',
  };
  const open = async () => {
    jest.mocked(unitLoaderService.loadUnit).mockResolvedValue({
      success: true,
      state: { ...unit, id: 'new-tab', name: 'Atlas AS7-D' },
    } as never);
    await loadUnitIntoTab({
      unit,
      source: 'canonical',
      createTab: jest.fn(),
      navigateToTab: jest.fn(),
      setIsLoadDialogOpen: jest.fn(),
      setIsLoadingUnit: jest.fn(),
      showToast: jest.fn(),
    });
  };

  afterEach(() => {
    localStorage.clear();
    Reflect.deleteProperty(window, 'electronAPI');
  });

  it('keeps the tabs saved by an earlier session', async () => {
    useTabManagerStore.setState({ tabs: [], isLoading: true });
    localStorage.setItem(
      'megamek-tab-manager',
      JSON.stringify({
        state: { tabs: [saved], activeTabId: null },
        version: 0,
      }),
    );

    await open();

    expect(useTabManagerStore.getState().tabs.map((tab) => tab.id)).toEqual([
      saved.id,
      'new-tab',
    ]);
  });

  it('joins the Open Recent list of the desktop app', async () => {
    const addRecentFile = jest.fn();
    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      value: { addRecentFile },
    });

    await open();

    expect(addRecentFile).toHaveBeenCalledWith({
      id: 'canonical:battlemechs:atlas-as7-d',
      name: 'Atlas',
      variant: 'AS7-D',
      path: 'new-tab',
      tonnage: 100,
      unitType: 'BattleMech',
    });
  });
});
