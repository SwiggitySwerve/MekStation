/**
 * Narrow tests for `NodeCatalogBVEnricher` and `NodeCanonicalUnitService`
 * explicit BV report handling, normalization, and family-cache isolation.
 *
 * Pinned upstream references (`config/reference-policy/derivation.json` `goalPins`):
 * - MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `battlevalue/BVCalculator.java:103-120` (`getBVCalculator` family dispatch)
 *   - `battlevalue/BVCalculator.java:190-194` (`calculateBaseBV` base unit BV)
 *   - `battlevalue/BVCalculator.java:232-242` (`processBaseBV` legitimate zero BV)
 *
 * @spec openspec/specs/unit-services/spec.md
 * @spec openspec/specs/battle-value-system/spec.md
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import type { IUnitIndexEntry, UnitFamily } from '@/types/unit/UnitIndex';

import { NodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import {
  NodeCatalogBVEnricher,
  isValidCatalogBV,
} from '@/services/units/nodeCatalogBV';
import { Era } from '@/types/enums/Era';
import { TechBase } from '@/types/enums/TechBase';
import { WeightClass } from '@/types/enums/WeightClass';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

const PROJECT_ROOT = path.resolve(__dirname, '../../../../../..');

function makeEntry(
  id: string,
  overrides: Partial<IUnitIndexEntry> = {},
): IUnitIndexEntry {
  return {
    id,
    name: id,
    chassis: id,
    variant: 'Prime',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
    era: Era.CLAN_INVASION,
    weightClass: WeightClass.MEDIUM,
    unitType: UnitType.BATTLEMECH,
    filePath: `/data/units/battlemechs/${id}.json`,
    ...overrides,
  };
}

function writeJson(filePath: string, payload: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(payload), 'utf-8');
}

describe('NodeCatalogBVEnricher — explicit BV report family-awareness and caching', () => {
  const tempDirs: string[] = [];

  function makeTempDir(): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'node-bv-report-'));
    tempDirs.push(dir);
    return dir;
  }

  afterEach(() => {
    jest.restoreAllMocks();
    while (tempDirs.length > 0) {
      fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it('prevents a vehicles report row from leaking onto a BattleMech and applies family-scoped rows to each family', () => {
    const dir = makeTempDir();
    const reportPath = path.join(dir, 'report.json');
    writeJson(reportPath, {
      allResults: [
        { unitId: 'tomahawk-c', family: 'vehicles', calculatedBV: 512 },
        { unitId: 'aerospace:tomahawk-c', calculatedBV: 777 },
      ],
    });

    const mechRaw = [makeEntry('tomahawk-c')];
    const vehicleRaw = [
      makeEntry('tomahawk-c', {
        family: 'vehicles',
        unitType: UnitType.VEHICLE,
        filePath: '/data/units/vehicles/tomahawk-c.json',
      }),
    ];
    const aeroRaw = [
      makeEntry('tomahawk-c', {
        family: 'aerospace',
        unitType: UnitType.AEROSPACE,
        filePath: '/data/units/aerospace/tomahawk-c.json',
      }),
    ];

    const enricher = new NodeCatalogBVEnricher();
    const mechs = enricher.enrichFamilyWithReport(
      'battlemechs',
      mechRaw,
      reportPath,
    );
    const vehicles = enricher.enrichFamilyWithReport(
      'vehicles',
      vehicleRaw,
      reportPath,
    );
    const aero = enricher.enrichFamilyWithReport(
      'aerospace',
      aeroRaw,
      reportPath,
    );

    // Vehicles row must never leak onto BattleMech tomahawk-c.
    expect(mechs[0].bv).toBeUndefined();
    expect(vehicles[0].bv).toBe(512);
    expect(aero[0].bv).toBe(777);

    // Raw index entries remain untouched.
    expect(mechRaw[0].bv).toBeUndefined();
    expect(vehicleRaw[0].bv).toBeUndefined();
    expect(aeroRaw[0].bv).toBeUndefined();
  });

  it('resolves bare BattleMech aliases, explicit battlemechs: qualifiers, and duplicate rows consistently', () => {
    const dir = makeTempDir();
    const reportPath = path.join(dir, 'aliases.json');
    writeJson(reportPath, {
      allResults: [
        { unitId: 'atlas-as7-d', calculatedBV: 1000 },
        { unitId: 'battlemechs:atlas-as7-d', calculatedBV: 1897 },
        { unitId: 'tomahawk-c', calculatedBV: 999 },
        { unitId: 'tomahawk-c', family: 'aerospace', calculatedBV: 654 },
        // Duplicate valid row followed by invalid row must keep earlier valid row.
        { unitId: 'vehicles:manticore', calculatedBV: 993 },
        { unitId: 'manticore', family: 'vehicles', calculatedBV: -10 },
        { unitId: 'manticore', family: 'vehicles', calculatedBV: null },
      ],
    });

    const enricher = new NodeCatalogBVEnricher();
    const mechs = enricher.enrichFamilyWithReport(
      'battlemechs',
      [makeEntry('atlas-as7-d'), makeEntry('tomahawk-c')],
      reportPath,
    );
    const aero = enricher.enrichFamilyWithReport(
      'aerospace',
      [
        makeEntry('tomahawk-c', {
          family: 'aerospace',
          unitType: UnitType.AEROSPACE,
        }),
      ],
      reportPath,
    );
    const vehicles = enricher.enrichFamilyWithReport(
      'vehicles',
      [
        makeEntry('manticore', {
          family: 'vehicles',
          unitType: UnitType.VEHICLE,
        }),
      ],
      reportPath,
    );

    expect(mechs.map((e) => e.bv)).toEqual([1897, 999]);
    expect(aero[0].bv).toBe(654);
    expect(vehicles[0].bv).toBe(993);
  });

  it('ignores malformed, null, negative, non-finite, unknown-family, and conflicting-family rows without aborting valid rows', () => {
    const dir = makeTempDir();
    const reportPath = path.join(dir, 'mixed-validity.json');
    writeJson(reportPath, {
      allResults: [
        null,
        42,
        { unitId: '', calculatedBV: 100 },
        { unitId: '   ', calculatedBV: 100 },
        { unitId: 'vehicles:', calculatedBV: 100 },
        { unitId: 'atlas-as7-d', family: 'bogus-family', calculatedBV: 500 },
        {
          unitId: 'vehicles:atlas-as7-d',
          family: 'battlemechs',
          calculatedBV: 600,
        },
        { unitId: 'neg-unit', calculatedBV: -1 },
        { unitId: 'str-unit', calculatedBV: '250' },
        { unitId: 'null-unit', calculatedBV: null },
        { unitId: 'valid-after-bad', calculatedBV: 1450 },
        { unitId: 'zero-unit', calculatedBV: 0 },
      ],
    });

    const raw = [
      makeEntry('atlas-as7-d', { bv: 7777 }),
      makeEntry('neg-unit', { bv: 123 }),
      makeEntry('str-unit'),
      makeEntry('null-unit'),
      makeEntry('valid-after-bad', { bv: 9999 }),
      makeEntry('zero-unit', { bv: 8888 }),
    ];

    const enricher = new NodeCatalogBVEnricher();
    const enriched = enricher.enrichFamilyWithReport(
      'battlemechs',
      raw,
      reportPath,
    );

    // Unmatched/invalid rows preserve Node's fallback (raw entry.bv untouched).
    expect(enriched[0].bv).toBe(7777);
    expect(enriched[1].bv).toBe(123);
    expect(enriched[2].bv).toBeUndefined();
    expect(enriched[3].bv).toBeUndefined();
    // Valid rows after malformed rows are still applied, including 0 BV.
    expect(enriched[4].bv).toBe(1450);
    expect(Object.is(enriched[5].bv, 0)).toBe(true);
    // Raw index remains unmutated.
    expect(raw[4].bv).toBe(9999);
    expect(raw[5].bv).toBe(8888);
  });

  it('yields between expensive live calculations even below the entry count limit', async () => {
    let now = 0;
    jest.spyOn(performance, 'now').mockImplementation(() => now);
    const raw = ['first', 'second', 'third', 'fourth'].map((id) =>
      makeEntry(id),
    );
    const yields: number[] = [];
    const costs = [9, 4, 4, 20];
    let calls = 0;
    const enricher = new NodeCatalogBVEnricher({
      calculateBV: () => {
        now += costs[calls++];
        return calls;
      },
      yieldChunk: async () => {
        yields.push(calls);
        now += 100; // Time spent off the event loop belongs to neither chunk.
      },
    });
    const lookup = (id: string) => ({
      ...makeEntry(id),
      era: Era.CLAN_INVASION,
    });
    const first = enricher.enrichFamilyLiveAsync('battlemechs', raw, lookup);
    const second = enricher.enrichFamilyLiveAsync('battlemechs', raw, lookup);
    const result = await first;
    expect(await second).toBe(result);
    expect(result.map((row) => row.bv)).toEqual([1, 2, 3, 4]);
    expect(calls).toBe(4);
    expect(yields).toEqual([1, 3]);
    // A fresh index array with the same identities needs no cold work.
    await enricher.enrichFamilyLiveAsync('battlemechs', raw.slice(), lookup);
    expect(yields).toEqual([1, 3]);
    expect(calls).toBe(4);
  });

  it('normalizes -0 to +0 in live enrichment and preserves isValidCatalogBV export', () => {
    expect(isValidCatalogBV(0)).toBe(true);
    expect(isValidCatalogBV(-0)).toBe(true);
    expect(isValidCatalogBV(-1)).toBe(false);
    expect(isValidCatalogBV(Number.NaN)).toBe(false);
    expect(isValidCatalogBV(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isValidCatalogBV('100')).toBe(false);

    const enricher = new NodeCatalogBVEnricher({
      calculateBV: () => -0,
    });
    const raw = [makeEntry('zero-mech')];
    const enriched = enricher.enrichFamilyLiveSync('battlemechs', raw, () => ({
      id: 'zero-mech',
      chassis: 'Zero',
      variant: 'Prime',
      tonnage: 50,
      techBase: 'INNER_SPHERE',
      era: 'CLAN_INVASION',
      unitType: 'BattleMech',
    }));

    expect(Object.is(enriched[0].bv, 0)).toBe(true);
  });

  it('normalizes explicit report paths (trimmed sharing cache, blank preserving raw BV)', () => {
    const dir = makeTempDir();
    const reportPath = path.join(dir, 'trimmed-report.json');
    writeJson(reportPath, {
      allResults: [{ unitId: 'vehicles:ac-2-carrier', calculatedBV: 410 }],
    });

    const enricher = new NodeCatalogBVEnricher();
    const raw = [
      makeEntry('ac-2-carrier', {
        family: 'vehicles',
        unitType: UnitType.VEHICLE,
        bv: 250,
      }),
    ];

    // Blank report path preserves raw BV without mutating raw.
    const blankResult = enricher.enrichFamilyWithReport('vehicles', raw, '   ');
    expect(blankResult[0].bv).toBe(250);
    expect(blankResult).not.toBe(raw);
    expect(raw[0].bv).toBe(250);

    // Padded path trims and populates both lookup and index caches.
    const paddedResult = enricher.enrichFamilyWithReport(
      'vehicles',
      raw,
      `  ${reportPath}  `,
    );
    expect(paddedResult[0].bv).toBe(410);

    // Mutate disk file: unpadded path must reuse the same cached lookup & array.
    writeJson(reportPath, {
      allResults: [{ unitId: 'vehicles:ac-2-carrier', calculatedBV: 999 }],
    });
    const unpaddedResult = enricher.enrichFamilyWithReport(
      'vehicles',
      raw,
      reportPath,
    );
    expect(unpaddedResult).toBe(paddedResult);
    expect(unpaddedResult[0].bv).toBe(410);

    // Even with a fresh raw array, reportLookupCache is shared under the trimmed path.
    const freshRaw = [
      makeEntry('ac-2-carrier', {
        family: 'vehicles',
        unitType: UnitType.VEHICLE,
      }),
    ];
    expect(
      enricher.enrichFamilyWithReport('vehicles', freshRaw, reportPath)[0].bv,
    ).toBe(410);

    // After clear(), fresh report values are loaded.
    enricher.clear();
    expect(
      enricher.enrichFamilyWithReport('vehicles', freshRaw, reportPath)[0].bv,
    ).toBe(999);
  });

  it('invalidates stale family caches on clear(), distinct report paths, and fresh raw arrays', () => {
    const dir = makeTempDir();
    const reportA = path.join(dir, 'report-a.json');
    const reportB = path.join(dir, 'report-b.json');

    writeJson(reportA, {
      allResults: [
        { unitId: 'tomahawk-c', calculatedBV: 1001 },
        { unitId: 'tomahawk-c', family: 'vehicles', calculatedBV: 2001 },
      ],
    });
    writeJson(reportB, {
      allResults: [
        { unitId: 'tomahawk-c', calculatedBV: 1002 },
        { unitId: 'tomahawk-c', family: 'vehicles', calculatedBV: 2002 },
      ],
    });

    const mechRaw1 = [makeEntry('tomahawk-c')];
    const vehicleRaw1 = [
      makeEntry('tomahawk-c', {
        family: 'vehicles',
        unitType: UnitType.VEHICLE,
      }),
    ];

    const enricher = new NodeCatalogBVEnricher();
    const mechsA = enricher.enrichFamilyWithReport(
      'battlemechs',
      mechRaw1,
      reportA,
    );
    const vehiclesA = enricher.enrichFamilyWithReport(
      'vehicles',
      vehicleRaw1,
      reportA,
    );
    expect(mechsA[0].bv).toBe(1001);
    expect(vehiclesA[0].bv).toBe(2001);
    // Caching vehicles must not overwrite or evict the battlemechs family cache.
    expect(
      enricher.enrichFamilyWithReport('battlemechs', mechRaw1, reportA),
    ).toBe(mechsA);

    // Distinct report path for same family must not return stale reportA cache.
    const vehiclesB = enricher.enrichFamilyWithReport(
      'vehicles',
      vehicleRaw1,
      reportB,
    );
    expect(vehiclesB[0].bv).toBe(2002);
    expect(vehiclesB).not.toBe(vehiclesA);

    // New raw array for same family + report path must not return stale cached array.
    const vehicleRaw2 = [
      makeEntry('tomahawk-c', {
        family: 'vehicles',
        unitType: UnitType.VEHICLE,
      }),
      makeEntry('second-tank', {
        family: 'vehicles',
        unitType: UnitType.VEHICLE,
      }),
    ];
    const vehiclesA2 = enricher.enrichFamilyWithReport(
      'vehicles',
      vehicleRaw2,
      reportA,
    );
    expect(vehiclesA2).toHaveLength(2);
    expect(vehiclesA2[0].bv).toBe(2001);
    expect(vehiclesA2[1].bv).toBeUndefined();

    // Updating reportA on disk stays cached until clear(), then refreshes all families.
    writeJson(reportA, {
      allResults: [
        { unitId: 'tomahawk-c', calculatedBV: 3001 },
        { unitId: 'vehicles:tomahawk-c', calculatedBV: 4001 },
      ],
    });
    expect(
      enricher.enrichFamilyWithReport('vehicles', vehicleRaw1, reportA)[0].bv,
    ).toBe(2001);

    enricher.clear();
    expect(
      enricher.enrichFamilyWithReport('battlemechs', mechRaw1, reportA)[0].bv,
    ).toBe(3001);
    expect(
      enricher.enrichFamilyWithReport('vehicles', vehicleRaw1, reportA)[0].bv,
    ).toBe(4001);
  });

  it('integrates family-aware explicit reports end-to-end through NodeCanonicalUnitService sync and async paths', async () => {
    const dir = makeTempDir();

    const copyFamilyRow = (family: UnitFamily, id: string): void => {
      const shippedIndex = JSON.parse(
        fs.readFileSync(
          path.join(PROJECT_ROOT, 'public/data/units', family, 'index.json'),
          'utf-8',
        ),
      ) as { units: Array<{ id: string; path: string }> };
      const row = shippedIndex.units.find((candidate) => candidate.id === id);
      if (!row) {
        throw new Error(`Missing shipped row ${family}:${id}`);
      }
      const src = path.join(
        PROJECT_ROOT,
        'public/data/units',
        family,
        row.path,
      );
      const dst = path.join(dir, 'public/data/units', family, row.path);
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.copyFileSync(src, dst);
      writeJson(path.join(dir, 'public/data/units', family, 'index.json'), {
        version: `test-${family}`,
        generatedAt: '2026-12-12T00:00:00.000Z',
        totalUnits: 1,
        units: [row],
      });
    };

    copyFamilyRow('battlemechs', 'tomahawk-c');
    copyFamilyRow('aerospace', 'tomahawk-c');
    copyFamilyRow('vehicles', 'ac-2-carrier');

    const reportPath = path.join(dir, 'multi-family-report.json');
    writeJson(reportPath, {
      allResults: [
        { unitId: 'tomahawk-c', family: 'vehicles', calculatedBV: 111 },
        { unitId: 'aerospace:tomahawk-c', calculatedBV: 777 },
        { unitId: 'ac-2-carrier', family: 'vehicles', calculatedBV: 444 },
      ],
    });

    const service = new NodeCanonicalUnitService(dir);
    const syncEntries = service.getIndexSyncWithBV({
      family: 'all',
      bvReportPath: reportPath,
    });
    const asyncEntries = await service.getIndexWithBV({
      family: 'all',
      bvReportPath: reportPath,
    });

    expect(asyncEntries).toEqual(syncEntries);
    expect(
      syncEntries.find((e) => e.id === 'tomahawk-c' && !e.family)?.bv,
    ).toBeUndefined();
    expect(
      syncEntries.find((e) => e.id === 'tomahawk-c' && e.family === 'aerospace')
        ?.bv,
    ).toBe(777);
    expect(
      syncEntries.find(
        (e) => e.id === 'ac-2-carrier' && e.family === 'vehicles',
      )?.bv,
    ).toBe(444);

    // Live default remains unaffected by explicit report cache.
    const liveEntries = await service.getIndexWithBV({ family: 'all' });
    expect(
      liveEntries.find((e) => e.id === 'tomahawk-c' && !e.family)?.bv,
    ).toBeGreaterThan(0);
    expect(
      liveEntries.find(
        (e) => e.id === 'ac-2-carrier' && e.family === 'vehicles',
      )?.bv,
    ).not.toBe(444);
  });
});
