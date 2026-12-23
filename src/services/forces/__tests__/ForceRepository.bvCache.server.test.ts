/** @spec openspec/specs/force-management/spec.md */
const mockCalculateUnitBV = jest.fn();
let catalogOverride:
  | import('@/services/units/NodeCanonicalUnitService').NodeCanonicalUnitService
  | null = null;

jest.mock('@/utils/construction/bvAdapter', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/construction/bvAdapter')
  >('@/utils/construction/bvAdapter');
  return {
    ...actual,
    calculateUnitBV: (source: unknown) => mockCalculateUnitBV(source),
  };
});

jest.mock('@/services/units/NodeCanonicalUnitService', () => {
  const actual = jest.requireActual<
    typeof import('@/services/units/NodeCanonicalUnitService')
  >('@/services/units/NodeCanonicalUnitService');
  return {
    ...actual,
    getNodeCanonicalUnitService: () =>
      catalogOverride ?? actual.getNodeCanonicalUnitService(),
  };
});

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import type { ISerializedArmor } from '@/types/unit/UnitSerialization';

import { writeCampaignUnitConstruction } from '@/services/campaignPersistence/CampaignUnitConstructionStore';
import { resetForceRepository } from '@/services/forces/ForceRepository';
import {
  installNodeCanonicalUnitStatsResolver,
  resolveNodeCanonicalUnitStats,
} from '@/services/forces/ForceRepository.helpers.server';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  getNodeCanonicalUnitService,
  NodeCanonicalUnitService,
  resetNodeCanonicalUnitService,
} from '@/services/units/NodeCanonicalUnitService';
import {
  getAmmunitionCatalogCache,
  getLowerMappingsCache,
  initializeCatalog,
  loadAmmunitionCatalog,
  loadEquipmentCatalog,
  loadNameMappings,
  resetCatalogCache,
} from '@/utils/construction/equipmentBV/catalogLoader';

import { ForceUnitBVCache } from '../ForceRepository.bvCache.server';

const actualBVAdapter = jest.requireActual<
  typeof import('@/utils/construction/bvAdapter')
>('@/utils/construction/bvAdapter');

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** The on-disk Atlas has two armor arcs on its center torso. */
function centerTorsoArmor(armor: unknown) {
  const torso = (armor as ISerializedArmor).allocation.CENTER_TORSO;
  if (!torso || typeof torso === 'number')
    throw new Error('Expected two armor arcs on Atlas');
  return torso;
}

function makeTempCatalog(opts: {
  readonly units?: ReadonlyArray<{
    readonly family: 'battlemechs' | 'vehicles';
    readonly id: string;
    readonly indexTonnage: number;
    readonly unitJson: Record<string, unknown>;
  }>;
  readonly omitFamilies?: ReadonlyArray<'battlemechs' | 'vehicles'>;
}): {
  readonly baseDir: string;
  readonly service: NodeCanonicalUnitService;
} {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mek-bv-cache-'));
  const byFamily = new Map<
    'battlemechs' | 'vehicles',
    Array<{
      readonly id: string;
      readonly indexTonnage: number;
      readonly unitJson: Record<string, unknown>;
    }>
  >();

  for (const unit of opts.units ?? []) {
    const list = byFamily.get(unit.family) ?? [];
    list.push({
      id: unit.id,
      indexTonnage: unit.indexTonnage,
      unitJson: unit.unitJson,
    });
    byFamily.set(unit.family, list);
  }

  for (const [family, entries] of byFamily.entries()) {
    if (opts.omitFamilies?.includes(family)) continue;
    const familyDir = path.join(baseDir, 'public', 'data', 'units', family);
    fs.mkdirSync(familyDir, { recursive: true });
    for (const entry of entries) {
      fs.writeFileSync(
        path.join(familyDir, `${entry.id}.json`),
        JSON.stringify(entry.unitJson),
        'utf-8',
      );
    }
    fs.writeFileSync(
      path.join(familyDir, 'index.json'),
      JSON.stringify({
        version: 'test-bv-cache-v1',
        generatedAt: '2026-12-14T00:00:00.000Z',
        totalUnits: entries.length,
        units: entries.map((entry) => ({
          id: entry.id,
          chassis: String(entry.unitJson.chassis ?? 'Test'),
          model: String(entry.unitJson.model ?? 'V1'),
          tonnage: entry.indexTonnage,
          techBase: String(entry.unitJson.techBase ?? 'INNER_SPHERE'),
          year: 3025,
          path: `${entry.id}.json`,
        })),
      }),
      'utf-8',
    );
  }

  return {
    baseDir,
    service: new NodeCanonicalUnitService(baseDir),
  };
}

describe('ForceRepository.helpers.server bounded deterministic BV memoization', () => {
  const tempDirs: string[] = [];

  beforeEach(() => {
    catalogOverride = null;
    mockCalculateUnitBV.mockReset();
    mockCalculateUnitBV.mockImplementation((source: unknown) =>
      actualBVAdapter.calculateUnitBV(source),
    );
    resetForceRepository();
    resetSQLiteService();
    resetNodeCanonicalUnitService();
    resetCatalogCache();
    getSQLiteService({ path: ':memory:' }).initialize();
    installNodeCanonicalUnitStatsResolver();
  });

  afterEach(() => {
    catalogOverride = null;
    jest.restoreAllMocks();
    resetCatalogCache();
    resetNodeCanonicalUnitService();
    resetForceRepository();
    resetSQLiteService();
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('memoizes deterministic BV for identical validated assigned and catalog contents while still rereading SQLite and catalog guards on every call', () => {
    const db = getSQLiteService().getDatabase();
    const catalog = getNodeCanonicalUnitService();
    const atlas = catalog.getByIdSync('atlas-as7-d')!;
    const customAtlas = {
      ...atlas,
      id: 'custom-atlas-memo-1',
      tonnage: 95,
    };

    writeCampaignUnitConstruction(db, {
      campaignId: 'camp-memo',
      unitId: 'slot-canon',
      unitRef: 'atlas-as7-d',
      unitSource: 'canonical',
      data: JSON.stringify(atlas),
    });
    writeCampaignUnitConstruction(db, {
      campaignId: 'camp-memo',
      unitId: 'slot-custom',
      unitRef: 'custom-atlas-memo-1',
      unitSource: 'custom',
      sourceVersion: 1,
      data: JSON.stringify(customAtlas),
    });

    const getIndexSpy = jest.spyOn(catalog, 'getIndexSync');
    const getByIdSpy = jest.spyOn(catalog, 'getByIdSync');

    let assignedReads = 0;
    const origPrepare = db.prepare.bind(db);
    jest.spyOn(db, 'prepare').mockImplementation(((sql: string) => {
      const stmt = origPrepare(sql);
      if (
        sql.includes('campaign_unit_construction') &&
        /^\s*SELECT/i.test(sql)
      ) {
        const origGet = stmt.get.bind(stmt);
        stmt.get = ((...args: unknown[]) => {
          assignedReads++;
          return origGet(...args);
        }) as typeof stmt.get;
      }
      return stmt;
    }) as typeof db.prepare);

    // 1. Assigned canonical: 4 identical calls -> 1 BV computation, 4 SQLite reads
    for (let i = 0; i < 4; i++) {
      expect(
        resolveNodeCanonicalUnitStats('atlas-as7-d', {
          campaignId: 'camp-memo',
          rosterUnitId: 'slot-canon',
        }),
      ).toEqual({ bv: 1897, tonnage: 100 });
    }
    expect(mockCalculateUnitBV).toHaveBeenCalledTimes(1);
    expect(assignedReads).toBe(4);

    // 2. Assigned custom: 4 identical calls -> 1 additional BV computation, 4 additional SQLite reads
    const firstCustom = resolveNodeCanonicalUnitStats('custom-atlas-memo-1', {
      campaignId: 'camp-memo',
      rosterUnitId: 'slot-custom',
    });
    for (let i = 0; i < 3; i++) {
      expect(
        resolveNodeCanonicalUnitStats('custom-atlas-memo-1', {
          campaignId: 'camp-memo',
          rosterUnitId: 'slot-custom',
        }),
      ).toEqual(firstCustom);
    }
    expect(mockCalculateUnitBV).toHaveBeenCalledTimes(2);
    expect(assignedReads).toBe(8);

    // 3. Catalog canonical: 4 identical calls -> 1 additional BV computation, 4 index + 4 getById guards
    const indexCallsBefore = getIndexSpy.mock.calls.length;
    const getByIdCallsBefore = getByIdSpy.mock.calls.length;
    for (let i = 0; i < 4; i++) {
      expect(resolveNodeCanonicalUnitStats('hunchback-hbk-4g')).toEqual({
        bv: 1041,
        tonnage: 50,
      });
    }
    expect(mockCalculateUnitBV).toHaveBeenCalledTimes(3);
    expect(getIndexSpy.mock.calls.length - indexCallsBefore).toBe(4);
    expect(getByIdSpy.mock.calls.length - getByIdCallsBefore).toBe(4);
  });

  it('retains authoritative INDEX tonnage and handles missing family and missing definitions', () => {
    const realAtlas = getNodeCanonicalUnitService().getByIdSync('atlas-as7-d')!;
    const temp = makeTempCatalog({
      units: [
        {
          family: 'battlemechs',
          id: 'atlas-as7-d',
          // Index tonnage deliberately differs from unit JSON tonnage (100) to verify INDEX authority.
          indexTonnage: 90,
          unitJson: realAtlas as unknown as Record<string, unknown>,
        },
      ],
      omitFamilies: ['vehicles'],
    });
    tempDirs.push(temp.baseDir);
    catalogOverride = temp.service;

    expect(resolveNodeCanonicalUnitStats('atlas-as7-d')).toEqual({
      bv: 1897,
      tonnage: 90,
    });
    expect(resolveNodeCanonicalUnitStats('atlas-as7-d')).toEqual({
      bv: 1897,
      tonnage: 90,
    });
    expect(mockCalculateUnitBV).toHaveBeenCalledTimes(1);

    // Missing family must report missingUnit cleanly.
    expect(resolveNodeCanonicalUnitStats('vehicles:ac-2-carrier')).toEqual({
      missingUnit: { family: 'vehicles', id: 'ac-2-carrier' },
    });

    // Missing definition while index remains must still report missingUnit even after a warm hit.
    jest.spyOn(temp.service, 'getByIdSync').mockReturnValueOnce(null);
    expect(resolveNodeCanonicalUnitStats('atlas-as7-d')).toEqual({
      missingUnit: { family: 'battlemechs', id: 'atlas-as7-d' },
    });
  });

  it('never assumes a mutable object reference proves content: detects in-place mutation and bypasses cache for dynamic accessors', () => {
    const catalog = getNodeCanonicalUnitService();
    const atlas = catalog.getByIdSync('atlas-as7-d')!;

    const initial = resolveNodeCanonicalUnitStats('atlas-as7-d');
    expect(initial).toEqual({ bv: 1897, tonnage: 100 });
    expect(resolveNodeCanonicalUnitStats('atlas-as7-d')).toEqual(initial);
    expect(mockCalculateUnitBV).toHaveBeenCalledTimes(1);

    // Mutate the exact same cached object reference in place!
    const torso = centerTorsoArmor(atlas.armor);
    const originalCTFront = torso.front;
    torso.front = 1;
    try {
      const mutated = resolveNodeCanonicalUnitStats('atlas-as7-d');
      expect(mutated).toEqual({
        bv: actualBVAdapter.calculateUnitBV(atlas),
        tonnage: 100,
      });
      expect((mutated as { bv: number }).bv).not.toBe(1897);
      expect(mockCalculateUnitBV).toHaveBeenCalledTimes(2);
    } finally {
      torso.front = originalCTFront;
    }

    // Dynamic accessor property on the object must bypass caching completely.
    let reads = 0;
    Object.defineProperty(atlas, '__dynamicProbe', {
      configurable: true,
      enumerable: true,
      get() {
        reads++;
        return reads;
      },
    });
    try {
      const callsBefore = mockCalculateUnitBV.mock.calls.length;
      resolveNodeCanonicalUnitStats('atlas-as7-d');
      resolveNodeCanonicalUnitStats('atlas-as7-d');
      expect(mockCalculateUnitBV.mock.calls.length - callsBefore).toBe(2);
    } finally {
      delete (atlas as Record<string, unknown>).__dynamicProbe;
    }
  });

  it('invalidates catalog memoization on clearCache() and on replacing the native catalog with differing contents for the same id', () => {
    const catalog = getNodeCanonicalUnitService();

    expect(resolveNodeCanonicalUnitStats('atlas-as7-d')).toEqual({
      bv: 1897,
      tonnage: 100,
    });
    expect(resolveNodeCanonicalUnitStats('atlas-as7-d')).toEqual({
      bv: 1897,
      tonnage: 100,
    });
    expect(mockCalculateUnitBV).toHaveBeenCalledTimes(1);

    // clearCache() must invalidate catalog memoization.
    catalog.clearCache();
    expect(resolveNodeCanonicalUnitStats('atlas-as7-d')).toEqual({
      bv: 1897,
      tonnage: 100,
    });
    expect(mockCalculateUnitBV).toHaveBeenCalledTimes(2);

    // Replacing the native catalog with differing contents under the same id must recompute.
    const realAtlas = catalog.getByIdSync('atlas-as7-d')!;
    const strippedArmor = cloneJson(realAtlas) as Record<string, unknown>;
    centerTorsoArmor(strippedArmor.armor).front = 5;
    const expectedStrippedBV = actualBVAdapter.calculateUnitBV(strippedArmor);
    expect(expectedStrippedBV).not.toBe(1897);

    const replacement = makeTempCatalog({
      units: [
        {
          family: 'battlemechs',
          id: 'atlas-as7-d',
          indexTonnage: 98,
          unitJson: strippedArmor,
        },
      ],
    });
    tempDirs.push(replacement.baseDir);
    catalogOverride = replacement.service;

    const callsBeforeReplace = mockCalculateUnitBV.mock.calls.length;
    expect(resolveNodeCanonicalUnitStats('atlas-as7-d')).toEqual({
      bv: expectedStrippedBV,
      tonnage: 98,
    });
    expect(mockCalculateUnitBV.mock.calls.length - callsBeforeReplace).toBe(1);
  });

  it('handles custom/saved assignment revisions, differing contents with same id, and deleted/corrupt rows', () => {
    const db = getSQLiteService().getDatabase();
    const realAtlas = getNodeCanonicalUnitService().getByIdSync('atlas-as7-d')!;
    const v1 = cloneJson(realAtlas) as Record<string, unknown>;
    v1.id = 'custom-shared-id';
    const v2 = cloneJson(realAtlas) as Record<string, unknown>;
    v2.id = 'custom-shared-id';
    centerTorsoArmor(v2.armor).front = 2;

    const bv1 = actualBVAdapter.calculateUnitBV(v1);
    const bv2 = actualBVAdapter.calculateUnitBV(v2);
    expect(bv1).not.toBe(bv2);

    writeCampaignUnitConstruction(db, {
      campaignId: 'camp-rev',
      unitId: 'roster-v1',
      unitRef: 'custom-shared-id',
      unitSource: 'custom',
      sourceVersion: 1,
      data: JSON.stringify(v1),
    });
    writeCampaignUnitConstruction(db, {
      campaignId: 'camp-rev',
      unitId: 'roster-v2',
      unitRef: 'custom-shared-id',
      unitSource: 'custom',
      sourceVersion: 2,
      data: JSON.stringify(v2),
    });

    expect(
      resolveNodeCanonicalUnitStats('custom-shared-id', {
        campaignId: 'camp-rev',
        rosterUnitId: 'roster-v1',
      }),
    ).toEqual({ bv: bv1, tonnage: 100 });
    expect(
      resolveNodeCanonicalUnitStats('custom-shared-id', {
        campaignId: 'camp-rev',
        rosterUnitId: 'roster-v2',
      }),
    ).toEqual({ bv: bv2, tonnage: 100 });
    // Repeating both should hit cache without thrashing each other.
    expect(
      resolveNodeCanonicalUnitStats('custom-shared-id', {
        campaignId: 'camp-rev',
        rosterUnitId: 'roster-v1',
      }),
    ).toEqual({ bv: bv1, tonnage: 100 });
    expect(
      resolveNodeCanonicalUnitStats('custom-shared-id', {
        campaignId: 'camp-rev',
        rosterUnitId: 'roster-v2',
      }),
    ).toEqual({ bv: bv2, tonnage: 100 });
    expect(mockCalculateUnitBV).toHaveBeenCalledTimes(2);

    // Corrupting the stored data (tampering bytes while keeping the recorded digest)
    // must fail SHA-256 digest verification on reread and report missingUnit immediately.
    const row = db
      .prepare(
        'SELECT digest FROM campaign_unit_assignment WHERE campaign_id = ? AND unit_id = ?',
      )
      .get('camp-rev', 'roster-v1') as { digest: string };
    db.prepare(
      'DELETE FROM campaign_unit_construction WHERE campaign_id = ? AND unit_id = ?',
    ).run('camp-rev', 'roster-v1');
    db.prepare(
      `INSERT INTO campaign_unit_construction
         (campaign_id, unit_id, unit_ref, unit_source, source_version, data, digest)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'camp-rev',
      'roster-v1',
      'custom-shared-id',
      'custom',
      1,
      JSON.stringify(v2),
      row.digest,
    );
    expect(
      resolveNodeCanonicalUnitStats('custom-shared-id', {
        campaignId: 'camp-rev',
        rosterUnitId: 'roster-v1',
      }),
    ).toEqual({
      missingUnit: { family: 'battlemechs', id: 'custom-shared-id' },
    });

    // Deleting the construction while assignment digest remains must also report missingUnit immediately.
    db.prepare(
      'DELETE FROM campaign_unit_construction WHERE campaign_id = ? AND unit_id = ?',
    ).run('camp-rev', 'roster-v2');
    expect(
      resolveNodeCanonicalUnitStats('custom-shared-id', {
        campaignId: 'camp-rev',
        rosterUnitId: 'roster-v2',
      }),
    ).toEqual({
      missingUnit: { family: 'battlemechs', id: 'custom-shared-id' },
    });
  });

  it('invalidates cached BV whenever mutable equipment or ammunition BV catalogs change', () => {
    expect(resolveNodeCanonicalUnitStats('atlas-as7-d')).toEqual({
      bv: 1897,
      tonnage: 100,
    });
    expect(resolveNodeCanonicalUnitStats('atlas-as7-d')).toEqual({
      bv: 1897,
      tonnage: 100,
    });
    expect(mockCalculateUnitBV).toHaveBeenCalledTimes(1);

    // 1. resetCatalogCache() must invalidate cached BV.
    resetCatalogCache();
    expect(resolveNodeCanonicalUnitStats('atlas-as7-d')).toEqual({
      bv: 1897,
      tonnage: 100,
    });
    expect(mockCalculateUnitBV).toHaveBeenCalledTimes(2);

    // 2. Direct in-place mutation of equipment catalog (.set) must invalidate cached BV.
    const eq = loadEquipmentCatalog();
    const medLaser = eq.get('medium-laser');
    expect(medLaser).toBeDefined();
    eq.set('medium-laser', { ...medLaser!, battleValue: 500 });
    const boosted = resolveNodeCanonicalUnitStats('atlas-as7-d') as {
      bv: number;
      tonnage: number;
    };
    expect(boosted.bv).toBeGreaterThan(1897);
    expect(mockCalculateUnitBV).toHaveBeenCalledTimes(3);

    // 3. Direct mutation of ammunition catalog (.set) must invalidate cached BV.
    const ammo = loadAmmunitionCatalog();
    const ac20Ammo = ammo.get('ac-20-ammo');
    if (ac20Ammo) {
      ammo.set('ac-20-ammo', {
        ...ac20Ammo,
        battleValue: ac20Ammo.battleValue + 10,
      });
    } else {
      ammo.set('probe-ammo-invalidation', {
        id: 'probe-ammo-invalidation',
        name: 'Probe Ammo',
        category: 'ammunition',
        techBase: 'INNER_SPHERE',
        battleValue: 1,
      });
    }
    resolveNodeCanonicalUnitStats('atlas-as7-d');
    expect(mockCalculateUnitBV).toHaveBeenCalledTimes(4);

    // 4. initializeCatalog() replacement must invalidate cached BV.
    initializeCatalog([
      {
        id: 'medium-laser',
        name: 'Medium Laser',
        category: 'energy',
        techBase: 'INNER_SPHERE',
        battleValue: 999,
        heat: 3,
      },
    ]);
    resolveNodeCanonicalUnitStats('atlas-as7-d');
    expect(mockCalculateUnitBV).toHaveBeenCalledTimes(5);
  });

  it('enforces bounded eviction on assigned BV memoization without unbounded growth', () => {
    const db = getSQLiteService().getDatabase();
    const baseInf = getNodeCanonicalUnitService().getByIdSync(
      'infantry:aa-jump-infantry-292nd-league-regulars',
    )!;

    // Insert 140 distinct validated payloads (> 128 bounded assigned-cache limit) and resolve all of them.
    const count = 140;
    for (let i = 0; i < count; i++) {
      const id = `custom-evict-${i}`;
      const payload = {
        ...baseInf,
        id,
        chassis: `Evict Infantry ${i}`,
      };
      writeCampaignUnitConstruction(db, {
        campaignId: 'camp-evict',
        unitId: `roster-${i}`,
        unitRef: `infantry:${id}`,
        unitSource: 'canonical',
        data: JSON.stringify(payload),
      });
    }

    for (let i = 0; i < count; i++) {
      expect(
        resolveNodeCanonicalUnitStats(`infantry:custom-evict-${i}`, {
          campaignId: 'camp-evict',
          rosterUnitId: `roster-${i}`,
        }),
      ).toEqual({ bv: 98, tonnage: 0 });
    }
    expect(mockCalculateUnitBV).toHaveBeenCalledTimes(count);

    // Most recent entry must still be cached (0 additional BV calls).
    expect(
      resolveNodeCanonicalUnitStats(`infantry:custom-evict-${count - 1}`, {
        campaignId: 'camp-evict',
        rosterUnitId: `roster-${count - 1}`,
      }),
    ).toEqual({ bv: 98, tonnage: 0 });
    expect(mockCalculateUnitBV).toHaveBeenCalledTimes(count);

    // Earliest entry (0) must have been evicted -> triggers 1 fresh BV computation.
    expect(
      resolveNodeCanonicalUnitStats('infantry:custom-evict-0', {
        campaignId: 'camp-evict',
        rosterUnitId: 'roster-0',
      }),
    ).toEqual({ bv: 98, tonnage: 0 });
    expect(mockCalculateUnitBV).toHaveBeenCalledTimes(count + 1);
  });

  it('invalidates cached BV on in-place entry mutation, delete/clear, mutable nameMappings, and lower alias map mutations on disposable catalogs', () => {
    const baseAtlas = getNodeCanonicalUnitService().getByIdSync('atlas-as7-d')!;
    const baseCarrier = getNodeCanonicalUnitService().getByIdSync(
      'vehicles:ac-2-carrier',
    )!;
    const aliasedAtlas = cloneJson(baseAtlas) as Record<string, unknown>;
    aliasedAtlas.id = 'probe-alias-atlas';
    aliasedAtlas.equipment = [
      { id: 'Phase4 Exact Alias Weapon', location: 'LEFT_ARM' },
      { id: 'phase4 lower alias weapon', location: 'RIGHT_ARM' },
      { id: 'medium-laser', location: 'CENTER_TORSO' },
    ];
    aliasedAtlas.criticalSlots = {
      ...(aliasedAtlas.criticalSlots as Record<string, unknown>),
      LEFT_ARM: ['Phase4 Exact Alias Weapon', null],
      RIGHT_ARM: ['phase4 lower alias weapon', null],
      CENTER_TORSO: ['Medium Laser', null],
    };

    const temp = makeTempCatalog({
      units: [
        {
          family: 'battlemechs',
          id: 'atlas-as7-d',
          indexTonnage: 100,
          unitJson: cloneJson(baseAtlas) as unknown as Record<string, unknown>,
        },
        {
          family: 'battlemechs',
          id: 'probe-alias-atlas',
          indexTonnage: 100,
          unitJson: aliasedAtlas,
        },
        {
          family: 'vehicles',
          id: 'ac-2-carrier',
          indexTonnage: 60,
          unitJson: cloneJson(baseCarrier) as unknown as Record<
            string,
            unknown
          >,
        },
      ],
    });
    tempDirs.push(temp.baseDir);
    catalogOverride = temp.service;

    // 1. Warm Atlas BV, then mutate existing equipment entry in place.
    const baselineAtlas = resolveNodeCanonicalUnitStats('atlas-as7-d') as {
      bv: number;
      tonnage: number;
    };
    expect(baselineAtlas.bv).toBe(1897);
    const medLaser = loadEquipmentCatalog().get('medium-laser')!;
    medLaser.battleValue = 500;
    const afterEquipInPlace = resolveNodeCanonicalUnitStats('atlas-as7-d') as {
      bv: number;
      tonnage: number;
    };
    expect(afterEquipInPlace.bv).toBe(
      actualBVAdapter.calculateUnitBV(temp.service.getByIdSync('atlas-as7-d')),
    );
    expect(afterEquipInPlace.bv).toBeGreaterThan(baselineAtlas.bv);

    // 2. Warm AC/2 Carrier BV, then mutate existing ammunition entry in place.
    const baselineCarrier = resolveNodeCanonicalUnitStats(
      'vehicles:ac-2-carrier',
    ) as { bv: number; tonnage: number };
    const ac2Ammo = loadAmmunitionCatalog().get('ac-2-ammo')!;
    ac2Ammo.battleValue = 500;
    const afterAmmoInPlace = resolveNodeCanonicalUnitStats(
      'vehicles:ac-2-carrier',
    ) as { bv: number; tonnage: number };
    expect(afterAmmoInPlace.bv).toBe(
      actualBVAdapter.calculateUnitBV(
        temp.service.getByIdSync('vehicles:ac-2-carrier'),
      ),
    );
    expect(afterAmmoInPlace.bv).toBeGreaterThan(baselineCarrier.bv);

    // 3. Equipment catalog .delete() and .clear() must invalidate cached BV.
    loadEquipmentCatalog().delete('medium-laser');
    const afterDelete = resolveNodeCanonicalUnitStats('atlas-as7-d') as {
      bv: number;
      tonnage: number;
    };
    expect(afterDelete.bv).toBe(
      actualBVAdapter.calculateUnitBV(temp.service.getByIdSync('atlas-as7-d')),
    );
    expect(afterDelete.bv).toBeLessThan(afterEquipInPlace.bv);

    loadEquipmentCatalog().clear();
    const afterClear = resolveNodeCanonicalUnitStats('atlas-as7-d') as {
      bv: number;
      tonnage: number;
    };
    expect(afterClear.bv).toBe(
      actualBVAdapter.calculateUnitBV(temp.service.getByIdSync('atlas-as7-d')),
    );
    expect(afterClear.bv).toBeLessThan(afterDelete.bv);

    resetCatalogCache();

    // 4. Warm aliased unit (both custom aliases unresolved), then mutate loadNameMappings()[alias] = ...
    const beforeAlias = resolveNodeCanonicalUnitStats('probe-alias-atlas') as {
      bv: number;
      tonnage: number;
    };
    const nameMappings = loadNameMappings();
    nameMappings['Phase4 Exact Alias Weapon'] = 'medium-laser';
    const afterNameMapping = resolveNodeCanonicalUnitStats(
      'probe-alias-atlas',
    ) as {
      bv: number;
      tonnage: number;
    };
    expect(afterNameMapping.bv).toBe(
      actualBVAdapter.calculateUnitBV(
        temp.service.getByIdSync('probe-alias-atlas'),
      ),
    );
    expect(afterNameMapping.bv).toBeGreaterThan(beforeAlias.bv);

    // 5. Mutate lower alias map via .set(), then .delete().
    const lowerMappings = getLowerMappingsCache();
    expect(lowerMappings).not.toBeNull();
    lowerMappings!.set('phase4 lower alias weapon', 'medium-laser');
    const afterLowerSet = resolveNodeCanonicalUnitStats(
      'probe-alias-atlas',
    ) as {
      bv: number;
      tonnage: number;
    };
    expect(afterLowerSet.bv).toBe(
      actualBVAdapter.calculateUnitBV(
        temp.service.getByIdSync('probe-alias-atlas'),
      ),
    );
    expect(afterLowerSet.bv).toBeGreaterThan(afterNameMapping.bv);

    lowerMappings!.delete('phase4 lower alias weapon');
    const afterLowerDelete = resolveNodeCanonicalUnitStats(
      'probe-alias-atlas',
    ) as {
      bv: number;
      tonnage: number;
    };
    expect(afterLowerDelete.bv).toBe(afterNameMapping.bv);
  });

  it('does not eagerly load the ammunition catalog when capturing equipment dependency state after equipment init', () => {
    resetCatalogCache();
    loadEquipmentCatalog();
    const mapSetSpy = jest.spyOn(Map.prototype, 'set');
    const cache = new ForceUnitBVCache();

    expect(
      cache.getAssignedBV('scope-cold-ammo', '{"id":"x"}'),
    ).toBeUndefined();
    expect(mapSetSpy).not.toHaveBeenCalled();
    expect(getAmmunitionCatalogCache()).toBeNull();
  });

  it('uses NodeCanonicalUnitService entryIndex instead of linearly scanning getIndexSync() on tail hits and misses while preserving getIndexSync/getByIdSync guards', () => {
    const catalog = getNodeCanonicalUnitService();
    const mechIndex = catalog.getIndexSync({ family: 'battlemechs' });
    const tailEntry = mechIndex[mechIndex.length - 1];
    expect(tailEntry).toBeDefined();

    // Warm the unit so BV is cached and we exercise repeated hydrations cleanly.
    const expectedTailStats = resolveNodeCanonicalUnitStats(tailEntry.id);
    expect(expectedTailStats).toEqual({
      bv: actualBVAdapter.calculateUnitBV(catalog.getByIdSync(tailEntry.id)),
      tonnage: tailEntry.tonnage,
    });

    const getIndexSpy = jest.spyOn(catalog, 'getIndexSync');
    const getByIdSpy = jest.spyOn(catalog, 'getByIdSync');
    const indexFindSpy = jest.spyOn(mechIndex, 'find');

    expect(resolveNodeCanonicalUnitStats(tailEntry.id)).toEqual(
      expectedTailStats,
    );
    expect(
      resolveNodeCanonicalUnitStats('nonexistent-tail-scan-probe'),
    ).toEqual({
      missingUnit: {
        family: 'battlemechs',
        id: 'nonexistent-tail-scan-probe',
      },
    });

    expect(getIndexSpy).toHaveBeenCalledTimes(2);
    expect(getByIdSpy).toHaveBeenCalledTimes(1);
    expect(indexFindSpy).not.toHaveBeenCalled();
  });

  it('guards against stale entryIndex reads when getIndexSync() returns a replaced array, supports custom mocks without getIndexEntrySync, and preserves duplicate first-win semantics', () => {
    const realAtlas = getNodeCanonicalUnitService().getByIdSync('atlas-as7-d')!;
    const catalog = getNodeCanonicalUnitService();

    // Prime the live battlemechs index and entryIndex.
    const liveIndex = catalog.getIndexSync({ family: 'battlemechs' });
    const liveAtlasEntry = liveIndex.find((e) => e.id === 'atlas-as7-d')!;
    expect(liveAtlasEntry).toBeDefined();
    expect(resolveNodeCanonicalUnitStats('atlas-as7-d')).toEqual({
      bv: 1897,
      tonnage: 100,
    });

    // 1. If getIndexSync() is spied/replaced to return an empty array, entryIndex must NOT return a stale row.
    jest.spyOn(catalog, 'getIndexSync').mockReturnValueOnce([]);
    expect(resolveNodeCanonicalUnitStats('atlas-as7-d')).toEqual({
      missingUnit: { family: 'battlemechs', id: 'atlas-as7-d' },
    });

    // 2. If getIndexSync() returns a different array with overridden live index tonnage, that array wins.
    jest
      .spyOn(catalog, 'getIndexSync')
      .mockReturnValueOnce([{ ...liveAtlasEntry, tonnage: 77 }]);
    expect(resolveNodeCanonicalUnitStats('atlas-as7-d')).toEqual({
      bv: 1897,
      tonnage: 77,
    });

    // 3. Partial custom mock catalog that only implements getIndexSync + getByIdSync must fall back cleanly.
    const partialMock = {
      getIndexSync: jest.fn(() => [{ ...liveAtlasEntry, tonnage: 84 }]),
      getByIdSync: jest.fn(() => realAtlas),
    };
    catalogOverride = partialMock as unknown as NodeCanonicalUnitService;
    expect(resolveNodeCanonicalUnitStats('atlas-as7-d')).toEqual({
      bv: 1897,
      tonnage: 84,
    });
    expect(partialMock.getIndexSync).toHaveBeenCalledTimes(1);
    expect(partialMock.getByIdSync).toHaveBeenCalledTimes(1);

    // 4. Duplicate IDs in on-disk index.json must preserve first-win semantics and live index tonnage.
    const dupBaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mek-dup-entry-'));
    tempDirs.push(dupBaseDir);
    const familyDir = path.join(
      dupBaseDir,
      'public',
      'data',
      'units',
      'battlemechs',
    );
    fs.mkdirSync(familyDir, { recursive: true });
    fs.writeFileSync(
      path.join(familyDir, 'atlas.json'),
      JSON.stringify(realAtlas),
      'utf-8',
    );
    fs.writeFileSync(
      path.join(familyDir, 'index.json'),
      JSON.stringify({
        version: 'dup-first-win-v1',
        generatedAt: '2026-12-14T00:00:00.000Z',
        totalUnits: 2,
        units: [
          {
            id: 'atlas-as7-d',
            chassis: 'Atlas',
            model: 'AS7-D',
            tonnage: 91,
            techBase: 'INNER_SPHERE',
            year: 3025,
            path: 'atlas.json',
          },
          {
            id: 'atlas-as7-d',
            chassis: 'Atlas',
            model: 'AS7-D',
            tonnage: 45,
            techBase: 'INNER_SPHERE',
            year: 3025,
            path: 'atlas.json',
          },
        ],
      }),
      'utf-8',
    );
    catalogOverride = new NodeCanonicalUnitService(dupBaseDir);
    expect(resolveNodeCanonicalUnitStats('atlas-as7-d')).toEqual({
      bv: 1897,
      tonnage: 91,
    });
  });
});
