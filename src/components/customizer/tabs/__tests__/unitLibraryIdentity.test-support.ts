import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks, type RequestMethod } from 'node-mocks-http';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

import type { TabInfo } from '@/stores/useTabManagerStore';

import customUnitHandler from '@/pages/api/units/custom/[id]';
import versionHandler from '@/pages/api/units/custom/[id]/versions/[version]';
import customUnitsHandler from '@/pages/api/units/custom/index';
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
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { mapCustomUnitIndexEntry } from '@/services/units/unitIndexMapper';
import { unitNameValidator } from '@/services/units/UnitNameValidator';
import { resetUnitRepository } from '@/services/units/UnitRepository';
import { resetVersionRepository } from '@/services/units/VersionRepository';
import { getUnitStore } from '@/stores/unitStoreRegistry';
import { useTabManagerStore } from '@/stores/useTabManagerStore';

import { saveUnitToLibrary } from '../unitLibrarySave';
import { loadUnitIntoTab } from '../useMultiUnitTabsController.helpers';
import { clearSaveFamilies } from './saveStateFamilies.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/officialEquipmentDiskReader.test-helpers',
  ).readOfficialEquipmentJson,
}));
jest.mock('@/utils/logger', () => ({
  logger: {
    error: jest.fn(),
    warn: jest.fn(),
    info: jest.fn(),
    debug: jest.fn(),
  },
}));

const CHASSIS = 'Identity Probe';
const originalFetch = global.fetch;
const PATTERN =
  /^\/api\/units\/custom(?:\/([^/?]+)(?:\/versions\/([^/?]+))?)?$/;

/** The browser API client reaches the real Next routes; data files come from public/. */
async function routeFetch(input: string, init?: RequestInit) {
  const url = new URL(input, 'http://localhost');
  const match = PATTERN.exec(url.pathname);
  if (!match) {
    const file = join('public', decodeURIComponent(url.pathname));
    if (!existsSync(file))
      return { ok: false, status: 404, statusText: 'Not Found' };
    const body = JSON.parse(readFileSync(file, 'utf8'));
    return { ok: true, status: 200, json: async () => body };
  }
  if (init?.method && init.method !== 'GET') writes.push(init.method);
  const id = match[1] ? decodeURIComponent(match[1]) : undefined;
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: (init?.method ?? 'GET') as RequestMethod,
    query: id ? { id, version: match[2] } : {},
    body: init?.body ? JSON.parse(String(init.body)) : undefined,
  });
  const handler = match[2]
    ? versionHandler
    : id
      ? customUnitHandler
      : customUnitsHandler;
  await handler(req, res);
  const status = res._getStatusCode();
  const body = res._getJSONData();
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: String(status),
    json: async () => body,
  };
}

const getTab = (tabId: string) =>
  useTabManagerStore.getState().tabs.find((tab) => tab.id === tabId);

export const writes: string[] = [];
type IndexEntry = Parameters<typeof loadUnitIntoTab>[0]['unit'];

/** Open through the load dialog's helper; returns the one new tab. */
export async function open(
  unit: IndexEntry,
  source: 'canonical' | 'custom',
): Promise<TabInfo> {
  const before = new Set(useTabManagerStore.getState().tabs.map((t) => t.id));
  const showToast = jest.fn();
  await loadUnitIntoTab({
    unit,
    source,
    createTab: useTabManagerStore.getState().createTab,
    navigateToTab: jest.fn(),
    setIsLoadDialogOpen: jest.fn(),
    setIsLoadingUnit: jest.fn(),
    showToast,
  });
  const tab = useTabManagerStore.getState().tabs.find((t) => !before.has(t.id));
  if (!tab) throw new Error(JSON.stringify(showToast.mock.calls));
  return tab;
}

/** Save as the dialog does: a custom-name conflict supplies the overwrite id. */
export async function save(tabId: string, variant: string) {
  const check = await unitNameValidator.validateUnitName(CHASSIS, variant);
  expect(check.isCanonicalConflict).toBe(false);
  return saveUnitToLibrary({
    tabId,
    chassis: CHASSIS,
    variant,
    overwriteId: check.isCustomConflict ? check.conflictingUnitId : undefined,
    getTab,
    renameTab: useTabManagerStore.getState().renameTab,
  });
}

/** Opens a stock BattleMech through the load dialog's helper. */
export async function openCanonical(
  id: string,
  missing = `Missing catalog design ${id}`,
): Promise<TabInfo> {
  const index = await getCanonicalUnitService().getIndex({
    family: 'battlemechs',
    strict: true,
  });
  const entry = index.find((unit) => unit.id === id);
  if (!entry) throw new Error(missing);
  return open(entry, 'canonical');
}

/** Opens a library design again in a new tab, keeping every cache. */
export async function reopen(libraryId: string): Promise<string> {
  const entry = (await customUnitApiService.list()).find(
    (item) => item.id === libraryId,
  );
  if (!entry) throw new Error('Library entry missing');
  return (await open(mapCustomUnitIndexEntry(entry), 'custom')).id;
}

/** Drop every editor store, tab, draft and repository cache; keep the database. */
export async function coldReopen(customId: string): Promise<TabInfo> {
  clearSaveFamilies();
  useTabManagerStore.setState({ tabs: [], activeTabId: null });
  localStorage.clear();
  resetUnitRepository();
  resetVersionRepository();
  resetCanonicalUnitService();
  const listed = (await customUnitApiService.list()).find(
    (row) => row.id === customId,
  );
  if (!listed) throw new Error(`${customId} missing from the library`);
  return open(mapCustomUnitIndexEntry(listed), 'custom');
}

/** The BattleMech editor store of a tab. */
export function editor(
  tabId: string,
): NonNullable<ReturnType<typeof getUnitStore>> {
  const store = getUnitStore(tabId);
  if (!store) throw new Error(`no editor for ${tabId}`);
  return store;
}

/** A save that must write; anything else fails with the outcome. */
export async function saveOrThrow(tabId: string, variant: string) {
  const outcome = await save(tabId, variant);
  if (outcome.kind !== 'saved') throw new Error(JSON.stringify(outcome));
  return outcome;
}

export async function libraryId(variant: string): Promise<string> {
  const entry = (await customUnitApiService.list()).find(
    (item) => item.variant === variant,
  );
  if (!entry) throw new Error(`Library entry ${variant} missing`);
  return entry.id;
}

export async function recorded(id: string) {
  const record = await customUnitApiService.getById(id);
  if (!record) throw new Error(`Saved design ${id} missing`);
  return record as unknown as Record<string, unknown>;
}

beforeAll(async () => {
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});
beforeEach(() => {
  writes.length = 0;
  resetUnitRepository();
  resetVersionRepository();
  resetSQLiteService();
  getSQLiteService({ path: ':memory:' }).initialize();
  resetCanonicalUnitService();
  global.fetch = jest.fn(routeFetch) as unknown as typeof fetch;
  useTabManagerStore.setState({ tabs: [], activeTabId: null });
});
afterEach(() => {
  global.fetch = originalFetch;
  clearSaveFamilies();
  resetUnitRepository();
  resetVersionRepository();
  resetSQLiteService();
  localStorage.clear();
});
