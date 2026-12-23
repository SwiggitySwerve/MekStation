import { resetEquipmentLoader } from '../../../packages/engine/src/services/equipment/EquipmentLoaderService';
import {
  getEquipmentLookupService,
  resetEquipmentLookupService,
} from '../../../packages/engine/src/services/equipment/EquipmentLookupService';
import {
  getEquipmentRegistry,
  resetEquipmentRegistry,
} from '../../../packages/engine/src/services/equipment/EquipmentRegistry';
import vehicles from '../../../packages/engine/src/services/units/handlers/__tests__/fixtures/vehicle-handler-locations.pinned-sources.json';
import {
  initializeUnitTypeHandlers,
  resetHandlerInitialization,
} from '../../../packages/engine/src/services/units/handlers/initializeHandlers';
import {
  getUnitTypeRegistry,
  resetUnitTypeRegistry,
} from '../../../packages/engine/src/services/units/UnitTypeRegistry';
import { UnitType } from '../../../packages/engine/src/types/unit/BattleMechInterfaces';
import pinnedVTOL from '../../__tests__/fixtures/unit-construction-weights-vtol.pinned.json';
import {
  buildWeightReport,
  captureConstructionWeights,
  compareHandlerWeight,
  type ILocalWeights,
} from '../unit-construction-weights';

// Equipment catalog reads public/data/equipment/official from disk under jsdom.
jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      jest
        .requireActual('node:fs')
        .readFileSync(
          jest
            .requireActual('node:path')
            .join(process.cwd(), 'public/data/equipment/official', file),
          'utf8',
        ),
    ),
}));

const fixture = <T extends { path: string }>(
  rows: readonly T[],
  name: string,
) => rows.find((row) => row.path.endsWith(name)) as T;

const sha = 'a'.repeat(64);
const vehicleRef = (
  path: string,
  terms: Record<string, number>,
  total: number,
  concreteFamily = 'Tank',
) => ({
  path,
  sha256: sha,
  concreteFamily,
  battleValue: {
    total: 100,
    aggregates: { defensiveValue: 60, offensiveValue: 40 },
  },
  construction: {
    valid: true,
    weightTerms: terms,
    weightTotal: total,
  },
});

beforeEach(async () => {
  resetHandlerInitialization();
  resetUnitTypeRegistry();
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

afterEach(() => {
  jest.restoreAllMocks();
  resetEquipmentLookupService();
  resetEquipmentRegistry();
  resetEquipmentLoader();
  resetHandlerInitialization();
  resetUnitTypeRegistry();
});

describe('compareHandlerWeight precision and discrepancy detection', () => {
  const tankCtx = { tonnage: 95, unitType: UnitType.VEHICLE } as const;
  const vtolCtx = { tonnage: 30, unitType: UnitType.VTOL } as const;

  test('matches exact hundredths allocation for whole, fractional, sub-hundredth, and decimal-tie source mass', () => {
    expect(compareHandlerWeight(95, 95, tankCtx)).toEqual({
      ours: 95,
      expected: 95,
      sourceExact: 95,
      delta: 0,
      sourceDelta: 0,
      precision: 'ton-hundredths',
      status: 'exact',
    });
    expect(compareHandlerWeight(0.1 + 0.2, 0.3, vtolCtx)).toMatchObject({
      ours: 0.3,
      expected: 0.3,
      delta: 0,
      precision: 'ton-hundredths',
      status: 'exact',
    });
    const belowTie = compareHandlerWeight(95.004, 95, tankCtx);
    expect(belowTie).toMatchObject({
      ours: 95,
      expected: 95,
      sourceExact: 95.004,
      delta: 0,
      precision: 'ton-hundredths',
      status: 'exact',
    });
    expect(belowTie.sourceDelta).toBeCloseTo(-0.004, 9);

    const atTie = compareHandlerWeight(95.005, 95.01, tankCtx);
    expect(atTie).toMatchObject({
      ours: 95.01,
      expected: 95.01,
      sourceExact: 95.005,
      delta: 0,
      precision: 'ton-hundredths',
      status: 'exact',
    });
    expect(atTie.sourceDelta).toBeCloseTo(0.005, 9);
  });

  test('never masks sub-1% handler remeasurement discrepancies', () => {
    // 0.01 t on a 95 t tank is 0.0105% (far below 1%), yet MUST be 'different'.
    const offByHundredth = compareHandlerWeight(95, 95.01, tankCtx);
    expect(offByHundredth.status).toBe('different');
    expect(offByHundredth.delta).toBeCloseTo(0.01, 9);

    // 0.5 t on a 95 t tank is 0.526% (< 1%), yet MUST be 'different'.
    const offByHalfTon = compareHandlerWeight(95, 94.5, tankCtx);
    expect(offByHalfTon.status).toBe('different');
    expect(offByHalfTon.delta).toBeCloseTo(-0.5, 9);

    // Unrounded handler return (95.004 instead of 95) breaks contract precision.
    const unrounded = compareHandlerWeight(95.004, 95.004, tankCtx);
    expect(unrounded.status).toBe('different');
    expect(unrounded.delta).toBeCloseTo(0.004, 9);

    // Wrong tie direction (95 instead of 95.01 for 95.005) MUST be 'different'.
    const wrongTie = compareHandlerWeight(95.005, 95, tankCtx);
    expect(wrongTie.status).toBe('different');
    expect(wrongTie.delta).toBeCloseTo(-0.01, 9);
  });

  test('classifies nonfinite, thrown, and source-unavailable handler outputs honestly', () => {
    expect(compareHandlerWeight(95, Number.NaN, tankCtx)).toMatchObject({
      ours: null,
      expected: 95,
      sourceExact: 95,
      delta: null,
      sourceDelta: null,
      status: 'nonfinite-local',
    });
    expect(
      compareHandlerWeight(95, undefined, tankCtx, 'handler failed'),
    ).toEqual({
      ours: null,
      expected: 95,
      sourceExact: 95,
      delta: null,
      sourceDelta: null,
      precision: 'ton-hundredths',
      status: 'failed-local',
      error: 'handler failed',
    });
    expect(compareHandlerWeight(undefined, 42, tankCtx)).toMatchObject({
      ours: 42,
      expected: null,
      sourceExact: null,
      delta: null,
      sourceDelta: null,
      status: 'different',
      error: expect.stringContaining('42'),
    });
  });
});

describe('buildWeightReport enforces combat handler comparison without inflating coverage', () => {
  const puma = fixture(vehicles.rows, 'Puma Assault Tank PAT-001.blk');
  const marten = pinnedVTOL.rows[0];
  const pumaPath = 'vehicles/puma.blk';
  const martenPath = 'vehicles/marten.blk';

  test('exact handlerWeight passes without inflating term or component coverage counts', () => {
    const fact = captureConstructionWeights(
      { path: pumaPath },
      Buffer.from(puma.content),
    ) as ILocalWeights;
    expect(fact.handlerWeight?.status).toBe('exact');
    const report = buildWeightReport(
      [{ path: pumaPath, sha256: sha, constructionWeights: fact }] as never,
      [vehicleRef(pumaPath, fact.terms, fact.total!)],
      ['vehicles'],
    );
    expect(report.ok).toBe(true);
    expect(report.rows[0].status).toBe('matched');
    expect(report.rows[0].handlerWeight).toEqual(fact.handlerWeight);
    // terms.compared = additive Java terms + weightTotal ONLY (never +1 for handlerWeight).
    const expectedCompared = Object.keys(fact.terms).length + 1;
    expect(report.byFamily.vehicles.terms.compared).toBe(expectedCompared);
    expect(report.byFamily.vehicles.terms.exact).toBe(expectedCompared);
    expect(report.byComponent.vehicles).not.toHaveProperty('handlerWeight');
  });

  const spyHandlerWeight = (unitType: UnitType.VEHICLE | UnitType.VTOL) => {
    initializeUnitTypeHandlers();
    const handler = getUnitTypeRegistry().getHandler(unitType);
    if (!handler) throw new Error(`Missing handler for ${unitType}`);
    return jest.spyOn(handler, 'calculateWeight');
  };

  test('a 0.01 t discrepant VehicleUnitHandler.calculateWeight fails the report while keeping exact terms intact', () => {
    spyHandlerWeight(UnitType.VEHICLE).mockReturnValue(95.01);
    const fact = captureConstructionWeights(
      { path: pumaPath },
      Buffer.from(puma.content),
    ) as ILocalWeights;
    expect(fact.total).toBe(95);
    expect(fact.handlerWeight).toMatchObject({
      ours: 95.01,
      expected: 95,
      sourceExact: 95,
      status: 'different',
    });
    const report = buildWeightReport(
      [{ path: pumaPath, sha256: sha, constructionWeights: fact }] as never,
      [vehicleRef(pumaPath, fact.terms, 95)],
      ['vehicles'],
    );
    expect(report.ok).toBe(false);
    expect(report.rows[0].status).toBe('different');
    expect(report.errors).toContain(`different: ${pumaPath}`);
    expect(report.rows[0].total?.status).toBe('exact');
    expect(report.rows[0].terms.every((t) => t.status === 'exact')).toBe(true);
    expect(report.rows[0].handlerWeight?.status).toBe('different');
  });

  test('a 0.01 t discrepant VTOLUnitHandler.calculateWeight fails the report while keeping different Java terms intact', () => {
    spyHandlerWeight(UnitType.VTOL).mockReturnValue(13.51);
    const fact = captureConstructionWeights(
      { path: martenPath },
      Buffer.from(marten.content),
    ) as ILocalWeights;
    expect(fact.total).toBe(13.5);
    expect(fact.handlerWeight).toMatchObject({
      ours: 13.51,
      expected: 13.5,
      sourceExact: 13.5,
      status: 'different',
    });
    // Also perturb one Java reference term so we verify existing 'different' term reporting stays intact.
    const refTerms = {
      ...fact.terms,
      getWeightEngine: fact.terms.getWeightEngine + 2,
    };
    const report = buildWeightReport(
      [{ path: martenPath, sha256: sha, constructionWeights: fact }] as never,
      [vehicleRef(martenPath, refTerms, 13.5, 'VTOL')],
      ['vehicles'],
    );
    expect(report.ok).toBe(false);
    expect(report.rows[0].status).toBe('different');
    expect(
      report.rows[0].terms.find((t) => t.key === 'getWeightEngine')?.status,
    ).toBe('different');
    expect(report.rows[0].handlerWeight?.status).toBe('different');
  });

  test('re-verifies handlerWeight numbers inside buildWeightReport so a stale exact status cannot mask discrepancy', () => {
    const report = buildWeightReport(
      [
        {
          path: pumaPath,
          sha256: sha,
          constructionWeights: {
            terms: { getWeightEngine: 25 },
            total: 95,
            handlerWeight: {
              ours: 95.01,
              expected: 95,
              sourceExact: 95,
              delta: 0,
              sourceDelta: 0,
              precision: 'ton-hundredths',
              status: 'exact',
            },
          },
        },
      ] as never,
      [vehicleRef(pumaPath, { getWeightEngine: 25 }, 95)],
      ['vehicles'],
    );
    expect(report.ok).toBe(false);
    expect(report.rows[0].status).toBe('different');
    expect(report.rows[0].handlerWeight?.status).toBe('different');
    expect(report.rows[0].handlerWeight?.delta).toBeCloseTo(0.01, 9);
  });

  test('a throwing handler on a valid source marks failed-local while retaining source terms and total', () => {
    spyHandlerWeight(UnitType.VEHICLE).mockImplementation(() => {
      throw new Error('simulated live handler failure');
    });
    const fact = captureConstructionWeights(
      { path: pumaPath },
      Buffer.from(puma.content),
    ) as ILocalWeights;
    expect(fact.total).toBe(95);
    expect(fact.terms.getWeightEngine).toBe(25);
    expect(fact.handlerWeight).toEqual({
      ours: null,
      expected: 95,
      sourceExact: 95,
      delta: null,
      sourceDelta: null,
      precision: 'ton-hundredths',
      status: 'failed-local',
      error: 'simulated live handler failure',
    });
    const report = buildWeightReport(
      [{ path: pumaPath, sha256: sha, constructionWeights: fact }] as never,
      [vehicleRef(pumaPath, fact.terms, 95)],
      ['vehicles'],
    );
    expect(report.ok).toBe(false);
    expect(report.rows[0].status).toBe('failed-local');
    expect(report.rows[0].total?.status).toBe('exact');
    expect(report.rows[0].handlerWeight?.status).toBe('failed-local');
  });

  test('a nonfinite handler return fails the report as incomplete', () => {
    spyHandlerWeight(UnitType.VTOL).mockReturnValue(Number.NaN);
    const fact = captureConstructionWeights(
      { path: martenPath },
      Buffer.from(marten.content),
    ) as ILocalWeights;
    expect(fact.handlerWeight?.status).toBe('nonfinite-local');
    const report = buildWeightReport(
      [{ path: martenPath, sha256: sha, constructionWeights: fact }] as never,
      [vehicleRef(martenPath, fact.terms, 13.5, 'VTOL')],
      ['vehicles'],
    );
    expect(report.ok).toBe(false);
    expect(report.rows[0].status).toBe('incomplete');
    expect(report.rows[0].handlerWeight?.status).toBe('nonfinite-local');
  });

  test('when source breakdown is unavailable but handler unexpectedly returns a number, preserves missing-local and exposes discrepancy', () => {
    spyHandlerWeight(UnitType.VEHICLE).mockReturnValue(95);
    const unresolved =
      puma.content +
      '\n<Body Equipment>\nUnresolved source mount\n</Body Equipment>\n';
    const fact = captureConstructionWeights(
      { path: pumaPath },
      Buffer.from(unresolved),
    ) as ILocalWeights;
    expect(fact.terms).toEqual({});
    expect(fact.total).toBeUndefined();
    expect(fact.unavailable).toContain('95');
    expect(fact.handlerWeight).toMatchObject({
      ours: 95,
      expected: null,
      sourceExact: null,
      status: 'different',
    });
    const report = buildWeightReport(
      [{ path: pumaPath, sha256: sha, constructionWeights: fact }] as never,
      [vehicleRef(pumaPath, { getWeightEngine: 25 }, 95)],
      ['vehicles'],
    );
    expect(report.ok).toBe(false);
    expect(report.rows[0].status).toBe('missing-local');
    expect(report.byFamily.vehicles.terms.compared).toBe(0);
    expect(report.byFamily.vehicles.terms.missingLocal).toBe(2);
    expect(report.rows[0].handlerWeight?.status).toBe('different');
  });

  test('mixed-tech SuperHeavy dual-turret Omni tank (Gulltoppr) agrees between native source mass and public handler', () => {
    const gulltoppr = fixture(vehicles.rows, 'Gulltoppr OmniMonitor (A).blk');
    const fact = captureConstructionWeights(
      { path: gulltoppr.path.replace('data/mekfiles/', '') },
      Buffer.from(gulltoppr.content),
    ) as ILocalWeights;
    expect('failure' in fact).toBe(false);
    expect(fact.unavailable).toBeUndefined();
    expect(fact.total).toBe(190);
    expect(fact.handlerWeight).toEqual({
      ours: 190,
      expected: 190,
      sourceExact: 190,
      delta: 0,
      sourceDelta: 0,
      precision: 'ton-hundredths',
      status: 'exact',
    });
  });
});
