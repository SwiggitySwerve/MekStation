import * as fs from 'node:fs';
import * as path from 'node:path';

import { resetEquipmentLoader } from '../../../packages/engine/src/services/equipment/EquipmentLoaderService';
import {
  getEquipmentLookupService,
  resetEquipmentLookupService,
} from '../../../packages/engine/src/services/equipment/EquipmentLookupService';
import {
  getEquipmentRegistry,
  resetEquipmentRegistry,
} from '../../../packages/engine/src/services/equipment/EquipmentRegistry';
import { resetHandlerInitialization } from '../../../packages/engine/src/services/units/handlers/initializeHandlers';
import { UnitLoaderService } from '../../../packages/engine/src/services/units/unitLoaderService';
import { resetUnitTypeRegistry } from '../../../packages/engine/src/services/units/UnitTypeRegistry';
import { resetUnitValidationRules } from '../../../packages/engine/src/services/validation/initializeUnitValidation';
import { resetUnitValidationOrchestrator } from '../../../packages/engine/src/services/validation/UnitValidationOrchestrator';
import {
  getMechValidationTonnage,
  projectMechValidation,
} from '../../../packages/engine/src/utils/validation/mechValidationProjection';
import {
  BEHAVIOR_CELL_IDS,
  BEHAVIOR_GOAL_PINS,
  BEHAVIOR_RULE_PINS,
  behaviorLocalSetting,
  evaluateProductionDesign,
  probeAllBehaviorCells,
  probeCellShowUnderweight,
  probeCellSkip,
  type BehaviorCellId,
  type IBehaviorProbeOptions,
  type IValidationOutcome,
} from '../unit-construction-behavior';
import {
  CELL_DESIGN_SPECS,
  type SubtypeDesignSpec,
} from '../unit-construction-behavior-designs';
import {
  compareSettings,
  defaultLocalSetting,
  type ISettingsRow,
  type LocalSettingFn,
} from '../unit-construction-settings';
import acceptance from '../unit-construction-settings-acceptance.json';
import { renderMechCalculations } from '../unit-construction-validity';
import { captureConstructionWeights } from '../unit-construction-weights';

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

const FULL_SKIP_CELLS: readonly (readonly [string, string, BehaviorCellId])[] =
  [
    ['aerospace', 'TestAero', 'aerospace/TestAero'],
    ['aerospace', 'TestSmallCraft', 'aerospace/TestSmallCraft'],
    ['aerospace', 'TestSupportVehicle', 'aerospace/TestSupportVehicle'],
    ['battlearmor', 'TestBattleArmor', 'battlearmor/TestBattleArmor'],
    ['battlemechs', 'TestMek', 'battlemechs/TestMek'],
    ['capital', 'TestAdvancedAerospace', 'capital/TestAdvancedAerospace'],
    ['capital', 'TestSmallCraft', 'capital/TestSmallCraft'],
    ['infantry', 'TestInfantry', 'infantry/TestInfantry'],
    ['protomeks', 'TestProtoMek', 'protomeks/TestProtoMek'],
    ['vehicles', 'TestSupportVehicle', 'vehicles/TestSupportVehicle'],
    ['vehicles', 'TestTank', 'vehicles/TestTank'],
  ];

const APPLICABLE_UNDERWEIGHT_CELLS: readonly (readonly [string, string])[] = [
  ['aerospace', 'TestAero'],
  ['aerospace', 'TestSmallCraft'],
  ['aerospace', 'TestSupportVehicle'],
  ['battlearmor', 'TestBattleArmor'],
  ['battlemechs', 'TestMek'],
  ['capital', 'TestAdvancedAerospace'],
  ['capital', 'TestSmallCraft'],
  ['protomeks', 'TestProtoMek'],
  ['vehicles', 'TestSupportVehicle'],
  ['vehicles', 'TestTank'],
];

const okOutcome = (
  isValid: boolean,
  errors: readonly string[] = isValid ? [] : ['opaque-validation-error'],
  handlerName = 'InjectedHandler',
): IValidationOutcome => ({
  stage: 'ok',
  isValid,
  errors,
  warnings: [],
  handlerName,
});

beforeEach(async () => {
  resetHandlerInitialization();
  resetUnitTypeRegistry();
  resetUnitValidationRules();
  resetUnitValidationOrchestrator();
  await getEquipmentRegistry().initialize();
  await getEquipmentLookupService().initialize();
});

afterEach(() => {
  resetEquipmentLookupService();
  resetEquipmentRegistry();
  resetEquipmentLoader();
  resetHandlerInitialization();
  resetUnitTypeRegistry();
  resetUnitValidationRules();
  resetUnitValidationOrchestrator();
});

describe('pinned Java citations and independent design hygiene', () => {
  test('matches local goalPins in config/reference-policy/derivation.json', () => {
    const raw = fs.readFileSync(
      path.join(process.cwd(), 'config/reference-policy/derivation.json'),
      'utf8',
    );
    const match = /"goalPins"\s*:\s*\{[\s\S]*?\}/.exec(raw);
    expect(match).not.toBeNull();
    const parsed = JSON.parse(`{${match![0]}}`) as {
      goalPins: Record<string, string>;
    };
    expect(BEHAVIOR_GOAL_PINS.megamek).toBe(parsed.goalPins.megamek);
    expect(BEHAVIOR_GOAL_PINS.megameklab).toBe(parsed.goalPins.megameklab);
    expect(BEHAVIOR_GOAL_PINS.mmData).toBe(parsed.goalPins['mm-data']);
    expect(BEHAVIOR_GOAL_PINS.mekhq).toBe(parsed.goalPins.mekhq);
  });

  test('pins every verifier class skip and showUnderweightEntity rule to exact Java file:line', () => {
    expect([...BEHAVIOR_CELL_IDS].sort()).toEqual(
      FULL_SKIP_CELLS.map(([, , id]) => id).sort(),
    );
    for (const [, verifierClass] of FULL_SKIP_CELLS) {
      const skipPin = BEHAVIOR_RULE_PINS.skip[verifierClass];
      expect(skipPin).toBeDefined();
      expect(skipPin.megamekCommit).toBe(BEHAVIOR_GOAL_PINS.megamek);
      expect(skipPin.site).toMatch(/Test\w+\.java:\d+/);
      expect(skipPin.xmlSite).toMatch(
        /TestXMLOption\.java:\d+|UnitVerifierOptions\.xml:\d+/,
      );
      if (verifierClass !== 'TestInfantry') {
        const underPin =
          BEHAVIOR_RULE_PINS.showUnderweightEntity[verifierClass];
        expect(underPin).toBeDefined();
        expect(underPin.megamekCommit).toBe(BEHAVIOR_GOAL_PINS.megamek);
        expect(underPin.site).toMatch(/Test\w+\.java:\d+/);
      }
    }
  });

  test('behavior modules do not import test fixtures or committed unit catalogs', () => {
    for (const file of [
      'scripts/unit-parity/unit-construction-behavior.ts',
      'scripts/unit-parity/unit-construction-behavior-designs.ts',
    ]) {
      const source = fs.readFileSync(path.join(process.cwd(), file), 'utf8');
      expect(source).not.toMatch(/__tests__\/fixtures/);
      expect(source).not.toMatch(/public\/data\/units/);
      expect(source).not.toMatch(/unit-construction-settings-acceptance\.json/);
    }
  });
});

// MegaMek 48fcb2f64 TestEntity.java:301-314,1612-1622. Reuse the same
// source to detect a stale override captured in a cached validation result.
test.each(['battlemechs/TestMek', 'vehicles/TestTank'] as const)(
  '%s applies a construction year only to the requested observation',
  (id) => {
    const [family, verifierClass] = id.split('/');
    const spec = CELL_DESIGN_SPECS[id][0];
    const check = (validationYear?: number) =>
      evaluateProductionDesign({
        family,
        verifierClass,
        spec,
        subtype: spec.subtype,
        variant: 'baseline',
        validationYear,
      });
    expect(check()).toMatchObject({ stage: 'ok', isValid: true, errors: [] });
    const early = check(1900);
    expect(early).toMatchObject({ stage: 'ok', isValid: false });
    expect(early.errors.join(' ')).toMatch(/VAL-BM-011|intro date|introduced/i);
    expect(check(-1)).toMatchObject({ stage: 'ok', isValid: true, errors: [] });
    expect(check(0)).toMatchObject({ stage: 'ok', isValid: true, errors: [] });
    expect(check()).toMatchObject({ stage: 'ok', isValid: true, errors: [] });
  },
);

describe('real production validator probes for skip across all 11 applicable cells', () => {
  test.each(FULL_SKIP_CELLS)(
    '%s/%s observes skip = false through the real production validator',
    (family, verifierClass) => {
      const result = probeCellSkip(family, verifierClass);
      expect(result.status).toBe('observed');
      expect(result.value).toBe(false);
      expect(result.owner).toBeTruthy();
      expect(result.javaPin?.megamekCommit).toBe(BEHAVIOR_GOAL_PINS.megamek);
      expect(result.observations.length).toBeGreaterThanOrEqual(1);
      for (const obs of result.observations) {
        expect(obs.status).toBe('observed');
        expect(obs.observed).toBe(false);
        expect(obs.baseline.stage).toBe('ok');
        expect(obs.baseline.isValid).toBe(true);
        expect(obs.baseline.errors).toEqual([]);
        expect(obs.invalid.stage).toBe('ok');
        expect(obs.invalid.isValid).toBe(false);
        expect(obs.invalid.errors.length).toBeGreaterThan(0);
      }
    },
  );

  test('exercises every concrete subtype inside multi-handler cells', () => {
    expect(
      probeCellSkip('vehicles', 'TestTank').observations.map((o) => o.subtype),
    ).toEqual(['Tank', 'VTOL']);
    expect(
      probeCellSkip('aerospace', 'TestAero').observations.map((o) => o.subtype),
    ).toEqual(['AeroSpaceFighter', 'ConvFighter']);
    expect(
      probeCellSkip('capital', 'TestAdvancedAerospace').observations.map(
        (o) => o.subtype,
      ),
    ).toEqual(['WarShip', 'JumpShip', 'SpaceStation']);
  });
});

describe('real production validator probes for showUnderweightEntity across all 11 cells', () => {
  test.each(APPLICABLE_UNDERWEIGHT_CELLS)(
    '%s/%s observes showUnderweightEntity = false (baseline valid, overweight rejected, underweight accepted)',
    (family, verifierClass) => {
      const result = probeCellShowUnderweight(family, verifierClass);
      expect(result.status).toBe('observed');
      expect(result.value).toBe(false);
      expect(result.owner).toBeTruthy();
      expect(result.observations.length).toBeGreaterThanOrEqual(1);
      for (const obs of result.observations) {
        expect(obs.status).toBe('observed');
        expect(obs.observed).toBe(false);
        expect(obs.baseline.isValid).toBe(true);
        expect(obs.overweight.isValid).toBe(false);
        expect(obs.underweight.isValid).toBe(true);
        expect(obs.underweightDeltaTons).toBeGreaterThan(
          obs.javaMinUnderweight,
        );
        expect(obs.overweightDeltaTons).toBeGreaterThan(obs.javaMaxOverweight);
      }
    },
  );

  test('infantry/TestInfantry is explicitly inapplicable for showUnderweightEntity', () => {
    const result = probeCellShowUnderweight('infantry', 'TestInfantry');
    expect(result.status).toBe('inapplicable');
    expect(result.value).toBeNull();
    expect(result.reason).toContain('TestInfantry.java:176-190');
    const local = behaviorLocalSetting('showUnderweightEntity', {
      family: 'infantry',
      verifierClass: 'TestInfantry',
      javaOptions: {},
    });
    expect(local).toHaveProperty('gap');
  });

  test('probeAllBehaviorCells covers every cell deterministically', () => {
    const all = probeAllBehaviorCells();
    expect(Object.keys(all.skip).sort()).toEqual([...BEHAVIOR_CELL_IDS].sort());
    expect(Object.keys(all.showUnderweightEntity).sort()).toEqual(
      [...BEHAVIOR_CELL_IDS].sort(),
    );
    expect(
      Object.values(all.skip).filter((r) => r.status === 'observed'),
    ).toHaveLength(11);
    expect(
      Object.values(all.showUnderweightEntity).filter(
        (r) => r.status === 'observed',
      ),
    ).toHaveLength(10);
    expect(
      Object.values(all.showUnderweightEntity).filter(
        (r) => r.status === 'inapplicable',
      ),
    ).toHaveLength(1);
  });

  test('every weight-checked baseline across all 14 subtypes sits at exact design tonnage', () => {
    const exactSubtypes = new Set([
      'BattleMech',
      'ProtoMek',
      'Tank',
      'VTOL',
      'SupportTank',
      'AeroSpaceFighter',
      'ConvFighter',
      'FixedWingSupport',
      'SmallCraft',
      'DropShip',
      'WarShip',
      'JumpShip',
      'SpaceStation',
      'BattleArmor',
    ]);
    const checked: string[] = [];
    for (const specs of Object.values(CELL_DESIGN_SPECS)) {
      for (const spec of specs as readonly SubtypeDesignSpec[]) {
        if (!exactSubtypes.has(spec.subtype)) continue;
        if (spec.kind === 'mech') {
          const state = new UnitLoaderService().mapToUnitState(
            spec.baseline,
            true,
          );
          const calc = renderMechCalculations({
            ...state,
            tonnage: getMechValidationTonnage(state.tonnage),
          });
          const projected = projectMechValidation(state, {
            totalStructuralWeight: calc.totalStructuralWeight,
            equipmentRegistryReady: true,
            equipmentCatalog: getEquipmentLookupService().getAllEquipment(),
          });
          expect(projected.allocatedWeight).toBeCloseTo(spec.designTons, 9);
          checked.push(spec.subtype);
          continue;
        }
        const weightFact = captureConstructionWeights(
          { path: `${spec.subtype.toLowerCase()}/probe.blk` },
          Buffer.from(spec.baseline),
        );
        expect('failure' in weightFact).toBe(false);
        if ('failure' in weightFact) continue;
        expect(weightFact.roundedTotal).toBeCloseTo(spec.designTons, 9);
        checked.push(spec.subtype);
      }
    }
    expect(checked.sort()).toEqual([...exactSubtypes].sort());
  });

  test('real uninitialized equipment catalog fails closed as unsupported-fallback', () => {
    resetEquipmentLookupService();
    resetEquipmentRegistry();
    resetEquipmentLoader();
    const skipRes = probeCellSkip('battlemechs', 'TestMek');
    const underRes = probeCellShowUnderweight('battlemechs', 'TestMek');
    expect(skipRes.status).toBe('unsupported-fallback');
    expect(skipRes.value).toBeNull();
    expect(underRes.status).toBe('unsupported-fallback');
    expect(underRes.value).toBeNull();
  });
});

describe('adverse detection: unexpected skips, refusal, drift, fallback, and non-rigid verdicts', () => {
  const withEvaluator = (
    evaluate: NonNullable<IBehaviorProbeOptions['evaluate']>,
  ): IBehaviorProbeOptions => ({
    checkCatalog: () => ({ ok: true }),
    evaluate,
  });

  test('detects unexpected-skip when an invalid mutated design passes validation', () => {
    const result = probeCellSkip(
      'battlemechs',
      'TestMek',
      withEvaluator(() => okOutcome(true)),
    );
    expect(result.status).toBe('unexpected-skip');
    expect(result.value).toBeNull();
    expect(result.reason).toMatch(/unexpected-skip/i);
    expect(
      behaviorLocalSetting(
        'skip',
        { family: 'battlemechs', verifierClass: 'TestMek', javaOptions: {} },
        withEvaluator(() => okOutcome(true)),
      ),
    ).toHaveProperty('gap');
  });

  test('detects refusal when baseline is rejected, parsing fails, or validator throws', () => {
    const baselineRejected = probeCellSkip(
      'vehicles',
      'TestTank',
      withEvaluator((req) =>
        req.variant === 'baseline'
          ? okOutcome(false, ['baseline-broke'])
          : okOutcome(false, ['invalid-broke']),
      ),
    );
    expect(baselineRejected.status).toBe('refusal');
    expect(baselineRejected.value).toBeNull();

    const parseError = probeCellShowUnderweight(
      'protomeks',
      'TestProtoMek',
      withEvaluator((req) =>
        req.variant === 'underweight'
          ? {
              stage: 'parse-error',
              isValid: false,
              errors: ['bad blk'],
              warnings: [],
              handlerName: null,
              failure: 'parse failed',
            }
          : okOutcome(req.variant !== 'overweight'),
      ),
    );
    expect(parseError.status).toBe('refusal');
    expect(parseError.value).toBeNull();

    const thrown = probeCellSkip(
      'infantry',
      'TestInfantry',
      withEvaluator(() => ({
        stage: 'exception',
        isValid: false,
        errors: [],
        warnings: [],
        handlerName: null,
        failure: 'boom',
      })),
    );
    expect(thrown.status).toBe('refusal');
  });

  test('detects unsupported-fallback when overweight passes or equipment catalog falls back', () => {
    const noWeightCheck = probeCellShowUnderweight(
      'battlemechs',
      'TestMek',
      withEvaluator(() => okOutcome(true)),
    );
    expect(noWeightCheck.status).toBe('unsupported-fallback');
    expect(noWeightCheck.value).toBeNull();

    const catalogFallback = probeCellSkip('battlemechs', 'TestMek', {
      checkCatalog: () => ({
        ok: false,
        reason: 'equipment catalog fell back to hardcoded constants',
      }),
    });
    expect(catalogFallback.status).toBe('unsupported-fallback');
    expect(catalogFallback.value).toBeNull();
    expect(catalogFallback.reason).toContain('hardcoded constants');
  });

  test('observes showUnderweightEntity = true and skip = false without relying on rigid error text', () => {
    const strictUnderweight = probeCellShowUnderweight(
      'vehicles',
      'TestTank',
      withEvaluator((req) =>
        req.variant === 'baseline'
          ? okOutcome(true)
          : okOutcome(false, ['completely-opaque-code-42']),
      ),
    );
    expect(strictUnderweight.status).toBe('observed');
    expect(strictUnderweight.value).toBe(true);

    const opaqueSkip = probeCellSkip(
      'battlearmor',
      'TestBattleArmor',
      withEvaluator((req) =>
        req.variant === 'baseline'
          ? okOutcome(true)
          : okOutcome(false, ['completely-opaque-code-99']),
      ),
    );
    expect(opaqueSkip.status).toBe('observed');
    expect(opaqueSkip.value).toBe(false);
  });

  test('detects drift: unknown cell, handler drift, inconsistent result, subtype disagreement, and Java threshold drift', () => {
    const unknown = probeCellSkip('future', 'TestFuture');
    expect(unknown.status).toBe('drift');
    expect(unknown.value).toBeNull();

    const handlerDrift = probeCellSkip(
      'aerospace',
      'TestSupportVehicle',
      withEvaluator(() => ({
        stage: 'handler-drift',
        isValid: false,
        errors: [],
        warnings: [],
        handlerName: 'ConventionalFighterUnitHandler',
        failure:
          'expected FixedWingSupportUnitHandler, got ConventionalFighterUnitHandler',
      })),
    );
    expect(handlerDrift.status).toBe('drift');

    const inconsistent = probeCellSkip(
      'battlemechs',
      'TestMek',
      withEvaluator((req) =>
        req.variant === 'baseline' ? okOutcome(true) : okOutcome(false, []),
      ),
    );
    expect(inconsistent.status).toBe('drift');

    const subtypeSplit = probeCellShowUnderweight(
      'vehicles',
      'TestTank',
      withEvaluator((req) => {
        if (req.variant === 'baseline') return okOutcome(true);
        if (req.variant === 'overweight') return okOutcome(false);
        return req.subtype === 'Tank' ? okOutcome(true) : okOutcome(false);
      }),
    );
    expect(subtypeSplit.status).toBe('drift');
    expect(subtypeSplit.value).toBeNull();

    const minUnderweightDrift = probeCellShowUnderweight(
      'vehicles',
      'TestTank',
      {
        javaOptions: { getMinUnderweight: 50 },
      },
    );
    expect(minUnderweightDrift.status).toBe('drift');
    expect(minUnderweightDrift.reason).toContain('getMinUnderweight');

    const badOptionType = probeCellShowUnderweight('vehicles', 'TestTank', {
      javaOptions: { getMinUnderweight: '1.0' },
    });
    expect(badOptionType.status).toBe('drift');
  });
});

describe('production settings comparison', () => {
  test('reads live decisions independently of the supplied reference flags', () => {
    const baseSettings: Record<string, unknown> = {
      getWeightCeilingEngine: 'HALF_TON',
      getWeightCeilingStructure: 'HALF_TON',
      getWeightCeilingArmor: 'HALF_TON',
      getWeightCeilingControls: 'HALF_TON',
      getWeightCeilingWeapons: 'TON',
      getWeightCeilingTargComp: 'TON',
      getWeightCeilingGyro: 'HALF_TON',
      getWeightCeilingTurret: 'HALF_TON',
      getWeightCeilingLifting: 'HALF_TON',
      getWeightCeilingPowerAmp: 'HALF_TON',
      getMaxOverweight: 0,
      getMinUnderweight: 1,
      showOverweightedEntity: true,
      showUnderweightEntity: false,
      showCorrectArmor: true,
      showCorrectCritical: true,
      showFailedEquip: true,
      showIncorrectIntroYear: true,
      getIntroYearMargin: 5,
      skip: false,
      getTargetingComputerCrits: 0,
      getPrintSize: 70,
      gameYear: -1,
      ammoTechLevel: 1,
    };
    const rows: ISettingsRow[] = [
      {
        path: 'meks/probe.mtf',
        family: 'battlemechs',
        verifierClass: 'TestMek',
        settings: baseSettings,
        javaWeights: {},
        probe: { overweightTolerance: 0 },
      },
      {
        path: 'battlearmor/probe.blk',
        family: 'battlearmor',
        verifierClass: 'TestBattleArmor',
        settings: { ...baseSettings, getMaxOverweight: 0.25 },
        javaWeights: {},
      },
      {
        path: 'infantry/probe.blk',
        family: 'infantry',
        verifierClass: 'TestInfantry',
        settings: { ...baseSettings, getMaxOverweight: 0.25 },
        javaWeights: {},
      },
    ];
    const report = compareSettings(
      rows,
      defaultLocalSetting,
      acceptance.reference,
    );
    const inverted = compareSettings([
      {
        ...rows[0],
        settings: {
          ...baseSettings,
          skip: true,
          showUnderweightEntity: true,
          showCorrectArmor: false,
          showCorrectCritical: false,
          showFailedEquip: false,
        },
      },
    ]);
    for (const key of [
      'skip',
      'showUnderweightEntity',
      'showCorrectArmor',
      'showCorrectCritical',
      'showFailedEquip',
    ]) {
      expect(
        inverted.cells[0].results.find((item) => item.key === key),
      ).toMatchObject({
        status: 'different',
        ours: baseSettings[key],
        owner: expect.any(String),
      });
    }
    const find = (family: string, key: string) =>
      report.cells
        .find((c) => c.family === family)!
        .results.find((r) => r.key === key)!;

    expect(find('battlemechs', 'skip').status).toBe('matched');
    expect(find('battlemechs', 'showUnderweightEntity').status).toBe('matched');
    expect(find('battlearmor', 'skip').status).toBe('matched');
    expect(find('battlearmor', 'showUnderweightEntity').status).toBe('matched');
    expect(find('infantry', 'skip').status).toBe('matched');
    expect(find('infantry', 'showUnderweightEntity').status).toBe(
      'accepted-inapplicable',
    );

    const noWeightCheckSettings: LocalSettingFn = (key, ctx) => {
      if (key === 'showUnderweightEntity') {
        return behaviorLocalSetting(key, ctx, {
          checkCatalog: () => ({ ok: true }),
          evaluate: () => okOutcome(true),
        });
      }
      return defaultLocalSetting(key, ctx);
    };
    const fallbackReport = compareSettings(
      rows,
      noWeightCheckSettings,
      acceptance.reference,
    );
    expect(
      fallbackReport.cells
        .find((c) => c.family === 'battlemechs')!
        .results.find((r) => r.key === 'showUnderweightEntity')?.status,
    ).toBe('missing-local');
  });
});
