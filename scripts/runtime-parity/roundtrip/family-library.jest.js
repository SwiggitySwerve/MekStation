// Opt-in catalog proof. Load the test support before the editor to install
// the API transport and file-reader mocks. The handlers and SQLite are real.
import '@/components/customizer/tabs/__tests__/unitLibraryIdentity.test-support';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { clearSaveFamilies } from '@/components/customizer/tabs/__tests__/saveStateFamilies.test-support';
import {
  open,
  save,
  writes,
} from '@/components/customizer/tabs/__tests__/unitLibraryIdentity.test-support';
import {
  getLibrarySaveEditor,
  getLibrarySaveStore,
} from '@/components/customizer/tabs/MultiUnitTabsUnitState';
import { serializeCustomLibraryState } from '@/components/customizer/tabs/unitLibrarySave';
import { buildActiveUnitExportData } from '@/components/customizer/tabs/useMultiUnitTabsController.helpers';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { customUnitApiService as api } from '@/services/units/CustomUnitApiService';
import { mapCustomUnitIndexEntry } from '@/services/units/unitIndexMapper';
import { getCapitalShipView } from '@/services/units/unitLoaderService/capitalShipViewRegistry';
import { resetUnitRepository } from '@/services/units/UnitRepository';
import { resetVersionRepository } from '@/services/units/VersionRepository';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import { getEditorLibraryFingerprint } from '@/unit-editor/unitSaveStateAdapters';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
function clean() {
  clearSaveFamilies();
  useTabManagerStore.setState({ tabs: [], activeTabId: null });
  localStorage.clear();
  resetUnitRepository();
  resetVersionRepository();
}
function readbv(unit) {
  try {
    return calculateUnitBV(unit);
  } catch (e) {
    return String(e.message).slice(0, 160);
  }
}
function compare(a, b) {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(
    (k) => !isDeepStrictEqual(a[k], b[k]),
  );
}
function observe(tab) {
  const store = getLibrarySaveStore(tab.id, tab.unitType);
  if (!store) return;
  const state = store.getState();
  const doc = serializeCustomLibraryState(state, {
    id: 'check-1',
    chassis: 'Probe',
    variant: 'A',
  });
  const view = JSON.parse(
    getEditorLibraryFingerprint(getLibrarySaveEditor(state)),
  );
  // A library copy has a new chassis and variant. Only these display names
  // differ intentionally. Retain all installation, condition and placement fields.
  for (const data of [
    view,
    view.vehicleEditor,
    view.smallUnitEditor,
    view.aerospaceEditor,
  ])
    if (data) {
      delete data.name;
      delete data.model;
      delete data.chassis;
      delete data.variant;
    }
  return { view, bv: readbv(doc) };
}
const catalog = process.env.FAMILY_CATALOG_DIR;
const out = process.env.FAMILY_LIBRARY_ROWS;
if (!catalog || !out)
  throw new Error(
    'Set FAMILY_CATALOG_DIR and FAMILY_LIBRARY_ROWS (see README.md)',
  );
const bytes = fs.readFileSync(join(catalog, 'rows.ndjson'));
const receipt = JSON.parse(
  fs.readFileSync(join(catalog, 'summary.json'), 'utf8'),
);
expect(createHash('sha256').update(bytes).digest('hex')).toBe(
  receipt.rowsSha256,
);
const refs = bytes
  .toString('utf8')
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line));
expect(refs.length).toBe(receipt.count);
fs.writeFileSync(out, '', { flag: 'wx' });
const index = new Map(refs.map((r) => [r.family + ':' + r.unitId, r.expected]));
expect(index.size).toBe(refs.length);
for (const family of [
  'vehicles',
  'aerospace',
  'capital',
  'battlearmor',
  'infantry',
  'protomechs',
]) {
  it(family, async () => {
    const service = getCanonicalUnitService();
    const entries = await service.getIndex({ family, strict: true });
    expect(entries.length).toBe(refs.filter((r) => r.family === family).length);
    expect(entries.length).toBeGreaterThan(0);
    expect(new Set(entries.map((entry) => entry.id)).size).toBe(entries.length);
    const failures = [];
    for (const entry of entries) {
      const id = entry.id;
      const r = { family, id, expected: index.get(family + ':' + id) };
      expect(typeof r.expected).toBe('number');
      try {
        clean();
        resetSQLiteService();
        getSQLiteService({ path: ':memory:' }).initialize();
        writes.length = 0;
        jest.clearAllMocks();
        const raw = await service.getById(id, { family, strict: true });
        r.raw = readbv(raw);
        r.type = raw.unitType;
        const tab = await open(entry, 'canonical');
        const a = observe(tab);
        const exported = buildActiveUnitExportData(tab.id);
        r.exportMatches =
          exported !== null &&
          exported.id === tab.id &&
          exported.data ===
            getLibrarySaveStore(tab.id, tab.unitType)?.getState();
        if (family === 'capital') {
          const view = getCapitalShipView(tab.id);
          if (
            !view ||
            view.sourceId !== id ||
            view.unitType !== tab.unitType ||
            !Object.isFrozen(view) ||
            a ||
            exported !== null
          ) {
            throw new Error(
              'Expected a frozen read-only view of this capital design',
            );
          }
          r.scope = view.bv.scope;
          r.before = view.bv.total;
          r.constructionErrors = view.constructionErrors;
        } else {
          r.before = a?.bv;
        }
        const result = await save(tab.id, family);
        r.saved = result.kind;
        r.writes = writes.length;
        if (family === 'capital') {
          useTabManagerStore.getState().closeTab(tab.id);
          r.released = getCapitalShipView(tab.id) === undefined;
        }
        if (result.kind !== 'saved') {
          r.reason = result.reason || result.message;
          continue;
        }
        clean();
        const [listed] = await api.list();
        const v1 = await api.getById(listed.id);
        r.stored = readbv(v1);
        const reopened = await open(mapCustomUnitIndexEntry(listed), 'custom');
        const b = observe(reopened);
        r.after = b.bv;
        r.changed = compare(a.view, b.view);
      } catch (e) {
        r.error = String(e.stack || e).slice(0, 480);
      } finally {
        fs.appendFileSync(out, JSON.stringify(r) + '\n');
        const ok =
          family === 'capital'
            ? r.scope === 'complete' &&
              r.before === r.expected &&
              Array.isArray(r.constructionErrors) &&
              r.released === true &&
              r.saved === 'refused' &&
              r.writes === 0 &&
              r.reason?.includes('read-only')
            : r.exportMatches &&
              r.saved === 'saved' &&
              r.writes === 1 &&
              r.before === r.expected &&
              r.stored === r.expected &&
              r.after === r.expected &&
              r.changed?.length === 0;
        if (!ok || r.error || r.raw !== r.expected) failures.push(r);
      }
    }
    expect(failures).toEqual([]);
  }, 1800000);
}
