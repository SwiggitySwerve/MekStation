import { act, cleanup, renderHook } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';

import { useDialogHandlers } from '@/components/customizer/tabs/useMultiUnitTabsController.dialogs';
import { loadUnitIntoTab } from '@/components/customizer/tabs/useMultiUnitTabsController.helpers';
import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getCanonicalUnitService,
  resetCanonicalUnitService,
} from '@/services/units/CanonicalUnitService';
import {
  parseUnit,
  unitLoaderService,
} from '@/services/units/unitLoaderService';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { UnitRepository } from '@/services/units/UnitRepository';
import { clearAllStores, getUnitStore } from '@/stores/unitStoreRegistry';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import { UnitContract } from '@/types/contracts';
import { EquipmentCategory } from '@/types/equipment';
import { createMountedEquipment } from '@/types/equipment/MountedEquipment';
import { ICreateUnitRequest } from '@/types/persistence/UnitPersistence';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { UnitState } from '@/unit-editor/unitState';
import { isFrameSlotId } from '@/utils/equipment/frameSlots';

jest.mock('@/components/shared/Toast', () => ({
  useToast: () => ({ showToast: jest.fn() }),
}));

const originalFetch = global.fetch;
let repository: UnitRepository;
let savedId: string | undefined;

function response(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: String(status),
    json: async () => JSON.parse(JSON.stringify(body)),
  } as Response;
}

async function transport(
  input: RequestInfo | URL,
  options: RequestInit = {},
): Promise<Response> {
  const pathname = decodeURIComponent(
    new URL(String(input), 'http://localhost').pathname,
  );
  if (pathname === '/api/units/custom') {
    if (options.method === 'POST') {
      const request = JSON.parse(String(options.body)) as ICreateUnitRequest;
      UnitContract.parse(request.data);
      const result = repository.create(request);
      if (result.success) savedId = result.data.id;
      return response(result, result.success ? 201 : 400);
    }
    return response({ units: repository.list() });
  }
  const custom = /^\/api\/units\/custom\/([^/]+)$/.exec(pathname);
  if (custom) {
    const record = repository.getById(custom[1]);
    return record
      ? response({ ...record, parsedData: JSON.parse(record.data) })
      : response({}, 404);
  }
  const publicRoot = resolve('public');
  const file = resolve(publicRoot, pathname.slice(1));
  if (!file.startsWith(publicRoot + sep))
    throw new Error('Outside fixture root');
  return response(JSON.parse(readFileSync(file, 'utf8')));
}

async function open(
  id: string,
  source: 'canonical' | 'custom',
  canonicalId = id,
) {
  const entry = (
    await getCanonicalUnitService().getIndex({
      family: 'battlemechs',
      strict: true,
    })
  ).find((unit) => unit.id === canonicalId);
  if (!entry) throw new Error(`Missing fixture ${id}`);
  let tabId: string | undefined;
  const showToast = jest.fn();
  await loadUnitIntoTab({
    unit: {
      ...entry,
      id,
      unitType: UnitType.BATTLEMECH,
    },
    source,
    createTab: () => {
      throw new Error('Unexpected template fallback');
    },
    navigateToTab: (opened) => {
      tabId = opened;
    },
    setIsLoadDialogOpen: jest.fn(),
    setIsLoadingUnit: jest.fn(),
    showToast,
  });
  const store = tabId ? getUnitStore(tabId) : undefined;
  if (!store)
    throw new Error(`Open failed: ${JSON.stringify(showToast.mock.calls)}`);
  return store;
}

beforeAll(async () => {
  global.fetch = transport;
  await getEquipmentLookupService().initialize();
  await getEquipmentRegistry().initialize();
  expect(getEquipmentLookupService().getDataSource()).toBe('json');
  expect(getEquipmentRegistry().isReady()).toBe(true);
});
beforeEach(() => {
  getSQLiteService({ path: ':memory:' }).initialize();
  repository = new UnitRepository();
  savedId = undefined;
});
afterEach(() => {
  cleanup();
  clearAllStores(true);
  localStorage.clear();
  useTabManagerStore.setState({ tabs: [], activeTabId: null });
  resetCanonicalUnitService();
  resetSQLiteService();
});
afterAll(() => {
  global.fetch = originalFetch;
});

function mountFacts(state: UnitState) {
  return state.equipment
    .map((item) =>
      JSON.stringify([
        item.equipmentId,
        item.techBase,
        item.category,
        item.location ?? null,
        item.isRearMounted,
        item.slots ?? null,
        item.splitSlots ?? null,
        item.name,
        item.weight,
        item.criticalSlots,
        item.heat,
      ]),
    )
    .sort();
}

async function roundTrip(id: string, legacy: boolean, unallocated = false) {
  const store = await open(id, 'canonical');
  if (unallocated) {
    const lookup = getEquipmentLookupService();
    const mounts = [false, true].map((isAmmo, index) => {
      const definition = lookup.getMountedById('mrm-20', isAmmo);
      if (!definition) throw new Error('Missing shared-ID MRM fixture');
      return createMountedEquipment(definition, `mount-${index}`);
    });
    store.setState({ equipment: mounts, bvContext: undefined });
  }
  const loaded = store.getState();
  const expected = mountFacts(loaded);
  // A placed Endo Steel or Ferro-Fibrous slot is saved as its cell alone.
  const listed = loaded.equipment.filter(
    (item) => !isFrameSlotId(item.equipmentId),
  );
  const hook = renderHook(() =>
    useDialogHandlers(jest.fn(), jest.fn(), (tabId) =>
      useTabManagerStore.getState().tabs.find((tab) => tab.id === tabId),
    ),
  );
  act(() => hook.result.current.openSaveDialog(loaded.id));
  expect(hook.result.current.saveDialog.isOpen).toBe(true);
  await act(async () => {
    await hook.result.current.handleSaveDialogSave(
      loaded.chassis,
      `category-${id}`,
    );
  });
  hook.unmount();
  if (!savedId) throw new Error('The dialog did not save a unit');
  let record = repository.getById(savedId);
  if (!record) throw new Error('Missing saved SQLite record');
  let definition = UnitContract.parse(JSON.parse(record.data));
  if (!isDefinitionForFamily('battlemechs', definition))
    throw new Error('Expected a mech');
  if (legacy) {
    const legacyDefinition = {
      ...definition,
      equipment: definition.equipment.map((item) => {
        const copy = { ...item };
        delete copy.isAmmo;
        return copy;
      }),
    };
    const created = repository.create({
      chassis: record.chassis,
      variant: `${record.variant}-legacy`,
      data: legacyDefinition,
    });
    if (!created.success) throw new Error(created.error.message);
    savedId = created.data.id;
    record = repository.getById(savedId);
    if (!record) throw new Error('Missing legacy SQLite record');
    definition = UnitContract.parse(JSON.parse(record.data));
    if (!isDefinitionForFamily('battlemechs', definition))
      throw new Error('Expected legacy mech');
    expect(
      definition.equipment.every((item) => item.isAmmo === undefined),
    ).toBe(true);
  } else {
    const savedEquipment = definition.equipment;
    listed.forEach((item, index) => {
      if (savedEquipment[index].isAmmo !== undefined)
        expect(savedEquipment[index].isAmmo).toBe(
          item.category === EquipmentCategory.AMMUNITION,
        );
    });
    if (unallocated)
      expect(savedEquipment.map((item) => item.isAmmo)).toEqual([
        undefined,
        true,
      ]);
  }
  expect(definition.equipment.map((item) => item.id).sort()).toEqual(
    listed.map((item) => item.equipmentId).sort(),
  );
  const savedState = unitLoaderService.mapToUnitState(
    parseUnit(definition),
    false,
  );
  expect(mountFacts(savedState)).toEqual(expected);
  expect(mountFacts(store.getState())).toEqual(expected);
  clearAllStores(true);
  useTabManagerStore.setState({ tabs: [], activeTabId: null });
  const reopened = (await open(savedId, 'custom', id)).getState();
  expect(mountFacts(reopened)).toEqual(expected);
}

it.each([
  'shadow-hawk-c',
  'alpha-wolf-a',
  'o-bakemono-obk-m11',
  'daishi-b',
  'highlander-hgn-732-colleen',
])(
  'preserves %s mount identity/category/placement through SQLite',
  async (id) => {
    await roundTrip(id, false);
  },
);

it.each([
  'shadow-hawk-c',
  'o-bakemono-obk-m11',
  'daishi-b',
  'highlander-hgn-732-colleen',
])('recovers absent legacy markers from %s saved placements', async (id) => {
  await roundTrip(id, true);
});

it('distinguishes unallocated shared-ID ammo and weapon through SQLite without a source grid', async () => {
  await roundTrip('warhammer-whm-6r', false, true);
});
