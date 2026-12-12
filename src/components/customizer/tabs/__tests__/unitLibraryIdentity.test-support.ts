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
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { unitNameValidator } from '@/services/units/UnitNameValidator';
import { resetUnitRepository } from '@/services/units/UnitRepository';
import { resetVersionRepository } from '@/services/units/VersionRepository';
import { useTabManagerStore } from '@/stores/useTabManagerStore';

import { saveUnitToLibrary } from '../unitLibrarySave';
import { loadUnitIntoTab } from '../useMultiUnitTabsController.helpers';
import { clearSaveFamilies } from './saveStateFamilies.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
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
