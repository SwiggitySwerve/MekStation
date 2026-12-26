/**
 * What closing a unit does to its draft in the browser, for every kind of unit.
 * A changed one loses it only by "No", an unchanged one only when the same
 * design opens again without it, and none while another window has it open.
 */
import type { StoreApi } from 'zustand';

import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { holdOpenDrafts } from '@/components/customizer/shared/draftDiscard';
import { getLibrarySaveEditor } from '@/components/customizer/tabs/MultiUnitTabsUnitState';
import { unitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import {
  createAndRegisterAerospace,
  getAerospaceStore,
} from '@/stores/aerospaceStoreRegistry';
import {
  createAndRegisterBattleArmor,
  getBattleArmorStore,
} from '@/stores/battleArmorStoreRegistry';
import {
  createAndRegisterInfantry,
  getInfantryStore,
} from '@/stores/infantryStoreRegistry';
import {
  createAndRegisterProtoMech,
  getProtoMechStore,
} from '@/stores/protoMechStoreRegistry';
import {
  createAndRegisterUnit,
  getUnitStore,
} from '@/stores/unitStoreRegistry';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import { useUIBehaviorStore } from '@/stores/useUIBehaviorStore';
import {
  createAndRegisterVehicle,
  getVehicleStore,
} from '@/stores/vehicleStoreRegistry';
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { MultiUnitTabs } from '../MultiUnitTabs';

const router = { push: jest.fn(), query: {} };
jest.mock('next/router', () => ({ useRouter: () => router }));
jest.mock('next/dynamic', () => ({
  __esModule: true,
  default: () => () => null,
}));
jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: jest.fn() }),
}));
jest.mock('@/hooks/useUnitValidation', () => ({
  useUnitValidation: () => ({ isValid: true }),
}));
jest.mock('@/components/customizer/dialogs/SaveUnitDialog', () => ({
  SaveUnitDialog: () => null,
}));
jest.mock('@/components/customizer/dialogs/UnitLoadDialog', () => ({
  UnitLoadDialog: () => null,
}));
jest.mock('../NewTabModal', () => ({ NewTabModal: () => null }));
jest.mock('../SavedHistoryDialog', () => ({ SavedHistoryDialog: () => null }));

/** The browser's lock manager, shared and exclusive, without a queue. */
const holders = new Map<string, number>();
const locks = {
  request: async (
    name: string,
    options: { mode?: 'shared'; ifAvailable?: boolean },
    run: (lock: object | null) => unknown,
  ): Promise<unknown> => {
    const count = holders.get(name) ?? 0;
    if (options.mode !== 'shared') return run(count === 0 ? {} : null);
    holders.set(name, count + 1);
    try {
      return await run({});
    } finally {
      holders.set(name, (holders.get(name) ?? 1) - 1);
    }
  },
};
function setLocks(value: typeof locks | undefined): void {
  Object.defineProperty(navigator, 'locks', { configurable: true, value });
}

const options = { name: 'Changed', techBase: TechBase.INNER_SPHERE };
const FAMILIES: ReadonlyArray<
  readonly [
    UnitType,
    string,
    () => { getState(): { id: string } },
    (id: string) => unknown,
  ]
> = [
  [
    UnitType.BATTLEMECH,
    'megamek-unit',
    () => createAndRegisterUnit({ ...options, tonnage: 50 }),
    getUnitStore,
  ],
  [
    UnitType.VEHICLE,
    'megamek-vehicle',
    () => createAndRegisterVehicle({ ...options, tonnage: 50 }),
    getVehicleStore,
  ],
  [
    UnitType.AEROSPACE,
    'megamek-aerospace',
    () => createAndRegisterAerospace({ ...options, tonnage: 50 }),
    getAerospaceStore,
  ],
  [
    UnitType.BATTLE_ARMOR,
    'megamek-battlearmor',
    () => createAndRegisterBattleArmor(options),
    getBattleArmorStore,
  ],
  [
    UnitType.INFANTRY,
    'megamek-infantry',
    () => createAndRegisterInfantry(options),
    getInfantryStore,
  ],
  [
    UnitType.PROTOMECH,
    'megamek-protomech',
    () => createAndRegisterProtoMech({ ...options, tonnage: 5 }),
    getProtoMechStore,
  ],
];

interface OpenUnit {
  id: string;
  isModified: boolean;
  chassis: string;
  librarySave?: { id: string; version: number; fingerprint: string };
}

/** Open a changed unit in a tab; its draft is in the browser afterwards. */
function open([unitType, prefix, create]: (typeof FAMILIES)[number]) {
  const store = create() as StoreApi<OpenUnit>;
  store.setState({ isModified: true });
  const { id } = store.getState();
  act(() =>
    useTabManagerStore.getState().addTab({ id, name: 'Changed', unitType }),
  );
  const key = `${prefix}-${id}`;
  expect(localStorage.getItem(key)).not.toBeNull();
  render(
    <MultiUnitTabs>
      <div>Editor</div>
    </MultiUnitTabs>,
  );
  return { id, key, store };
}

async function closeWith(answer: 'Yes' | 'No' | 'Cancel'): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: /^Close / }));
  const dialog = screen.getByRole('dialog', {
    name: 'Save Unit Before Proceeding?',
  });
  await act(async () => {
    fireEvent.click(within(dialog).getByRole('button', { name: answer }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** Leave the open unit as it is after a save to the library. */
function save(store: StoreApi<OpenUnit>): void {
  store.setState({
    isModified: false,
    librarySave: { id: 'saved', version: 1, fingerprint: '' },
  });
}

type Persisted = StoreApi<OpenUnit> & {
  persist: { rehydrate(): Promise<void> | void };
};
type Loaded = Awaited<ReturnType<typeof unitLoaderService.loadUnit>>;

/** The library opens what the store holds now, with these differences. */
function libraryOpens(store: StoreApi<OpenUnit>, other: object = {}) {
  const state = { ...store.getState(), id: 'opened-anew', ...other };
  const editor = getLibrarySaveEditor(state as never);
  return jest
    .spyOn(unitLoaderService, 'loadUnit')
    .mockResolvedValue(
      (editor.store === 'battlemech'
        ? { success: true, state: editor.state }
        : { success: true, familyState: editor }) as Loaded,
    );
}

/** Close the tab of an unchanged unit: nothing is asked. */
async function closeUnchanged(): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /^Close / }));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  expect(screen.queryByRole('dialog')).toBeNull();
}

const openTabs = () => useTabManagerStore.getState().tabs.length;

beforeEach(() => {
  setLocks(locks);
  localStorage.clear();
  useUIBehaviorStore.getState().resetToDefaults();
  useTabManagerStore.setState({
    tabs: [],
    activeTabId: null,
    isLoading: false,
  });
  holdOpenDrafts();
});
afterEach(() => {
  setLocks(undefined);
  jest.restoreAllMocks();
});

it.each(FAMILIES)(
  'deletes the draft of a %s closed with No, and a late edit does not bring it back',
  async (...family) => {
    const { id, key, store } = open(family);
    // As after a reload of the page.
    await act(async () => (store as Persisted).persist.rehydrate());

    await closeWith('No');

    expect(openTabs()).toBe(0);
    expect(localStorage.getItem(key)).toBeNull();
    expect(family[3](id)).toBeUndefined();
    store.setState({ isModified: false });
    expect(localStorage.getItem(key)).toBeNull();
  },
);

it.each(['Cancel', 'Yes'] as const)(
  'keeps the tab and the draft after %s',
  async (answer) => {
    const { key } = open(FAMILIES[0]);
    const draft = localStorage.getItem(key);

    await closeWith(answer);

    expect(openTabs()).toBe(1);
    expect(localStorage.getItem(key)).toBe(draft);
  },
);

it('keeps a draft that another window has open', async () => {
  const { id, key } = open(FAMILIES[0]);
  const name = [...holders.keys()].find((held) => held.endsWith(id));
  if (!name) throw new Error('This window holds no lock');
  holders.set(name, 2);

  await closeWith('No');

  expect(openTabs()).toBe(0);
  expect(holders.get(name)).toBe(1);
  expect(localStorage.getItem(key)).not.toBeNull();
});

it('keeps the changes another window left in it, though this one gives up its own', async () => {
  const { key, store } = open(FAMILIES[0]);
  const theirs = localStorage.getItem(key)!.replace('Changed', 'Theirs');
  localStorage.setItem(key, theirs);

  await closeWith('No');

  expect(openTabs()).toBe(0);
  expect(localStorage.getItem(key)).toBe(theirs);
  // Nothing of this window's unit is written over them later.
  store.setState({ chassis: 'Late' });
  expect(localStorage.getItem(key)).toBe(theirs);
});

it('keeps the draft where the browser cannot tell what other windows have open', async () => {
  setLocks(undefined);
  const { key } = open(FAMILIES[0]);

  await closeWith('No');

  expect(openTabs()).toBe(0);
  expect(localStorage.getItem(key)).not.toBeNull();
});

it('keeps the draft when the question is switched off', async () => {
  useUIBehaviorStore.getState().setConfirmOnClose(false);
  const { key } = open(FAMILIES[0]);

  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /^Close / }));
  });

  expect(openTabs()).toBe(0);
  expect(localStorage.getItem(key)).not.toBeNull();
});

describe('a unit without unsaved changes', () => {
  it.each(FAMILIES)(
    'loses its draft when a %s is closed, and nothing else',
    async (...family) => {
      const { id, key, store } = open(family);
      save(store);
      // As after a reload of the page.
      await act(async () => (store as Persisted).persist.rehydrate());
      const load = libraryOpens(store);
      localStorage.setItem(`${key}-2`, 'another unit');

      await closeUnchanged();

      expect(load).toHaveBeenCalledWith('saved', 'custom', expect.any(String));
      expect(openTabs()).toBe(0);
      expect(localStorage.getItem(key)).toBeNull();
      expect(localStorage.getItem(`${key}-2`)).toBe('another unit');
      expect(family[3](id)).toBeUndefined();
      store.setState({ chassis: 'Late' });
      expect(localStorage.getItem(key)).toBeNull();
    },
  );

  it('keeps it when no original is known, as after an import', async () => {
    const { key, store } = open(FAMILIES[0]);
    const load = libraryOpens(store);
    store.setState({ isModified: false });
    await closeUnchanged();
    expect(load).not.toHaveBeenCalled();
    expect(localStorage.getItem(key)).not.toBeNull();
  });

  it('keeps it when the saved design is another one', async () => {
    const { key, store } = open(FAMILIES[0]);
    save(store);
    libraryOpens(store, { chassis: 'Another' });
    await closeUnchanged();
    expect(localStorage.getItem(key)).not.toBeNull();
  });

  it.each<[string, () => Promise<Loaded>]>([
    ['is gone', async () => ({ success: false, errorCode: 'not-found' })],
    ['cannot be read', () => Promise.reject(new Error('offline'))],
  ])('keeps it when the saved design %s', async (_what, load) => {
    const { key, store } = open(FAMILIES[0]);
    save(store);
    jest.spyOn(unitLoaderService, 'loadUnit').mockImplementation(load);
    await closeUnchanged();
    expect(openTabs()).toBe(0);
    expect(localStorage.getItem(key)).not.toBeNull();
  });

  it('keeps it when another window saved a draft of its own meanwhile', async () => {
    const { key, store } = open(FAMILIES[0]);
    save(store);
    const opened = { success: true, state: store.getState() } as never;
    const theirs = localStorage.getItem(key)!.replace('Changed', 'Theirs');
    jest.spyOn(unitLoaderService, 'loadUnit').mockImplementation(async () => {
      localStorage.setItem(key, theirs);
      return opened;
    });
    await closeUnchanged();
    expect(localStorage.getItem(key)).toBe(theirs);
  });

  it('keeps it while another window has the unit open', async () => {
    const { id, key, store } = open(FAMILIES[0]);
    save(store);
    libraryOpens(store);
    const name = [...holders.keys()].find((held) => held.endsWith(id))!;
    holders.set(name, 2);
    await closeUnchanged();
    expect(localStorage.getItem(key)).not.toBeNull();
  });

  it('keeps changes another window left in it', async () => {
    const { key, store } = open(FAMILIES[0]);
    save(store);
    libraryOpens(store);
    const theirs = localStorage
      .getItem(key)!
      .replace('"isModified":false', '"isModified":true');
    localStorage.setItem(key, theirs);
    await closeUnchanged();
    expect(localStorage.getItem(key)).toBe(theirs);
  });

  it('keeps another design that another window saved and left in it', async () => {
    const { key, store } = open(FAMILIES[0]);
    save(store);
    libraryOpens(store);
    const draft = JSON.parse(localStorage.getItem(key)!);
    draft.state.chassis = 'Theirs';
    draft.state.librarySave.id = 'deleted since';
    const theirs = JSON.stringify(draft);
    localStorage.setItem(key, theirs);
    await closeUnchanged();
    expect(openTabs()).toBe(0);
    expect(localStorage.getItem(key)).toBe(theirs);
  });

  it('keeps it when the unit is open again by then', async () => {
    const { id, key, store } = open(FAMILIES[0]);
    save(store);
    let answer = (_loaded: Loaded): void => undefined;
    const opened = { success: true, state: store.getState() } as never;
    jest
      .spyOn(unitLoaderService, 'loadUnit')
      .mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await closeUnchanged();
    act(() =>
      useTabManagerStore
        .getState()
        .addTab({ id, name: 'Again', unitType: UnitType.BATTLEMECH }),
    );
    await act(async () => answer(opened));
    expect(localStorage.getItem(key)).not.toBeNull();
    expect(getUnitStore(id)).toBe(store);
  });
});

it('keeps the draft of a unit with unsaved changes, even if the library has the same', async () => {
  useUIBehaviorStore.getState().setConfirmOnClose(false);
  const { key, store } = open(FAMILIES[0]);
  save(store);
  store.setState({ isModified: true });
  const draft = localStorage.getItem(key);
  const load = libraryOpens(store);

  await closeUnchanged();

  expect(openTabs()).toBe(0);
  expect(load).not.toHaveBeenCalled();
  expect(localStorage.getItem(key)).toBe(draft);
});
