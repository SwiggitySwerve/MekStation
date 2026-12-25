import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import type {
  ICanonicalUnitService,
  IFullUnit,
} from '@/services/units/CanonicalUnitService';
import type {
  IUnitIndexEntry,
  IUnitQueryCriteria,
  UnitFamily,
  UnitLookupOptions,
} from '@/types/unit/UnitIndex';

import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { TechBase } from '@/types/enums/TechBase';
import { WeightClass } from '@/types/enums/WeightClass';
import { Era } from '@/types/temporal/Era';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';

import { prewarmCatalogBV } from '../bvCatalogPrewarmer';

jest.mock('@/utils/construction/bvAdapter', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/construction/bvAdapter')
  >('@/utils/construction/bvAdapter');
  return {
    ...actual,
    calculateUnitBV: jest.fn((source: unknown) =>
      actual.calculateUnitBV(source),
    ),
  };
});

const actualCalculateUnitBV = jest.requireActual<
  typeof import('@/utils/construction/bvAdapter')
>('@/utils/construction/bvAdapter').calculateUnitBV;

function tempRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'bv-prewarmer-proof-'));
}

function writeReport(
  filePath: string,
  entries: Array<{
    unitId: string;
    calculatedBV: unknown;
    family?: UnitFamily;
  }>,
): void {
  fs.writeFileSync(filePath, JSON.stringify({ allResults: entries }), 'utf8');
}

function fixtureEntry(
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
    filePath: `/units/${id}.json`,
    ...overrides,
  };
}

function unusedCatalogService(): ICanonicalUnitService {
  return {
    getIndex: async (): Promise<readonly IUnitIndexEntry[]> => [],
    getById: jest.fn(
      async (
        _id: string,
        _options?: UnitLookupOptions,
      ): Promise<IFullUnit | null> => null,
    ),
    getByIds: async (_ids: string[]): Promise<IFullUnit[]> => [],
    query: async (
      _criteria: IUnitQueryCriteria,
    ): Promise<readonly IUnitIndexEntry[]> => [],
  };
}

function fakeFullUnit(id: string, unitType = 'BattleMech'): IFullUnit {
  return {
    id,
    chassis: id,
    variant: 'Prime',
    tonnage: 50,
    techBase: 'INNER_SPHERE',
    era: 'CLAN_INVASION',
    unitType,
  };
}

describe('prewarmCatalogBV public report and cache boundaries', () => {
  afterEach(() => {
    jest
      .mocked(calculateUnitBV)
      .mockReset()
      .mockImplementation((source: unknown) => actualCalculateUnitBV(source));
  });

  it('surfaces fallback calculation errors instead of recording zero BV', async () => {
    const service = unusedCatalogService();
    jest
      .mocked(service.getById)
      .mockRejectedValue(new Error('Missing required BV fact: movement'));
    await expect(
      prewarmCatalogBV([fixtureEntry('invalid-design')], service, 'test', {
        bvReportPath: 'does-not-exist.json',
        skipCache: true,
      }),
    ).rejects.toThrow(/movement/);
  });

  it('reads fresh report values even when index version and count are unchanged', async () => {
    const root = tempRoot();
    const service = unusedCatalogService();
    const first = fixtureEntry('fixture-alpha');
    const second = fixtureEntry('fixture-bravo');
    const catalog: readonly IUnitIndexEntry[] = [first, second];

    try {
      const reportPath = path.join(root, 'fixture-report.json');
      const cachePath = path.join(root, 'fixture-cache.json');

      writeReport(reportPath, [
        { unitId: first.id, calculatedBV: 101 },
        { unitId: second.id, calculatedBV: 202 },
      ]);
      const initial = await prewarmCatalogBV(catalog, service, 'catalog-v1', {
        bvReportPath: reportPath,
        cacheFilePath: cachePath,
      });

      expect(initial.fromCache).toBe(false);
      expect(initial.source).toBe('report');
      expect(initial.catalog.map((entry) => entry.bv)).toEqual([101, 202]);
      expect(fs.existsSync(cachePath)).toBe(false);

      writeReport(reportPath, [
        { unitId: first.id, calculatedBV: 303 },
        { unitId: second.id, calculatedBV: 404 },
      ]);
      const cacheHit = await prewarmCatalogBV(catalog, service, 'catalog-v1', {
        bvReportPath: reportPath,
        cacheFilePath: cachePath,
      });

      expect(cacheHit.fromCache).toBe(false);
      expect(cacheHit.source).toBe('report');
      expect(cacheHit.catalog.map((entry) => entry.bv)).toEqual([303, 404]);

      const versionMiss = await prewarmCatalogBV(
        catalog,
        service,
        'catalog-v2',
        {
          bvReportPath: reportPath,
          cacheFilePath: cachePath,
        },
      );

      expect(versionMiss.fromCache).toBe(false);
      expect(versionMiss.source).toBe('report');
      expect(versionMiss.catalog.map((entry) => entry.bv)).toEqual([303, 404]);

      const countMiss = await prewarmCatalogBV(
        catalog.slice(0, 1),
        service,
        'catalog-v2',
        {
          bvReportPath: reportPath,
          cacheFilePath: cachePath,
        },
      );

      expect(countMiss.fromCache).toBe(false);
      expect(countMiss.source).toBe('report');
      expect(countMiss.catalog.map((entry) => entry.bv)).toEqual([303]);
      expect(service.getById).not.toHaveBeenCalled();
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
  it('ignores an old disk total and computes current pinned Java Atlas BV', async () => {
    const root = tempRoot(),
      service = getNodeCanonicalUnitService();
    const entry = service
      .getIndexSync()
      .find((unit) => unit.id === 'atlas-as7-d');
    expect(entry).toBeDefined();
    try {
      const cacheFilePath = path.join(root, 'stale.json');
      fs.writeFileSync(
        cacheFilePath,
        JSON.stringify({
          catalogVersion: '1.0.0',
          catalogTotalUnits: 1,
          bvByUnitId: { 'atlas-as7-d': 1 },
        }),
      );
      const result = await prewarmCatalogBV([entry!], service, '1.0.0', {
        cacheFilePath,
        bvReportPath: path.join(root, 'missing-report.json'),
      });
      expect(result.fromCache).toBe(false);
      expect(result.catalog[0].bv).toBe(1897);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('ignores an implicit validation-output/bv-validation-report.json during automatic prewarming', async () => {
    const root = tempRoot();
    const service = getNodeCanonicalUnitService();
    const entry = service
      .getIndexSync()
      .find((unit) => unit.id === 'atlas-as7-d');
    expect(entry).toBeDefined();

    const defaultReportDir = path.join(root, 'validation-output');
    fs.mkdirSync(defaultReportDir, { recursive: true });
    writeReport(path.join(defaultReportDir, 'bv-validation-report.json'), [
      { unitId: 'atlas-as7-d', calculatedBV: 1 },
    ]);

    const cwdSpy = jest.spyOn(process, 'cwd').mockReturnValue(root);
    try {
      const automatic = await prewarmCatalogBV([entry!], service, '1.0.0');
      expect(automatic.fromCache).toBe(false);
      expect(automatic.source).toBe('fallback');
      expect(automatic.populated).toBe(1);
      expect(automatic.skipped).toBe(0);
      expect(automatic.catalog[0].bv).toBe(1897);

      const blankOverride = await prewarmCatalogBV([entry!], service, '1.0.0', {
        bvReportPath: '   ',
      });
      expect(blankOverride.source).toBe('fallback');
      expect(blankOverride.catalog[0].bv).toBe(1897);
    } finally {
      cwdSpy.mockRestore();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('disambiguates duplicate ids across families via family-qualified definitions', async () => {
    const service = getNodeCanonicalUnitService();
    const allEntries = service.getIndexSync({ family: 'all' });
    const mechTomahawk = allEntries.find(
      (unit) => unit.id === 'tomahawk-c' && unit.family === undefined,
    );
    const aeroTomahawk = allEntries.find(
      (unit) => unit.id === 'tomahawk-c' && unit.family === 'aerospace',
    );
    const sampleVehicle = allEntries.find((unit) => unit.family === 'vehicles');

    expect(mechTomahawk).toBeDefined();
    expect(aeroTomahawk).toBeDefined();
    expect(sampleVehicle).toBeDefined();

    const mechDef = await service.getById('tomahawk-c', {
      family: 'battlemechs',
    });
    const aeroDef = await service.getById('tomahawk-c', {
      family: 'aerospace',
    });
    const vehicleDef = await service.getById(sampleVehicle!.id, {
      family: 'vehicles',
    });

    const expectedMechBV = actualCalculateUnitBV(mechDef);
    const expectedAeroBV = actualCalculateUnitBV(aeroDef);
    const expectedVehicleBV = actualCalculateUnitBV(vehicleDef);
    expect(expectedMechBV).not.toBe(expectedAeroBV);

    const result = await prewarmCatalogBV(
      [mechTomahawk!, aeroTomahawk!, sampleVehicle!],
      service,
      '1.0.0',
    );

    expect(result.source).toBe('fallback');
    expect(result.populated).toBe(3);
    expect(result.skipped).toBe(0);
    expect(result.catalog.map((unit) => unit.bv)).toEqual([
      expectedMechBV,
      expectedAeroBV,
      expectedVehicleBV,
    ]);
  });

  it('keeps explicit report overrides scoped to matching families for duplicate ids', async () => {
    const root = tempRoot();
    const service = getNodeCanonicalUnitService();
    const allEntries = service.getIndexSync({ family: 'all' });
    const mechTomahawk = allEntries.find(
      (unit) => unit.id === 'tomahawk-c' && unit.family === undefined,
    )!;
    const aeroTomahawk = allEntries.find(
      (unit) => unit.id === 'tomahawk-c' && unit.family === 'aerospace',
    )!;
    const expectedMechBV = actualCalculateUnitBV(
      await service.getById('tomahawk-c', { family: 'battlemechs' }),
    );
    const expectedAeroBV = actualCalculateUnitBV(
      await service.getById('tomahawk-c', { family: 'aerospace' }),
    );

    try {
      const bareReportPath = path.join(root, 'bare-report.json');
      writeReport(bareReportPath, [
        { unitId: 'tomahawk-c', calculatedBV: 999 },
      ]);
      const bareResult = await prewarmCatalogBV(
        [mechTomahawk, aeroTomahawk],
        service,
        '1.0.0',
        { bvReportPath: bareReportPath },
      );

      expect(bareResult.source).toBe('mixed');
      expect(bareResult.populated).toBe(2);
      expect(bareResult.skipped).toBe(0);
      expect(bareResult.catalog[0].bv).toBe(999);
      expect(bareResult.catalog[1].bv).toBe(expectedAeroBV);

      const qualifiedReportPath = path.join(root, 'qualified-report.json');
      writeReport(qualifiedReportPath, [
        { unitId: 'aerospace:tomahawk-c', calculatedBV: 777 },
      ]);
      const qualifiedResult = await prewarmCatalogBV(
        [mechTomahawk, aeroTomahawk],
        service,
        '1.0.0',
        { bvReportPath: qualifiedReportPath },
      );

      expect(qualifiedResult.source).toBe('mixed');
      expect(qualifiedResult.catalog[0].bv).toBe(expectedMechBV);
      expect(qualifiedResult.catalog[1].bv).toBe(777);

      const familyFieldReportPath = path.join(root, 'family-field-report.json');
      writeReport(familyFieldReportPath, [
        { unitId: 'tomahawk-c', family: 'aerospace', calculatedBV: 654 },
      ]);
      const familyFieldResult = await prewarmCatalogBV(
        [mechTomahawk, aeroTomahawk],
        service,
        '1.0.0',
        { bvReportPath: familyFieldReportPath },
      );

      expect(familyFieldResult.source).toBe('mixed');
      expect(familyFieldResult.catalog[0].bv).toBe(expectedMechBV);
      expect(familyFieldResult.catalog[1].bv).toBe(654);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('passes family-qualified lookup options for qualified ids and inferred non-mech unitTypes', async () => {
    const service = unusedCatalogService();
    jest.mocked(calculateUnitBV).mockReturnValue(420);
    jest
      .mocked(service.getById)
      .mockResolvedValue(fakeFullUnit('tomahawk-c', 'Aerospace'));

    const qualifiedIdEntry = fixtureEntry('aerospace:tomahawk-c', {
      unitType: UnitType.AEROSPACE,
    });
    const inferredFamilyEntry = fixtureEntry('tomahawk-c', {
      unitType: UnitType.AEROSPACE,
    });
    const result = await prewarmCatalogBV(
      [qualifiedIdEntry, inferredFamilyEntry],
      service,
      'test',
    );

    expect(result.catalog.map((u) => u.bv)).toEqual([420, 420]);
    expect(service.getById).toHaveBeenCalledTimes(1);
    expect(service.getById).toHaveBeenCalledWith('tomahawk-c', {
      family: 'aerospace',
    });
  });

  it('preserves legitimate zero BV from explicit reports and live calculations', async () => {
    const root = tempRoot();
    const reportService = unusedCatalogService();
    const liveService = unusedCatalogService();
    jest.mocked(calculateUnitBV).mockImplementation(() => -0);

    try {
      const reportPath = path.join(root, 'zero-report.json');
      writeReport(reportPath, [{ unitId: 'zero-carcass', calculatedBV: 0 }]);

      const fromReport = await prewarmCatalogBV(
        [fixtureEntry('zero-carcass')],
        reportService,
        'test',
        { bvReportPath: reportPath },
      );

      expect(fromReport.source).toBe('report');
      expect(fromReport.populated).toBe(1);
      expect(fromReport.skipped).toBe(0);
      expect(Object.is(fromReport.catalog[0].bv, 0)).toBe(true);
      expect(reportService.getById).not.toHaveBeenCalled();

      jest
        .mocked(liveService.getById)
        .mockResolvedValue(fakeFullUnit('zero-live'));
      const entry = fixtureEntry('zero-live');
      const fromLive = await prewarmCatalogBV([entry, entry], liveService, '1');

      expect(fromLive.source).toBe('fallback');
      expect(fromLive.populated).toBe(2);
      expect(fromLive.skipped).toBe(0);
      expect(Object.is(fromLive.catalog[0].bv, 0)).toBe(true);
      expect(Object.is(fromLive.catalog[1].bv, 0)).toBe(true);
      expect(liveService.getById).toHaveBeenCalledTimes(1);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('marks missing definitions and invalid BV values as unavailable instead of zero', async () => {
    const root = tempRoot();
    const missingService = unusedCatalogService();
    const invalidLiveService = unusedCatalogService();

    try {
      const staleMissingEntry = fixtureEntry('absent-unit', { bv: 500 });
      const missingResult = await prewarmCatalogBV(
        [staleMissingEntry],
        missingService,
        'test',
      );

      expect(missingResult.source).toBe('fallback');
      expect(missingResult.populated).toBe(0);
      expect(missingResult.skipped).toBe(1);
      expect(missingResult.catalog[0].bv).toBeUndefined();
      expect('bv' in missingResult.catalog[0]).toBe(false);
      expect(staleMissingEntry.bv).toBe(500);

      const badReportPath = path.join(root, 'invalid-report.json');
      writeReport(badReportPath, [
        { unitId: 'neg-unit', calculatedBV: -5 },
        { unitId: 'null-unit', calculatedBV: null },
        { unitId: 'str-unit', calculatedBV: '120' },
        { unitId: 'unrelated-unit', calculatedBV: 400 },
      ]);
      const badReportResult = await prewarmCatalogBV(
        [
          fixtureEntry('neg-unit'),
          fixtureEntry('null-unit'),
          fixtureEntry('str-unit'),
          fixtureEntry('constructor'),
        ],
        missingService,
        'test',
        { bvReportPath: badReportPath },
      );

      expect(badReportResult.source).toBe('fallback');
      expect(badReportResult.populated).toBe(0);
      expect(badReportResult.skipped).toBe(4);
      for (const item of badReportResult.catalog) {
        expect(item.bv).toBeUndefined();
        expect('bv' in item).toBe(false);
      }

      jest
        .mocked(invalidLiveService.getById)
        .mockResolvedValue(fakeFullUnit('bad-bv-unit'));
      jest
        .mocked(calculateUnitBV)
        .mockReturnValueOnce(Number.NaN)
        .mockReturnValueOnce(-10)
        .mockReturnValueOnce(Number.POSITIVE_INFINITY);
      const invalidLive = await prewarmCatalogBV(
        [
          fixtureEntry('nan-unit'),
          fixtureEntry('negative-unit'),
          fixtureEntry('inf-unit'),
        ],
        invalidLiveService,
        'test',
      );

      expect(invalidLive.populated).toBe(0);
      expect(invalidLive.skipped).toBe(3);
      for (const item of invalidLive.catalog) {
        expect(item.bv).toBeUndefined();
        expect('bv' in item).toBe(false);
      }
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('reports progress at cadence and final index without mutating input entries', async () => {
    const service = unusedCatalogService();
    jest.mocked(calculateUnitBV).mockReturnValue(250);
    jest
      .mocked(service.getById)
      .mockImplementation(async (id) => fakeFullUnit(id));

    const inputs = [fixtureEntry('u1'), fixtureEntry('u2'), fixtureEntry('u3')];
    const progressCalls: Array<[number, number]> = [];
    const result = await prewarmCatalogBV(inputs, service, 'test', {
      progressEveryN: 2,
      onProgress: (processed, total) => {
        progressCalls.push([processed, total]);
      },
    });

    expect(progressCalls).toEqual([
      [2, 3],
      [3, 3],
    ]);
    expect(inputs.every((item) => item.bv === undefined)).toBe(true);
    expect(result.catalog.map((item) => item.bv)).toEqual([250, 250, 250]);
  });

  it('trims padded explicit report paths, prevents vehicles rows from applying to BattleMechs, and isolates per-family computed cache', async () => {
    const root = tempRoot();
    const service = unusedCatalogService();
    jest
      .mocked(service.getById)
      .mockImplementation(async (id, options) =>
        fakeFullUnit(
          `${options?.family ?? 'battlemechs'}:${id}`,
          options?.family === 'vehicles' ? 'Vehicle' : 'BattleMech',
        ),
      );
    jest.mocked(calculateUnitBV).mockImplementation((source) => {
      const id = (source as { id?: string }).id;
      if (id === 'battlemechs:shared-id') return 1111;
      if (id === 'vehicles:shared-id') return 2222;
      return 3333;
    });

    try {
      const reportPath = path.join(root, 'vehicles-only-report.json');
      writeReport(reportPath, [
        { unitId: 'shared-id', family: 'vehicles', calculatedBV: 500 },
        { unitId: 'battlemechs:alias-mech', calculatedBV: 1234 },
      ]);

      const mechShared = fixtureEntry('shared-id');
      const vehicleShared = fixtureEntry('shared-id', {
        family: 'vehicles',
        unitType: UnitType.VEHICLE,
      });
      const aliasMech = fixtureEntry('alias-mech');

      const withReport = await prewarmCatalogBV(
        [mechShared, vehicleShared, aliasMech],
        service,
        'test',
        { bvReportPath: `  ${reportPath}  ` },
      );

      expect(withReport.source).toBe('mixed');
      expect(withReport.catalog.map((e) => e.bv)).toEqual([1111, 500, 1234]);

      // Live fallback with duplicate id across families must not reuse BattleMech cache for Vehicle.
      const liveOnly = await prewarmCatalogBV(
        [mechShared, vehicleShared],
        service,
        'test',
      );
      expect(liveOnly.source).toBe('fallback');
      expect(liveOnly.catalog.map((e) => e.bv)).toEqual([1111, 2222]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
