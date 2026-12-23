/**
 * Focused tests for NodeCatalogBVEnricher equipment dependency revision
 * invalidation, async in-flight family invalidation, explicit report isolation,
 * and cold asset safety on small disposable service catalogs.
 *
 * @spec openspec/specs/unit-services/spec.md
 * @spec openspec/specs/battle-value-system/spec.md
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { NodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { NodeCatalogBVEnricher } from '@/services/units/nodeCatalogBV';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import {
  getAmmunitionCatalogCache,
  getCatalogCache,
  getLowerMappingsCache,
  getNameMappingsCache,
  initializeCatalog,
  loadAmmunitionCatalog,
  loadEquipmentCatalog,
  loadNameMappings,
  resetCatalogCache,
} from '@/utils/construction/equipmentBV/catalogLoader';

const PROJECT_ROOT = path.resolve(__dirname, '../../../../../..');

function readShippedFixture(
  family: 'battlemechs' | 'vehicles',
  id: string,
): Record<string, unknown> {
  const indexPath = path.join(
    PROJECT_ROOT,
    'public/data/units',
    family,
    'index.json',
  );
  const parsed = JSON.parse(fs.readFileSync(indexPath, 'utf-8')) as {
    units: Array<{ id: string; path: string }>;
  };
  const row = parsed.units.find((candidate) => candidate.id === id);
  if (!row) throw new Error(`Missing shipped ${family}:${id} fixture`);
  return JSON.parse(
    fs.readFileSync(
      path.join(PROJECT_ROOT, 'public/data/units', family, row.path),
      'utf-8',
    ),
  ) as Record<string, unknown>;
}

function makeDisposableCatalog(
  units: ReadonlyArray<{
    readonly family?: 'battlemechs' | 'vehicles';
    readonly id: string;
    readonly unitJson: Record<string, unknown>;
  }>,
): {
  readonly baseDir: string;
  readonly service: NodeCanonicalUnitService;
} {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mek-node-bv-rev-'));
  const byFamily = new Map<
    'battlemechs' | 'vehicles',
    Array<{ readonly id: string; readonly unitJson: Record<string, unknown> }>
  >();
  for (const unit of units) {
    const family = unit.family ?? 'battlemechs';
    const list = byFamily.get(family) ?? [];
    list.push({ id: unit.id, unitJson: unit.unitJson });
    byFamily.set(family, list);
  }
  for (const [family, entries] of byFamily) {
    const familyDir = path.join(baseDir, 'public', 'data', 'units', family);
    fs.mkdirSync(familyDir, { recursive: true });
    for (const unit of entries) {
      fs.writeFileSync(
        path.join(familyDir, `${unit.id}.json`),
        JSON.stringify(unit.unitJson),
        'utf-8',
      );
    }
    fs.writeFileSync(
      path.join(familyDir, 'index.json'),
      JSON.stringify({
        version: `test-node-bv-rev-${family}`,
        generatedAt: '2026-12-14T00:00:00.000Z',
        totalUnits: entries.length,
        units: entries.map((unit) => ({
          id: unit.id,
          chassis: String(unit.unitJson.chassis ?? 'Atlas'),
          model: String(unit.unitJson.model ?? 'AS7-D'),
          tonnage: Number(unit.unitJson.tonnage ?? 100),
          techBase: String(unit.unitJson.techBase ?? 'INNER_SPHERE'),
          year: 3025,
          path: `${unit.id}.json`,
        })),
      }),
      'utf-8',
    );
  }
  return { baseDir, service: new NodeCanonicalUnitService(baseDir) };
}

describe('NodeCatalogBVEnricher — passive equipment dependency revision invalidation', () => {
  const tempDirs: string[] = [];

  beforeEach(() => {
    resetCatalogCache();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    resetCatalogCache();
    while (tempDirs.length > 0) {
      fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
    }
  });

  it('invalidates sync and async enriched catalog BV after loadEquipmentCatalog().set, delete, clear, reset, initialize, and in-place entry/alias mutations', async () => {
    const atlas = readShippedFixture('battlemechs', 'atlas-as7-d');
    const carrier = readShippedFixture('vehicles', 'ac-2-carrier');
    const aliased = JSON.parse(JSON.stringify(atlas)) as Record<
      string,
      unknown
    >;
    aliased.id = 'atlas-alias-probe';
    aliased.equipment = [
      { id: 'NodeBV Exact Alias', location: 'LEFT_ARM' },
      { id: 'nodebv lower alias', location: 'RIGHT_ARM' },
      { id: 'medium-laser', location: 'CENTER_TORSO' },
    ];
    aliased.criticalSlots = {
      ...(aliased.criticalSlots as Record<string, unknown>),
      LEFT_ARM: ['NodeBV Exact Alias', null],
      RIGHT_ARM: ['nodebv lower alias', null],
      CENTER_TORSO: ['Medium Laser', null],
    };

    const { baseDir, service } = makeDisposableCatalog([
      { family: 'battlemechs', id: 'atlas-as7-d', unitJson: atlas },
      { family: 'battlemechs', id: 'atlas-alias-probe', unitJson: aliased },
      { family: 'vehicles', id: 'ac-2-carrier', unitJson: carrier },
    ]);
    tempDirs.push(baseDir);

    // Warm both sync and async paths.
    const initialSync = service.getIndexSyncWithBV({ family: 'battlemechs' });
    const initialAsync = await service.getIndexWithBV({
      family: 'battlemechs',
    });
    expect(initialAsync).toBe(initialSync);
    expect(initialSync.find((u) => u.id === 'atlas-as7-d')?.bv).toBe(1897);

    // 1. Direct .set() on equipment catalog must invalidate live cache.
    const eq = loadEquipmentCatalog();
    const medLaser = eq.get('medium-laser')!;
    eq.set('medium-laser', { ...medLaser, battleValue: 500 });
    const afterSetSync = service.getIndexSyncWithBV({ family: 'battlemechs' });
    const afterSetAsync = await service.getIndexWithBV({
      family: 'battlemechs',
    });
    const expectedAfterSet = calculateUnitBV(
      service.getByIdSync('atlas-as7-d'),
    );
    expect(afterSetSync.find((u) => u.id === 'atlas-as7-d')?.bv).toBe(
      expectedAfterSet,
    );
    expect(afterSetAsync.find((u) => u.id === 'atlas-as7-d')?.bv).toBe(
      expectedAfterSet,
    );
    expect(expectedAfterSet).toBeGreaterThan(1897);

    // 2. In-place mutation of existing equipment entry must invalidate live cache.
    eq.get('medium-laser')!.battleValue = 750;
    const afterInPlaceEquip = await service.getIndexWithBV({
      family: 'battlemechs',
    });
    const expectedInPlaceEquip = calculateUnitBV(
      service.getByIdSync('atlas-as7-d'),
    );
    expect(afterInPlaceEquip.find((u) => u.id === 'atlas-as7-d')?.bv).toBe(
      expectedInPlaceEquip,
    );
    expect(expectedInPlaceEquip).toBeGreaterThan(expectedAfterSet);

    // 3. In-place mutation of existing ammunition entry must invalidate live cache.
    const initialVehicles = service.getIndexSyncWithBV({ family: 'vehicles' });
    const baselineCarrierBV = initialVehicles.find(
      (u) => u.id === 'ac-2-carrier',
    )!.bv!;
    const ammo = loadAmmunitionCatalog();
    ammo.get('ac-2-ammo')!.battleValue = 500;
    const afterInPlaceAmmo = service.getIndexSyncWithBV({
      family: 'vehicles',
    });
    const expectedInPlaceAmmo = calculateUnitBV(
      service.getByIdSync('ac-2-carrier', { family: 'vehicles' }),
    );
    expect(afterInPlaceAmmo.find((u) => u.id === 'ac-2-carrier')?.bv).toBe(
      expectedInPlaceAmmo,
    );
    expect(expectedInPlaceAmmo).toBeGreaterThan(baselineCarrierBV);

    // 4. .delete() and .clear() must invalidate live cache.
    eq.delete('medium-laser');
    const afterDelete = service.getIndexSyncWithBV({ family: 'battlemechs' });
    expect(afterDelete.find((u) => u.id === 'atlas-as7-d')?.bv).toBe(
      calculateUnitBV(service.getByIdSync('atlas-as7-d')),
    );

    eq.clear();
    const afterClear = service.getIndexSyncWithBV({ family: 'battlemechs' });
    expect(afterClear.find((u) => u.id === 'atlas-as7-d')?.bv).toBe(
      calculateUnitBV(service.getByIdSync('atlas-as7-d')),
    );

    // 5. resetCatalogCache() restores canonical values and invalidates cache.
    resetCatalogCache();
    const afterReset = await service.getIndexWithBV({ family: 'battlemechs' });
    expect(afterReset.find((u) => u.id === 'atlas-as7-d')?.bv).toBe(1897);

    // 6. Mutable nameMappings[alias] = ... and lower alias map .set() invalidate cache.
    const aliasBefore = afterReset.find(
      (u) => u.id === 'atlas-alias-probe',
    )!.bv!;
    loadNameMappings()['NodeBV Exact Alias'] = 'medium-laser';
    const afterExactAlias = service.getIndexSyncWithBV({
      family: 'battlemechs',
    });
    const aliasAfterExact = afterExactAlias.find(
      (u) => u.id === 'atlas-alias-probe',
    )!.bv!;
    expect(aliasAfterExact).toBe(
      calculateUnitBV(service.getByIdSync('atlas-alias-probe')),
    );
    expect(aliasAfterExact).toBeGreaterThan(aliasBefore);

    const lower = getLowerMappingsCache();
    expect(lower).not.toBeNull();
    lower!.set('nodebv lower alias', 'medium-laser');
    const afterLowerAlias = await service.getIndexWithBV({
      family: 'battlemechs',
    });
    const aliasAfterLower = afterLowerAlias.find(
      (u) => u.id === 'atlas-alias-probe',
    )!.bv!;
    expect(aliasAfterLower).toBe(
      calculateUnitBV(service.getByIdSync('atlas-alias-probe')),
    );
    expect(aliasAfterLower).toBeGreaterThan(aliasAfterExact);

    // 7. initializeCatalog() replacement must invalidate cache.
    initializeCatalog([
      {
        id: 'medium-laser',
        name: 'Medium Laser',
        category: 'Energy',
        techBase: 'INNER_SPHERE',
        battleValue: 900,
        heat: 3,
      },
    ]);
    const afterInit = service.getIndexSyncWithBV({ family: 'battlemechs' });
    expect(afterInit.find((u) => u.id === 'atlas-as7-d')?.bv).toBe(
      calculateUnitBV(service.getByIdSync('atlas-as7-d')),
    );
  });

  it('invalidates async in-flight family loads when equipment changes mid-chunk without polluting caches', async () => {
    const atlas = readShippedFixture('battlemechs', 'atlas-as7-d');
    const units = Array.from({ length: 4 }, (_, i) => ({
      id: `atlas-inflight-${i}`,
      unitJson: { ...atlas, id: `atlas-inflight-${i}` },
    }));
    const { baseDir, service } = makeDisposableCatalog(units);
    tempDirs.push(baseDir);

    const chunkedService = new NodeCanonicalUnitService(baseDir, {
      bvChunkSize: 1,
    });

    // Subcase A: concurrent fresh caller arrives after mid-chunk equipment mutation.
    const stalePromise = chunkedService.getIndexWithBV({
      family: 'battlemechs',
    });
    // Chunk 0 (unit 0) ran synchronously and yielded; mutate equipment now.
    const med = loadEquipmentCatalog().get('medium-laser')!;
    loadEquipmentCatalog().set('medium-laser', { ...med, battleValue: 500 });
    const expectedFreshBV = calculateUnitBV(
      chunkedService.getByIdSync('atlas-inflight-0'),
    );
    expect(expectedFreshBV).toBeGreaterThan(1897);

    const freshPromise = chunkedService.getIndexWithBV({
      family: 'battlemechs',
    });
    const [staleResult, freshResult] = await Promise.all([
      stalePromise,
      freshPromise,
    ]);

    expect(staleResult[0].bv).toBe(1897);
    expect(freshResult.every((entry) => entry.bv === expectedFreshBV)).toBe(
      true,
    );
    const cachedAfter = chunkedService.getIndexSyncWithBV({
      family: 'battlemechs',
    });
    expect(cachedAfter).toBe(freshResult);
    expect(cachedAfter.every((entry) => entry.bv === expectedFreshBV)).toBe(
      true,
    );

    // Subcase B: NO concurrent caller arrives while stale in-flight finishes after mutation.
    resetCatalogCache();
    chunkedService.clearCache();
    const soloStalePromise = chunkedService.getIndexWithBV({
      family: 'battlemechs',
    });
    // Chunk 0 computed at 1897 and yielded; mutate before chunk 1 resumes.
    const med2 = loadEquipmentCatalog().get('medium-laser')!;
    loadEquipmentCatalog().set('medium-laser', { ...med2, battleValue: 600 });
    const expectedSoloFreshBV = calculateUnitBV(
      chunkedService.getByIdSync('atlas-inflight-0'),
    );
    await soloStalePromise;

    // Next read MUST NOT receive the mixed-epoch stale result or stale unit-0 cache.
    const postSolo = chunkedService.getIndexSyncWithBV({
      family: 'battlemechs',
    });
    expect(postSolo.every((entry) => entry.bv === expectedSoloFreshBV)).toBe(
      true,
    );
  });

  it('preserves explicit historical bvReportPath cache across equipment catalog mutations and remains cold-safe', () => {
    const atlas = readShippedFixture('battlemechs', 'atlas-as7-d');
    const { baseDir, service } = makeDisposableCatalog([
      { id: 'atlas-as7-d', unitJson: atlas },
    ]);
    tempDirs.push(baseDir);

    const reportPath = path.join(baseDir, 'historical-report.json');
    fs.writeFileSync(
      reportPath,
      JSON.stringify({
        allResults: [{ unitId: 'atlas-as7-d', calculatedBV: 1234 }],
      }),
      'utf-8',
    );

    // Explicit report lookup must stay cold wrt equipment catalogs.
    const report1 = service.getIndexSyncWithBV({
      family: 'battlemechs',
      bvReportPath: reportPath,
    });
    expect(report1[0].bv).toBe(1234);
    expect(getCatalogCache()).toBeNull();
    expect(getAmmunitionCatalogCache()).toBeNull();
    expect(getNameMappingsCache()).toBeNull();
    expect(getLowerMappingsCache()).toBeNull();

    // Equipment catalog mutations must NOT invalidate explicit historical report cache.
    fs.writeFileSync(
      reportPath,
      JSON.stringify({
        allResults: [{ unitId: 'atlas-as7-d', calculatedBV: 4321 }],
      }),
      'utf-8',
    );
    const med = loadEquipmentCatalog().get('medium-laser')!;
    loadEquipmentCatalog().set('medium-laser', { ...med, battleValue: 500 });
    const report2 = service.getIndexSyncWithBV({
      family: 'battlemechs',
      bvReportPath: reportPath,
    });
    expect(report2).toBe(report1);
    expect(report2[0].bv).toBe(1234);

    // Explicit clearCache() still refreshes report cache.
    service.clearCache();
    const report3 = service.getIndexSyncWithBV({
      family: 'battlemechs',
      bvReportPath: reportPath,
    });
    expect(report3[0].bv).toBe(4321);

    // Cold enricher on empty raw array does not load equipment catalogs.
    resetCatalogCache();
    const enricher = new NodeCatalogBVEnricher();
    expect(
      enricher.enrichFamilyLiveSync('battlemechs', [], () => null),
    ).toEqual([]);
    expect(getCatalogCache()).toBeNull();
    expect(getAmmunitionCatalogCache()).toBeNull();
    expect(getNameMappingsCache()).toBeNull();
    expect(getLowerMappingsCache()).toBeNull();
  });
});
