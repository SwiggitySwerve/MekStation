// Opt-in catalog proof. Load the test support before the editor to install
// the API transport and file-reader mocks. The handlers and SQLite are real.
const {
  open,
  save,
  writes,
} = require('@/components/customizer/tabs/__tests__/unitLibraryIdentity.test-support');
const {
  clearSaveFamilies,
} = require('@/components/customizer/tabs/__tests__/saveStateFamilies.test-support');
const {
  getCanonicalUnitService,
} = require('@/services/units/CanonicalUnitService');
const { resetUnitRepository } = require('@/services/units/UnitRepository');
const {
  resetVersionRepository,
} = require('@/services/units/VersionRepository');
const {
  customUnitApiService: api,
} = require('@/services/units/CustomUnitApiService');
const {
  getSQLiteService,
  resetSQLiteService,
} = require('@/services/persistence/SQLiteService');
const { mapCustomUnitIndexEntry } = require('@/services/units/unitIndexMapper');
const { useTabManagerStore } = require('@/stores/useTabManagerStore');
const {
  getLibrarySaveStore,
  getLibrarySaveEditor,
} = require('@/components/customizer/tabs/MultiUnitTabsUnitState');
const {
  serializeCustomLibraryState,
} = require('@/components/customizer/tabs/unitLibrarySave');
const {
  getEditorLibraryFingerprint,
} = require('@/stores/unitSaveStateAdapters');
const { calculateUnitBV } = require('@/utils/construction/bvAdapter');
const fs = require('fs');
const { isDeepStrictEqual } = require('node:util');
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
const { createHash } = require('node:crypto');
const { join } = require('node:path');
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
        r.before = a?.bv;
        const result = await save(tab.id, family);
        r.saved = result.kind;
        r.writes = writes.length;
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
            ? r.saved === 'refused' &&
              r.writes === 0 &&
              r.reason?.startsWith('Library save is not available')
            : r.saved === 'saved' &&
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
