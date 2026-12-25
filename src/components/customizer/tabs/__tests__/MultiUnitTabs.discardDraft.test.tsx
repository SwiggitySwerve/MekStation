/**
 * What closing a changed unit does to its draft in the browser: only "No"
 * deletes it, for every kind of unit, and never while another window has the
 * unit open.
 */
import type { StoreApi } from 'zustand';

import { act, fireEvent, render, screen, within } from '@testing-library/react';

import { holdOpenDrafts } from '@/components/customizer/shared/draftDiscard';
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

/** Open a changed unit in a tab; its draft is in the browser afterwards. */
function open([unitType, prefix, create]: (typeof FAMILIES)[number]) {
  const store = create() as StoreApi<{ id: string; isModified: boolean }>;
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
afterEach(() => setLocks(undefined));

it.each(FAMILIES)(
  'deletes the draft of a %s closed with No, and a late edit does not bring it back',
  async (...family) => {
    const { id, key, store } = open(family);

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
