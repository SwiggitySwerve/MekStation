/**
 * NodeCanonicalUnitService Tests
 *
 * Tasks 2.7 and 2.8 — integration + cache tests for the fs-based catalog
 * reader introduced in Phase 2 of `add-encounter-swarm-harness`.
 *
 * Test environment note: these tests run in the default Jest environment (jsdom
 * with Node.js internals available). `fs.readFileSync` works because Jest runs
 * in Node regardless of the DOM emulation layer. The service's `baseDir`
 * constructor argument is left undefined so it resolves against the actual
 * project root, where `public/data/units/battlemechs/` lives.
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import {
  NodeCanonicalUnitService,
  resetNodeCanonicalUnitService,
} from '@/services/units/NodeCanonicalUnitService';

// =============================================================================
// Helpers
// =============================================================================

/**
 * Compute the project root (where `public/` lives) relative to this test file.
 * This is the same directory Jest uses as `process.cwd()` when running from
 * the repo root. Passing it explicitly to the service constructor guards
 * against any working-directory drift in CI.
 */
const PROJECT_ROOT = path.resolve(__dirname, '../../../../../..');

/**
 * 50 deterministically chosen unit IDs spread across the 4225-entry catalog.
 * Selected via stride = floor(4225 / 50) = 84 so every weight class, era, and
 * tech base is represented without relying on randomness.
 *
 * Regenerate with:
 *   node -e "const fs=require('fs'); const idx=JSON.parse(fs.readFileSync('./public/data/units/battlemechs/index.json','utf-8')); const s=Math.floor(idx.units.length/50); const ids=[]; for(let i=0;i<50;i++) ids.push(idx.units[i*s].id); console.log(JSON.stringify(ids))"
 */
const SAMPLE_50_IDS: readonly string[] = [
  'battle-tripod-r-h3l-2x',
  'archangel-c-ang-os-caelestis',
  'atlas-as7-s2',
  'banshee-bnc-12s',
  'battlemaster-blr-m3',
  'black-lanner-f',
  'bruin-unknown',
  'catapult-cplt-c5',
  'cestus-cts-6z',
  'commando-com-8s',
  'crossbow-t',
  'daedalus-gtx2a-stevedore',
  'dervish-dv-9d',
  'duan-gung-d9-g10',
  'fafnir-fnr-5b',
  'firestarter-fs9-oa',
  'gladiator-a',
  'grasshopper-ghr-7k-gravedigger',
  'guillotine-glt-3n-estridsen',
  'hatamoto-chi-htm-27t-lowenbrau',
  'hellion-g',
  'hoplite-hop-4a',
  'inquisitor-itw-85-securitymech',
  'jenner-iic-4',
  'kodiak-ii-unknown',
  'legionnaire-lgn-2d-raul',
  'loki-mk-ii-t',
  'mad-cat-mk-ii-enhanced',
  'marauder-mad-9d',
  'men-shen-ms1-od',
  'night-gyr-a',
  'omega-shp-5r',
  'ostsol-c',
  'patriot-pkm-2e',
  'phoenix-hawk-pxh-4m',
  'preta-c-prt-oe-eminus',
  'rattlesnake-jr7-31r-gideon',
  'rock-hound-am-prm-rh7-prospectormech',
  'scavenger-sc-v-salvagemech',
  'shadow-hawk-shd-4h',
  'space-hound-am-prm-sh1-prospectormech',
  'starslayer-sty-4c',
  'sun-spider-d',
  'thanatos-tns-6s2',
  'thunderbolt-tdr-5se',
  'turkina-b',
  'valkyrie-vlk-qt2',
  'von-rohrs-hebi-von-4rh-6',
  'warhammer-iic-3',
  'wolf-trap-tora-wft-b',
];

/** Well-known Atlas D — used for the adaptUnitFromData spot-check. */
const SPOT_CHECK_ID = 'atlas-as7-d';

function makeTempCatalogWithBVReport(): {
  readonly baseDir: string;
  readonly bvReportPath: string;
} {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mek-bv-index-'));
  const catalogDir = path.join(
    baseDir,
    'public',
    'data',
    'units',
    'battlemechs',
  );
  fs.mkdirSync(catalogDir, { recursive: true });

  fs.writeFileSync(
    path.join(catalogDir, 'index.json'),
    JSON.stringify({
      version: 'test-bv-index',
      generatedAt: '2026-07-08T00:00:00.000Z',
      totalUnits: 2,
      units: [
        {
          id: 'atlas-as7-d',
          chassis: 'Atlas',
          model: 'AS7-D',
          tonnage: 100,
          techBase: 'INNER_SPHERE',
          year: 3025,
          path: 'atlas.json',
        },
        {
          id: 'locust-lct-1v',
          chassis: 'Locust',
          model: 'LCT-1V',
          tonnage: 20,
          techBase: 'INNER_SPHERE',
          year: 3025,
          path: 'locust.json',
        },
      ],
    }),
  );

  const bvReportPath = path.join(baseDir, 'bv-validation-report.json');
  fs.writeFileSync(
    bvReportPath,
    JSON.stringify({
      allResults: [
        {
          unitId: 'atlas-as7-d',
          calculatedBV: 1897,
        },
      ],
    }),
  );

  return { baseDir, bvReportPath };
}

function writeMegaMekBVCache(
  baseDir: string,
  contents: unknown | string,
): string {
  const cachePath = path.join(
    baseDir,
    'scripts',
    'data-migration',
    'megamek-bv-cache.json',
  );
  fs.mkdirSync(path.dirname(cachePath), { recursive: true });
  fs.writeFileSync(
    cachePath,
    typeof contents === 'string' ? contents : JSON.stringify(contents),
  );
  return cachePath;
}

// =============================================================================
// Tests — Task 2.7: Index load + sample-load 50 units
// =============================================================================

describe('NodeCanonicalUnitService — index and unit loading (Task 2.7)', () => {
  let service: NodeCanonicalUnitService;

  beforeEach(() => {
    // Construct with explicit project root so the test is location-agnostic.
    service = new NodeCanonicalUnitService(PROJECT_ROOT);
    resetNodeCanonicalUnitService();
  });

  it('loads the index and returns ≥4000 entries with tonnage on every entry', async () => {
    // Task 2.7 Test 1 — verify index breadth
    const index = await service.getIndex();

    expect(index.length).toBeGreaterThanOrEqual(4000);

    // Every index entry the service produces must carry a tonnage value.
    // The `bv` field is optional on IUnitIndexEntry (not present in the raw
    // index JSON, only in individual unit files), so we only assert its type
    // when defined rather than asserting it is always non-null.
    for (const entry of index) {
      expect(typeof entry.tonnage).toBe('number');
      expect(entry.tonnage).toBeGreaterThan(0);
      // bv is optional — when present it must be numeric
      if (entry.bv !== undefined) {
        expect(typeof entry.bv).toBe('number');
      }
    }
  });

  it('sample-loads 50 representative units and all have a numeric tonnage', async () => {
    // Task 2.7 Test 2 — bulk parse 50 spread-sample units
    const loaded = (
      await Promise.all(SAMPLE_50_IDS.map((id) => service.getById(id)))
    ).filter((unit) => unit !== null);

    // All 50 must resolve — none may return null / be filtered out.
    expect(loaded.length).toBe(50);

    for (const unit of loaded) {
      // IFullUnit carries tonnage on every catalog unit.
      expect(typeof unit.tonnage).toBe('number');
      expect(unit.tonnage as number).toBeGreaterThan(0);
    }
  });

  it('leaves the model blank where the catalog file says "Unknown"', async () => {
    const index = await service.getIndex();
    expect(index.filter((entry) => entry.variant === 'Unknown')).toEqual([]);
    expect(index.find((entry) => entry.id === 'bruin-unknown')).toMatchObject({
      name: 'Bruin',
      variant: '',
    });
    expect(await service.getById('bruin-unknown')).toMatchObject({
      chassis: 'Bruin',
      model: '',
    });
  });

  it('adaptUnitFromData runs on a Node-loaded IFullUnit without error (Task 2.7 Test 3)', async () => {
    // Task 2.7 optional spot-check — proves Node end-to-end path.
    // adaptUnitFromData is the synchronous workhorse in CompendiumAdapter:465
    // per design D2. If it errors here, CompendiumAdapter has a browser-only dep
    // that must be isolated before Phase 5 can wire it.
    const unit = await service.getById(SPOT_CHECK_ID);

    expect(unit).not.toBeNull();

    // Run the synchronous adapter — should return a non-null IAdaptedUnit.
    const adapted = adaptUnitFromData(unit!);

    expect(adapted).not.toBeNull();
    // A valid adapted unit has at minimum an id and a non-negative walkMP.
    // (IAdaptedUnit does not carry tonnage directly — it extends IUnitGameState
    // which exposes movement and weapon data instead.)
    expect(typeof adapted.id).toBe('string');
    expect(adapted.walkMP).toBeGreaterThanOrEqual(0);
  });
});

// =============================================================================
// Tests — Task 2.8: Cache reference equality
// =============================================================================

describe('NodeCanonicalUnitService — cache (Task 2.8)', () => {
  let service: NodeCanonicalUnitService;

  beforeEach(() => {
    service = new NodeCanonicalUnitService(PROJECT_ROOT);
  });

  it('returns the same IFullUnit reference across two getById calls for the same id', async () => {
    // First call reads from disk and populates unitCache.
    const first = await service.getById(SPOT_CHECK_ID);
    // Second call must return the cached reference — strict (===) equality.
    const second = await service.getById(SPOT_CHECK_ID);

    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    // This is the key assertion: reference identity, not deep equality.
    expect(first).toBe(second);
  });

  it('returns the same index array reference across two getIndex calls', async () => {
    // Verifies that the index cache also provides reference stability.
    const idx1 = await service.getIndex();
    const idx2 = await service.getIndex();

    expect(idx1).toBe(idx2);
  });

  it('clears caches and forces fresh disk reads on clearCache()', async () => {
    // Load once to populate caches.
    const before = await service.getById(SPOT_CHECK_ID);
    service.clearCache();
    // After clear, next call re-reads from disk — a new object reference.
    const after = await service.getById(SPOT_CHECK_ID);

    expect(before).not.toBeNull();
    expect(after).not.toBeNull();
    // Different object instances after clear (deep-equal content, not ===).
    expect(before).not.toBe(after);
  });
});

describe('NodeCanonicalUnitService - BV report merge', () => {
  let tempDir: string | null = null;

  afterEach(() => {
    jest.restoreAllMocks();
    if (tempDir) {
      fs.rmSync(tempDir, { recursive: true, force: true });
      tempDir = null;
    }
  });

  it('enriches a raw BV-free index from the validation report and caches the report read', () => {
    const fixture = makeTempCatalogWithBVReport();
    tempDir = fixture.baseDir;
    const service = new NodeCanonicalUnitService(fixture.baseDir, {
      bvReportPath: fixture.bvReportPath,
    });

    const rawIndex = service.getIndexSync();
    expect(rawIndex.find((entry) => entry.id === 'atlas-as7-d')?.bv).toBe(
      undefined,
    );

    const indexWithBV = service.getIndexSyncWithBV();

    expect(indexWithBV.find((entry) => entry.id === 'atlas-as7-d')?.bv).toBe(
      1897,
    );
    expect(indexWithBV.find((entry) => entry.id === 'locust-lct-1v')?.bv).toBe(
      undefined,
    );

    fs.writeFileSync(
      fixture.bvReportPath,
      JSON.stringify({
        allResults: [
          {
            unitId: 'atlas-as7-d',
            calculatedBV: 9999,
          },
        ],
      }),
    );
    const cachedIndexWithBV = service.getIndexSyncWithBV();
    expect(cachedIndexWithBV).toBe(indexWithBV);
    expect(
      cachedIndexWithBV.find((entry) => entry.id === 'atlas-as7-d')?.bv,
    ).toBe(1897);

    service.clearCache();
    expect(
      service.getIndexSyncWithBV().find((entry) => entry.id === 'atlas-as7-d')
        ?.bv,
    ).toBe(9999);
  });

  it('computes live BV for starter BattleMechs without relying on scripts/data-migration/megamek-bv-cache.json', () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mek-bv-starter-'));
    tempDir = baseDir;
    const starterUnitRefs = [
      'locust-lct-1v',
      'hunchback-hbk-4g',
      'marauder-mad-3r',
      'atlas-as7-d',
    ];
    const shippedIndex = JSON.parse(
      fs.readFileSync(
        path.join(PROJECT_ROOT, 'public/data/units/battlemechs/index.json'),
        'utf-8',
      ),
    ) as { units: Array<{ id: string; path: string }> };
    const starterRows = starterUnitRefs.map((unitRef) => {
      const row = shippedIndex.units.find((entry) => entry.id === unitRef);
      if (!row) throw new Error(`Missing shipped starter row: ${unitRef}`);
      const dst = path.join(baseDir, 'public/data/units/battlemechs', row.path);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(
        path.join(PROJECT_ROOT, 'public/data/units/battlemechs', row.path),
        dst,
      );
      return row;
    });
    fs.writeFileSync(
      path.join(baseDir, 'public/data/units/battlemechs/index.json'),
      JSON.stringify({
        version: 'starter-live-bv',
        generatedAt: '2026-12-12T00:00:00.000Z',
        totalUnits: starterRows.length,
        units: starterRows,
      }),
    );

    // Plant an intentionally stale cache to verify automatic cache reads are retired.
    writeMegaMekBVCache(baseDir, {
      entries: {
        'atlas-as7-d': 1111,
      },
    });

    const service = new NodeCanonicalUnitService(baseDir);
    const indexWithBV = service.getIndexSyncWithBV();

    expect(indexWithBV.find((entry) => entry.id === 'atlas-as7-d')?.bv).toBe(
      1897,
    );
    expect(
      indexWithBV.find((entry) => entry.id === 'atlas-as7-d')?.tonnage,
    ).toBe(100);

    const starterBV = starterUnitRefs.reduce(
      (total, unitRef) =>
        total + (indexWithBV.find((entry) => entry.id === unitRef)?.bv ?? 0),
      0,
    );

    expect(starterBV).toBe(4733);
  });

  it('retires automatic megamek-bv-cache.json reads and keeps explicit report caches isolated from live BV', () => {
    const fixture = makeTempCatalogWithBVReport();
    tempDir = fixture.baseDir;
    const cachePath = writeMegaMekBVCache(fixture.baseDir, {
      entries: {
        'atlas-as7-d': 1897,
      },
    });

    const service = new NodeCanonicalUnitService(fixture.baseDir);
    // Automatic cache reads are retired: missing unit JSON yields undefined, not 1897 from cache.
    const liveMissing = service.getIndexSyncWithBV();
    expect(
      liveMissing.find((entry) => entry.id === 'atlas-as7-d')?.bv,
    ).toBeUndefined();

    // Explicit report path still works and stays isolated from the live cache.
    const fromReport = service.getIndexSyncWithBV({
      bvReportPath: fixture.bvReportPath,
    });
    expect(fromReport.find((entry) => entry.id === 'atlas-as7-d')?.bv).toBe(
      1897,
    );
    expect(fromReport).not.toBe(liveMissing);

    // Passing the cache file as an explicit report fails schema match and yields undefined.
    const parsedAsReport = service.getIndexSyncWithBV({
      bvReportPath: cachePath,
    });
    expect(
      parsedAsReport.find((entry) => entry.id === 'atlas-as7-d')?.bv,
    ).toBeUndefined();
  });

  it('recovers from missing unit JSON after clearCache() once the real definition appears', () => {
    const fixture = makeTempCatalogWithBVReport();
    tempDir = fixture.baseDir;
    const service = new NodeCanonicalUnitService(fixture.baseDir);

    expect(
      service.getIndexSyncWithBV().find((entry) => entry.id === 'atlas-as7-d')
        ?.bv,
    ).toBeUndefined();

    fs.copyFileSync(
      path.join(
        PROJECT_ROOT,
        'public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json',
      ),
      path.join(fixture.baseDir, 'public/data/units/battlemechs/atlas.json'),
    );
    service.clearCache();
    expect(
      service.getIndexSyncWithBV().find((entry) => entry.id === 'atlas-as7-d')
        ?.bv,
    ).toBe(1897);

    fs.writeFileSync(
      path.join(fixture.baseDir, 'public/data/units/battlemechs/atlas.json'),
      '{invalid json',
    );
    service.clearCache();
    expect(
      service.getIndexSyncWithBV().find((entry) => entry.id === 'atlas-as7-d')
        ?.bv,
    ).toBeUndefined();
  });
});

describe('NodeCanonicalUnitService - getIndexEntrySync', () => {
  let tempDir: string | null = null;

  afterEach(() => {
    jest.restoreAllMocks();
    if (tempDir) {
      fs.rmSync(tempDir, { recursive: true, force: true });
      tempDir = null;
    }
  });

  it('resolves large-family tail hits and misses via entryIndex without scanning the raw array', () => {
    const service = new NodeCanonicalUnitService(PROJECT_ROOT);
    const rawIndex = service.getIndexSync({ family: 'battlemechs' });
    const tail = rawIndex[rawIndex.length - 1];
    const findSpy = jest.spyOn(rawIndex, 'find');

    expect(
      service.getIndexEntrySync(tail.id, {
        family: 'battlemechs',
        rawIndex,
      }),
    ).toBe(tail);
    expect(
      service.getIndexEntrySync('missing-entry-id-xyz', {
        family: 'battlemechs',
        rawIndex,
      }),
    ).toBeUndefined();
    expect(findSpy).not.toHaveBeenCalled();
  });

  it('preserves duplicate first-win semantics, strict vs tolerant load errors, clearCache, and rawIndex stale-read guards', () => {
    const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mek-entry-idx-'));
    tempDir = baseDir;
    const mechDir = path.join(
      baseDir,
      'public',
      'data',
      'units',
      'battlemechs',
    );
    fs.mkdirSync(mechDir, { recursive: true });
    fs.writeFileSync(
      path.join(mechDir, 'index.json'),
      JSON.stringify({
        version: 'dup-v1',
        generatedAt: '2026-12-14T00:00:00.000Z',
        totalUnits: 2,
        units: [
          {
            id: 'atlas-as7-d',
            chassis: 'Atlas',
            model: 'AS7-D',
            tonnage: 92,
            techBase: 'INNER_SPHERE',
            year: 3025,
            path: 'atlas.json',
          },
          {
            id: 'atlas-as7-d',
            chassis: 'Atlas',
            model: 'AS7-D',
            tonnage: 55,
            techBase: 'INNER_SPHERE',
            year: 3025,
            path: 'atlas.json',
          },
        ],
      }),
    );

    const service = new NodeCanonicalUnitService(baseDir);
    const firstWin = service.getIndexEntrySync('atlas-as7-d');
    expect(firstWin?.tonnage).toBe(92);

    // Passing a different rawIndex array falls back to scanning that array instead of returning stale entryIndex state.
    const replaced = [{ ...firstWin!, tonnage: 66 }];
    expect(
      service.getIndexEntrySync('atlas-as7-d', {
        family: 'battlemechs',
        rawIndex: replaced,
      })?.tonnage,
    ).toBe(66);
    expect(
      service.getIndexEntrySync('atlas-as7-d', {
        family: 'battlemechs',
        rawIndex: [],
      }),
    ).toBeUndefined();

    // Updating disk + clearCache() loads the fresh entry.
    fs.writeFileSync(
      path.join(mechDir, 'index.json'),
      JSON.stringify({
        version: 'dup-v2',
        generatedAt: '2026-12-14T00:00:00.000Z',
        totalUnits: 1,
        units: [
          {
            id: 'atlas-as7-d',
            chassis: 'Atlas',
            model: 'AS7-D',
            tonnage: 100,
            techBase: 'INNER_SPHERE',
            year: 3025,
            path: 'atlas.json',
          },
        ],
      }),
    );
    service.clearCache();
    expect(service.getIndexEntrySync('atlas-as7-d')?.tonnage).toBe(100);

    // Corrupt index.json: tolerant returns undefined, strict throws.
    fs.writeFileSync(path.join(mechDir, 'index.json'), '{corrupt json');
    service.clearCache();
    expect(service.getIndexEntrySync('atlas-as7-d')).toBeUndefined();
    expect(() =>
      service.getIndexEntrySync('atlas-as7-d', { strict: true }),
    ).toThrow();
  });
});
