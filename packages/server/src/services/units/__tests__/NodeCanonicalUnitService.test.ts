import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { NodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';

const PROJECT_ROOT = path.resolve(__dirname, '../../../../../..');

/** A few shipped units of different kinds: tripod, industrial, OmniMech. */
const SAMPLE_IDS: readonly string[] = [
  'battle-tripod-r-h3l-2x',
  'atlas-as7-s2',
  'rock-hound-am-prm-rh7-prospectormech',
  'turkina-b',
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

describe('NodeCanonicalUnitService — index and unit loading (Task 2.7)', () => {
  let service: NodeCanonicalUnitService;

  beforeEach(() => {
    service = new NodeCanonicalUnitService(PROJECT_ROOT);
  });

  it('loads the index and returns ≥4000 entries with tonnage on every entry', async () => {
    const index = await service.getIndex();

    expect(index.length).toBeGreaterThanOrEqual(4000);

    for (const entry of index) {
      expect(typeof entry.tonnage).toBe('number');
      expect(entry.tonnage).toBeGreaterThan(0);
    }
  });

  it('sample-loads shipped units and all have a numeric tonnage', async () => {
    const loaded = (
      await Promise.all(SAMPLE_IDS.map((id) => service.getById(id)))
    ).filter((unit) => unit !== null);

    expect(loaded.length).toBe(SAMPLE_IDS.length);

    for (const unit of loaded) {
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
    const unit = await service.getById(SPOT_CHECK_ID);

    expect(unit).not.toBeNull();

    const adapted = adaptUnitFromData(unit!);

    expect(adapted).not.toBeNull();
    expect(typeof adapted.id).toBe('string');
    expect(adapted.walkMP).toBeGreaterThanOrEqual(0);
  });
});

describe('NodeCanonicalUnitService — cache (Task 2.8)', () => {
  let service: NodeCanonicalUnitService;

  beforeEach(() => {
    service = new NodeCanonicalUnitService(PROJECT_ROOT);
  });

  it('returns the same IFullUnit reference across two getById calls for the same id', async () => {
    const first = await service.getById(SPOT_CHECK_ID);
    const second = await service.getById(SPOT_CHECK_ID);

    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(first).toBe(second);
  });

  it('returns the same index array reference across two getIndex calls', async () => {
    const idx1 = await service.getIndex();
    const idx2 = await service.getIndex();

    expect(idx1).toBe(idx2);
  });

  it('clears caches and forces fresh disk reads on clearCache()', async () => {
    const before = await service.getById(SPOT_CHECK_ID);
    service.clearCache();
    const after = await service.getById(SPOT_CHECK_ID);

    expect(before).not.toBeNull();
    expect(after).not.toBeNull();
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
    // An index listing one Atlas id once for each tonnage given.
    const writeIndex = (...tonnages: number[]): void => {
      fs.writeFileSync(
        path.join(mechDir, 'index.json'),
        JSON.stringify({
          version: 'dup',
          units: tonnages.map((tonnage) => ({
            id: 'atlas-as7-d',
            chassis: 'Atlas',
            model: 'AS7-D',
            tonnage,
            techBase: 'INNER_SPHERE',
            year: 3025,
            path: 'atlas.json',
          })),
        }),
      );
    };
    writeIndex(92, 55);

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
    writeIndex(100);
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
