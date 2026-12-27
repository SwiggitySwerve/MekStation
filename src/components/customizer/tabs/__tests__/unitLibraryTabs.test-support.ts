/**
 * The custom unit library behind the save suites' fetch: a real repository on
 * an in-memory database, the public catalog files, and opening a unit in a tab.
 */
import { cleanup } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';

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
import { UnitRepository } from '@/services/units/UnitRepository';
import { clearAllStores, getUnitStore } from '@/stores/unitStoreRegistry';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import { UnitContract } from '@/types/contracts';
import { ICreateUnitRequest } from '@/types/persistence/UnitPersistence';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

function response(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: String(status),
    json: async () => JSON.parse(JSON.stringify(body)),
  } as Response;
}

/**
 * Register one suite's library around its tests. `overwrite` also serves the
 * update request; `reset` runs first before each test.
 */
export function registerUnitLibrary({
  overwrite = false,
  reset,
}: { overwrite?: boolean; reset?: () => void } = {}) {
  const originalFetch = global.fetch;
  const library = {} as {
    repository: UnitRepository;
    /** The id of the last unit created through the fetch. */
    savedId: string | undefined;
  };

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
        const result = library.repository.create(request);
        if (result.success) library.savedId = result.data.id;
        return response(result, result.success ? 201 : 400);
      }
      return response({ units: library.repository.list() });
    }
    const custom = /^\/api\/units\/custom\/([^/]+)$/.exec(pathname);
    if (custom) {
      if (overwrite && options.method === 'PUT') {
        const request = JSON.parse(String(options.body));
        UnitContract.parse(request.data);
        const result = library.repository.update(custom[1], request);
        return response(result, result.success ? 200 : 400);
      }
      const record = library.repository.getById(custom[1]);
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

  beforeAll(async () => {
    global.fetch = transport;
    await getEquipmentLookupService().initialize();
    await getEquipmentRegistry().initialize();
    expect(getEquipmentLookupService().getDataSource()).toBe('json');
    expect(getEquipmentRegistry().isReady()).toBe(true);
  });
  beforeEach(() => {
    reset?.();
    getSQLiteService({ path: ':memory:' }).initialize();
    library.repository = new UnitRepository();
    library.savedId = undefined;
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

  return library;
}

/** Open the `canonicalId` BattleMech under `id` in a new tab; its store. */
export async function open(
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
