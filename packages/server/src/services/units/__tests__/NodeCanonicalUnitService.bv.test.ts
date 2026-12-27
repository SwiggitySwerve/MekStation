import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import type { RawUnitIndexEntry } from '@/services/units/unitIndexMapper';

import { NodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { USABLE_UNIT_FAMILIES, type UnitFamily } from '@/types/unit/UnitIndex';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';

const PROJECT_ROOT = path.resolve(__dirname, '../../../../../..');

interface FamilyFixtureSpec {
  readonly family: UnitFamily;
  readonly id: string;
}

const SEVEN_FAMILY_FIXTURES: readonly FamilyFixtureSpec[] = [
  { family: 'battlemechs', id: 'atlas-as7-d' },
  { family: 'vehicles', id: 'ac-2-carrier' },
  { family: 'aerospace', id: 'ahab-ahb-443' },
  { family: 'capital', id: 'achilles-2582' },
  { family: 'battlearmor', id: 'achileus-light-battle-armor-wobsqd4' },
  { family: 'infantry', id: 'aa-jump-infantry-292nd-league-regulars' },
  { family: 'protomechs', id: 'basilisk' },
];

function readShippedIndexRow(
  family: UnitFamily,
  id: string,
): RawUnitIndexEntry {
  const indexPath = path.join(
    PROJECT_ROOT,
    'public/data/units',
    family,
    'index.json',
  );
  const parsed = JSON.parse(fs.readFileSync(indexPath, 'utf-8')) as {
    units: RawUnitIndexEntry[];
  };
  const row = parsed.units.find((candidate) => candidate.id === id);
  if (!row) {
    throw new Error(`Missing shipped index row ${family}:${id}`);
  }
  return row;
}

function copyShippedUnit(
  targetRoot: string,
  family: UnitFamily,
  row: RawUnitIndexEntry,
): void {
  const src = path.join(PROJECT_ROOT, 'public/data/units', family, row.path);
  const dst = path.join(targetRoot, 'public/data/units', family, row.path);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(src, dst);
}

function writeFamilyIndex(
  targetRoot: string,
  family: UnitFamily,
  rows: readonly RawUnitIndexEntry[],
): void {
  const dir = path.join(targetRoot, 'public/data/units', family);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'index.json'),
    JSON.stringify({
      version: `test-${family}`,
      generatedAt: '2026-12-12T00:00:00.000Z',
      totalUnits: rows.length,
      units: rows,
    }),
  );
}

function makeSevenFamilyTempCatalog(options?: {
  readonly injectStaleIndexBV?: boolean;
  readonly includeTomahawkCollision?: boolean;
  readonly includeWildfire?: boolean;
}): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mek-live-bv-7fam-'));

  for (const { family, id } of SEVEN_FAMILY_FIXTURES) {
    const baseRow = readShippedIndexRow(family, id);
    const rows: RawUnitIndexEntry[] = [
      options?.injectStaleIndexBV ? { ...baseRow, bv: 99999 } : { ...baseRow },
    ];
    copyShippedUnit(root, family, baseRow);

    if (
      options?.includeTomahawkCollision &&
      (family === 'battlemechs' || family === 'aerospace')
    ) {
      const tomahawkRow = readShippedIndexRow(family, 'tomahawk-c');
      rows.push(
        options.injectStaleIndexBV
          ? { ...tomahawkRow, bv: 11111 }
          : { ...tomahawkRow },
      );
      copyShippedUnit(root, family, tomahawkRow);
    }

    if (options?.includeWildfire && family === 'battlemechs') {
      const wildfireRow = readShippedIndexRow('battlemechs', 'wildfire-p1-wf');
      rows.push({ ...wildfireRow });
      copyShippedUnit(root, 'battlemechs', wildfireRow);
    }

    writeFamilyIndex(root, family, rows);
  }

  return root;
}

/** A catalog of `count` Atlas BattleMechs, each under its own id. */
function atlasCopies(count: number): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mek-bv-copies-'));
  const atlasRow = readShippedIndexRow('battlemechs', 'atlas-as7-d');
  copyShippedUnit(root, 'battlemechs', atlasRow);
  writeFamilyIndex(
    root,
    'battlemechs',
    Array.from({ length: count }, (_, i) => ({
      ...atlasRow,
      id: `atlas-copy-${i}`,
    })),
  );
  return root;
}

describe('NodeCanonicalUnitService — live catalog BV across all seven families', () => {
  const tempDirs: string[] = [];

  function trackTempDir(dir: string): string {
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    jest.restoreAllMocks();
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('computes live BV across all seven families, corrects stale index BV, and does not mutate the raw index', async () => {
    const root = trackTempDir(
      makeSevenFamilyTempCatalog({
        injectStaleIndexBV: true,
        includeTomahawkCollision: true,
        includeWildfire: true,
      }),
    );

    const service = new NodeCanonicalUnitService(root);
    const rawBefore = service.getIndexSync({ family: 'all' });
    expect(rawBefore.find((e) => e.id === 'atlas-as7-d')?.bv).toBe(99999);

    const allAsync = await service.getIndexWithBV({ family: 'all' });
    const allSync = service.getIndexSyncWithBV({ family: 'all' });

    expect(allSync).toEqual(allAsync);
    expect(allAsync).toHaveLength(SEVEN_FAMILY_FIXTURES.length + 3);

    for (const family of USABLE_UNIT_FAMILIES) {
      const familyEntries = allAsync.filter(
        (entry) => (entry.family ?? 'battlemechs') === family,
      );
      expect(familyEntries.length).toBeGreaterThanOrEqual(1);
      for (const entry of familyEntries) {
        const definition = service.getByIdSync(entry.id, { family });
        expect(definition).not.toBeNull();
        expect(entry.bv).toBe(calculateUnitBV(definition));
        expect(entry.bv).not.toBe(99999);
      }
    }

    // Wildfire P1-WF must reflect live calculateUnitBV (1713), never stale cache (1292).
    expect(allAsync.find((e) => e.id === 'wildfire-p1-wf')?.bv).toBe(1713);

    // Colliding tomahawk-c across battlemechs vs aerospace must resolve per family.
    const mechTomahawk = allAsync.find(
      (e) => e.id === 'tomahawk-c' && e.family === undefined,
    );
    const aeroTomahawk = allAsync.find(
      (e) => e.id === 'tomahawk-c' && e.family === 'aerospace',
    );
    expect(mechTomahawk?.bv).toBe(
      calculateUnitBV(
        service.getByIdSync('tomahawk-c', { family: 'battlemechs' }),
      ),
    );
    expect(aeroTomahawk?.bv).toBe(
      calculateUnitBV(
        service.getByIdSync('tomahawk-c', { family: 'aerospace' }),
      ),
    );
    expect(mechTomahawk?.bv).not.toBe(aeroTomahawk?.bv);

    // Raw index must remain unmutated.
    const rawAfter = service.getIndexSync({ family: 'all' });
    expect(rawAfter.find((e) => e.id === 'atlas-as7-d')?.bv).toBe(99999);
  });

  it('reads the values a build stored and calculates only the missing ones', async () => {
    const root = trackTempDir(
      makeSevenFamilyTempCatalog({ includeWildfire: true }),
    );
    fs.writeFileSync(
      path.join(root, 'battle-values.json'),
      JSON.stringify({ 'battlemechs:atlas-as7-d': 4321, 'vehicles:x': 1 }),
    );
    const service = new NodeCanonicalUnitService(root);

    const mechs = await service.getIndexWithBV({ family: 'battlemechs' });

    expect(mechs.map(({ id, bv }) => [id, bv])).toEqual([
      ['atlas-as7-d', 4321],
      ['wildfire-p1-wf', 1713],
    ]);
    expect(service.getIndexSyncWithBV({ family: 'battlemechs' })).toEqual(
      mechs,
    );
  });

  it('computes live BV for the starter BattleMechs', () => {
    const root = trackTempDir(
      fs.mkdtempSync(path.join(os.tmpdir(), 'mek-bv-starter-')),
    );
    const rows = [
      'locust-lct-1v',
      'hunchback-hbk-4g',
      'marauder-mad-3r',
      'atlas-as7-d',
    ].map((id) => readShippedIndexRow('battlemechs', id));
    rows.forEach((row) => copyShippedUnit(root, 'battlemechs', row));
    writeFamilyIndex(root, 'battlemechs', rows);

    const entries = new NodeCanonicalUnitService(root).getIndexSyncWithBV();

    // The four values add up to 4733.
    expect(entries.map(({ id, tonnage, bv }) => [id, tonnage, bv])).toEqual([
      ['locust-lct-1v', 20, 432],
      ['hunchback-hbk-4g', 50, 1041],
      ['marauder-mad-3r', 75, 1363],
      ['atlas-as7-d', 100, 1897],
    ]);
  });

  it('preserves valid 0 BV and returns undefined on invalid or unresolved units', async () => {
    const root = trackTempDir(
      fs.mkdtempSync(path.join(os.tmpdir(), 'mek-bv-edge-')),
    );
    const atlasRow = readShippedIndexRow('battlemechs', 'atlas-as7-d');
    copyShippedUnit(root, 'battlemechs', atlasRow);

    const malformedPath = path.join(
      root,
      'public/data/units/battlemechs/malformed.json',
    );
    fs.writeFileSync(
      malformedPath,
      JSON.stringify({
        id: 'malformed-mech',
        chassis: 'Broken',
        unitType: 'NotARealUnitType',
      }),
    );

    // What the calculation gives for each row that reaches it.
    const calculations: Record<string, () => number> = {
      'zero-bv-unit': () => 0,
      'throwing-bv-unit': () => {
        throw new Error('BV calculation failed');
      },
      'negative-bv-unit': () => -5,
      'nan-bv-unit': () => Number.NaN,
      'inf-bv-unit': () => Number.POSITIVE_INFINITY,
    };
    // Every row carries an old stored value that must not show.
    const row = { ...atlasRow, bv: 555 };
    writeFamilyIndex(root, 'battlemechs', [
      ...Object.keys(calculations).map((id) => ({ ...row, id })),
      { ...row, id: 'missing-file-unit', path: 'does-not-exist.json' },
      { ...row, id: 'malformed-mech', path: 'malformed.json' },
    ]);

    const service = new NodeCanonicalUnitService(root, {
      calculateBV: (source) => {
        const { id } = source as { id: string };
        return calculations[id]?.() ?? calculateUnitBV(source);
      },
    });
    const origGetByIdSync = service.getByIdSync;
    jest.spyOn(service, 'getByIdSync').mockImplementation((id, opts) => {
      const unit = origGetByIdSync(id, opts);
      return unit ? { ...unit, id } : null;
    });

    const enriched = await service.getIndexWithBV();

    expect(
      Object.fromEntries(enriched.map(({ id, bv }) => [id, bv])),
    ).toStrictEqual({
      'zero-bv-unit': 0,
      'throwing-bv-unit': undefined,
      'negative-bv-unit': undefined,
      'nan-bv-unit': undefined,
      'inf-bv-unit': undefined,
      'missing-file-unit': undefined,
      'malformed-mech': undefined,
    });
  });

  it('caches per (family, id) until clearCache and shares cache across sync and async paths', async () => {
    const root = trackTempDir(makeSevenFamilyTempCatalog());
    const calcSpy = jest.fn((source: unknown) => calculateUnitBV(source));
    const service = new NodeCanonicalUnitService(root, {
      calculateBV: calcSpy,
    });

    const first = await service.getIndexWithBV({ family: 'vehicles' });
    expect(calcSpy).toHaveBeenCalledTimes(1);

    const second = service.getIndexSyncWithBV({ family: 'vehicles' });
    expect(second).toBe(first);
    expect(calcSpy).toHaveBeenCalledTimes(1);

    // Asking for family: 'all' must reuse already-cached vehicles without recomputing it.
    await service.getIndexWithBV({ family: 'all' });
    expect(calcSpy).toHaveBeenCalledTimes(SEVEN_FAMILY_FIXTURES.length);

    service.clearCache();
    const afterClear = await service.getIndexWithBV({ family: 'vehicles' });
    expect(afterClear).not.toBe(first);
    expect(calcSpy).toHaveBeenCalledTimes(SEVEN_FAMILY_FIXTURES.length + 1);
  });

  it('yields between chunks on cold async loads and dedupes concurrent cold calls', async () => {
    const root = trackTempDir(atlasCopies(6));

    const events: string[] = [];
    const trackedSpy = jest.fn((source: unknown) => {
      events.push('calc');
      return calculateUnitBV(source);
    });
    const service = new NodeCanonicalUnitService(root, {
      bvChunkSize: 2,
      calculateBV: trackedSpy,
    });

    // Fire two concurrent cold calls and schedule an interleaved timer.
    const p1 = service.getIndexWithBV({ family: 'battlemechs' });
    const p2 = service.getIndexWithBV({ family: 'battlemechs' });
    const interleaved = new Promise<void>((resolve) => {
      setTimeout(() => {
        events.push('interleaved');
        resolve();
      }, 0);
    });

    const [r1, r2] = await Promise.all([p1, p2, interleaved]);

    // Deduped: 6 units computed once, not 12 times.
    expect(trackedSpy).toHaveBeenCalledTimes(6);
    expect(r1).toBe(r2);
    expect(r1.every((e) => e.bv === 1897)).toBe(true);

    // Interleaving happened after chunk 1 (2 calcs) and before completion.
    const firstCalcIdx = events.indexOf('calc');
    const lastCalcIdx = events.lastIndexOf('calc');
    const interleavedIdx = events.indexOf('interleaved');
    expect(interleavedIdx).toBeGreaterThan(firstCalcIdx);
    expect(interleavedIdx).toBeLessThan(lastCalcIdx);
  });

  it('dedupes battlemechs across concurrent single-family and family=all cold loads', async () => {
    const root = trackTempDir(makeSevenFamilyTempCatalog());
    // Add extra battlemech clones so battlemechs yields before completing.
    const atlasRow = readShippedIndexRow('battlemechs', 'atlas-as7-d');
    const mechRows: RawUnitIndexEntry[] = [
      atlasRow,
      { ...atlasRow, id: 'atlas-dup-1' },
      { ...atlasRow, id: 'atlas-dup-2' },
    ];
    writeFamilyIndex(root, 'battlemechs', mechRows);

    const calcSpy = jest.fn((source: unknown) => calculateUnitBV(source));
    const service = new NodeCanonicalUnitService(root, {
      bvChunkSize: 1,
      calculateBV: calcSpy,
    });

    const [mechsOnly, allFamilies] = await Promise.all([
      service.getIndexWithBV({ family: 'battlemechs' }),
      service.getIndexWithBV({ family: 'all' }),
    ]);

    expect(mechsOnly).toHaveLength(3);
    expect(allFamilies).toHaveLength(SEVEN_FAMILY_FIXTURES.length + 2);
    // 3 battlemechs + 6 other families = 9 total calculations (never 12).
    expect(calcSpy).toHaveBeenCalledTimes(9);
  });

  it('shares liveBVCache when sync getIndexSyncWithBV overlaps an in-flight async getIndexWithBV', async () => {
    const root = trackTempDir(atlasCopies(4));

    const calcSpy = jest.fn((source: unknown) => calculateUnitBV(source));
    const service = new NodeCanonicalUnitService(root, {
      bvChunkSize: 1,
      calculateBV: calcSpy,
    });

    const asyncPromise = service.getIndexWithBV({ family: 'battlemechs' });
    // After chunk 1 (1 unit computed + yielded), run sync path synchronously.
    const syncResult = service.getIndexSyncWithBV({ family: 'battlemechs' });
    const asyncResult = await asyncPromise;

    expect(calcSpy).toHaveBeenCalledTimes(4);
    expect(asyncResult).toBe(syncResult);
    expect(syncResult.every((e) => e.bv === 1897)).toBe(true);
  });

  it('prevents an in-flight async load cancelled by clearCache from polluting the fresh cache', async () => {
    const root = trackTempDir(atlasCopies(4));

    let phase = 1;
    const service = new NodeCanonicalUnitService(root, {
      bvChunkSize: 1,
      calculateBV: () => (phase === 1 ? 1000 : 2000),
    });

    const firstPromise = service.getIndexWithBV({ family: 'battlemechs' });
    // After first chunk yields, flip phase and clearCache().
    phase = 2;
    service.clearCache();

    const freshPromise = service.getIndexWithBV({ family: 'battlemechs' });
    const [firstResult, freshResult] = await Promise.all([
      firstPromise,
      freshPromise,
    ]);

    expect(firstResult[0].bv).toBe(1000);
    expect(freshResult.every((e) => e.bv === 2000)).toBe(true);
    expect(
      (await service.getIndexWithBV({ family: 'battlemechs' })).every(
        (e) => e.bv === 2000,
      ),
    ).toBe(true);
  });

  it('enriches the real shipped protomechs catalog via getIndexWithBV', async () => {
    const service = new NodeCanonicalUnitService(PROJECT_ROOT);
    const protomechs = await service.getIndexWithBV({ family: 'protomechs' });

    expect(protomechs.length).toBeGreaterThanOrEqual(80);
    for (const entry of protomechs) {
      expect(typeof entry.bv).toBe('number');
      expect(Number.isFinite(entry.bv)).toBe(true);
      expect(entry.bv).toBeGreaterThanOrEqual(0);
    }
  });
});
