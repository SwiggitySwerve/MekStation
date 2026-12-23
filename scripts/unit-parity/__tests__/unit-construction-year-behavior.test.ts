import * as fs from 'node:fs';
import * as path from 'node:path';

import { BlkParserService } from '../../../packages/engine/src/services/conversion/BlkParserService';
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
import { evaluateBlkFailedEquipment } from '../../../packages/engine/src/utils/validation/failedEquipment';
import {
  getMechValidationTonnage,
  projectMechValidation,
} from '../../../packages/engine/src/utils/validation/mechValidationProjection';
import {
  BEHAVIOR_CELL_IDS,
  BEHAVIOR_GOAL_PINS,
  type IValidationOutcome,
} from '../unit-construction-behavior';
import {
  compareSettings,
  defaultLocalSetting,
  settingSpec,
  type ISettingsRow,
  type LocalSettingFn,
} from '../unit-construction-settings';
import acceptance from '../unit-construction-settings-acceptance.json';
import { renderMechCalculations } from '../unit-construction-validity';
import { captureConstructionWeights } from '../unit-construction-weights';
import {
  YEAR_INTRO_CELL_IDS,
  YEAR_NON_INTRO_CELL_IDS,
  YEAR_RULE_PINS,
  buildSubtypeYearProbeDesigns,
  isIntroYearError,
  parseIntroYearError,
  probeAllYearBehaviorCells,
  probeCellYearSetting,
  yearBehaviorLocalSetting,
  type IYearBehaviorProbeOptions,
  type YearIntroCellId,
  type YearSettingKey,
} from '../unit-construction-year-behavior';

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

const ORDINARY_CELLS: readonly (readonly [string, string, YearIntroCellId])[] =
  [
    ['aerospace', 'TestAero', 'aerospace/TestAero'],
    ['aerospace', 'TestSupportVehicle', 'aerospace/TestSupportVehicle'],
    ['battlearmor', 'TestBattleArmor', 'battlearmor/TestBattleArmor'],
    ['battlemechs', 'TestMek', 'battlemechs/TestMek'],
    ['protomeks', 'TestProtoMek', 'protomeks/TestProtoMek'],
    ['vehicles', 'TestSupportVehicle', 'vehicles/TestSupportVehicle'],
    ['vehicles', 'TestTank', 'vehicles/TestTank'],
  ];

const NON_INTRO_CELLS: readonly (readonly [string, string])[] = [
  ['aerospace', 'TestSmallCraft'],
  ['capital', 'TestAdvancedAerospace'],
  ['capital', 'TestSmallCraft'],
  ['infantry', 'TestInfantry'],
];

const YEAR_KEYS: readonly YearSettingKey[] = [
  'showIncorrectIntroYear',
  'getIntroYearMargin',
  'gameYear',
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

function makeSyntheticYearEvaluator(opts: {
  readonly introYear: number;
  readonly componentName: string;
  readonly margin: number;
  readonly prefix?: string;
  readonly ignoreValidationYear?: boolean;
  readonly rejectNegativeSentinelWithEra?: boolean;
  readonly rejectZeroSentinelWithEra?: boolean;
  readonly disableIntroCheck?: boolean;
}): NonNullable<IYearBehaviorProbeOptions['evaluate']> {
  const errMsg = `${opts.prefix ?? ''}${opts.componentName} has intro date of ${opts.introYear}`;
  return (req) => {
    if (req.probeCase === 'baseline') return okOutcome(true);
    if (req.probeCase === 'overweight') {
      return okOutcome(false, ['Weight: 55.0 is greater than 50.0']);
    }
    if (opts.rejectNegativeSentinelWithEra && req.validationYear === -1) {
      return okOutcome(false, [
        'VAL-UNIV-011: Unit not available in year -1 (introduced 3050)',
      ]);
    }
    if (opts.rejectZeroSentinelWithEra && req.validationYear === 0) {
      return okOutcome(false, [
        'VAL-UNIV-011: Unit not available in year 0 (introduced 3050)',
      ]);
    }
    if (opts.disableIntroCheck) return okOutcome(true);
    const effectiveYear =
      !opts.ignoreValidationYear &&
      req.validationYear !== undefined &&
      req.validationYear > 0
        ? req.validationYear
        : req.unitYear;
    if (opts.introYear > effectiveYear + opts.margin) {
      return okOutcome(false, [errMsg]);
    }
    return okOutcome(true);
  };
}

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

describe('pinned Java citations, consumer completeness, and module hygiene', () => {
  test('matches goalPins in config/reference-policy/derivation.json and covers all 6 ordinary verifier classes across all 3 year keys', () => {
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

    const spec = settingSpec('showIncorrectIntroYear');
    expect(spec).toBeDefined();
    const expectedClasses = Object.keys(spec!.consumers).sort();

    for (const key of YEAR_KEYS) {
      expect(Object.keys(YEAR_RULE_PINS[key]).sort()).toEqual(expectedClasses);
      for (const cls of expectedClasses) {
        const pin = YEAR_RULE_PINS[key][cls];
        expect(pin).toBeDefined();
        expect(pin.megamekCommit).toBe(parsed.goalPins.megamek);
        expect(pin.site).toMatch(/Test\w+\.java:\d+/);
        expect(pin.xmlSite).toMatch(
          /TestXMLOption\.java:\d+|UnitVerifierOptions\.xml:\d+|EntityVerifier\.java:\d+|TestEntity\.java:\d+/,
        );
      }
    }

    expect([...YEAR_INTRO_CELL_IDS].sort()).toEqual(
      ORDINARY_CELLS.map(([, , id]) => id).sort(),
    );
    expect([...YEAR_NON_INTRO_CELL_IDS].sort()).toEqual(
      NON_INTRO_CELLS.map(([family, cls]) => `${family}/${cls}`).sort(),
    );
    expect([...YEAR_INTRO_CELL_IDS, ...YEAR_NON_INTRO_CELL_IDS].sort()).toEqual(
      [...BEHAVIOR_CELL_IDS].sort(),
    );
  });

  test('reuses shared modules with type-only settings import and zero margin-constant or fixture imports', () => {
    const source = fs.readFileSync(
      path.join(
        process.cwd(),
        'scripts/unit-parity/unit-construction-year-behavior.ts',
      ),
      'utf8',
    );
    expect(source).toMatch(
      /import\s+type\s+\{[^}]*ISettingContext[^}]*LocalSetting[^}]*\}\s+from\s+['"]\.\/unit-construction-settings['"]/,
    );
    expect(source).not.toMatch(
      /import\s+(?!type\b)[^;]+from\s+['"]\.\/unit-construction-settings['"]/,
    );
    expect(source).toContain('./unit-construction-behavior-designs');
    expect(source).toContain('CELL_DESIGN_SPECS');
    expect(source).toContain('defaultCheckCatalog');
    expect(source).toContain('evaluateProductionDesign');
    expect(source).not.toMatch(/INTRO_YEAR_MARGIN/);
    expect(source).not.toMatch(/DEFAULT_VALIDATION_YEAR_SENTINEL/);
    expect(source).not.toMatch(/validationYear['"]/);
    expect(source).not.toMatch(/equipmentIntroduction['"]/);
    expect(source).not.toMatch(/__tests__\/fixtures/);
    expect(source).not.toMatch(/public\/data\/units/);
    expect(source).not.toMatch(/unit-construction-settings-acceptance\.json/);
  });
});

describe('real production validator probes across all 7 ordinary cells and 9 concrete subtypes', () => {
  test.each(ORDINARY_CELLS)(
    '%s/%s observes showIncorrectIntroYear=true, getIntroYearMargin=5, and gameYear=-1 from real dates',
    (family, verifierClass) => {
      const showRes = probeCellYearSetting(
        'showIncorrectIntroYear',
        family,
        verifierClass,
      );
      expect(showRes.status).toBe('observed');
      expect(showRes.value).toBe(true);
      expect(showRes.owner).toBeTruthy();
      expect(showRes.javaPin?.megamekCommit).toBe(BEHAVIOR_GOAL_PINS.megamek);
      expect(showRes.observations.length).toBeGreaterThanOrEqual(1);

      const marginRes = probeCellYearSetting(
        'getIntroYearMargin',
        family,
        verifierClass,
      );
      expect(marginRes.status).toBe('observed');
      expect(marginRes.value).toBe(5);
      expect(marginRes.owner).toBe(showRes.owner);

      const gameYearRes = probeCellYearSetting(
        'gameYear',
        family,
        verifierClass,
      );
      expect(gameYearRes.status).toBe('observed');
      expect(gameYearRes.value).toBe(-1);
      expect(gameYearRes.owner).toBe(showRes.owner);

      for (const obs of gameYearRes.observations) {
        expect(obs.status).toBe('observed');
        expect(obs.observedMargin).toBe(5);
        expect(obs.legalYear).toBe(obs.pinnedIntroYear - 5);
        expect(obs.tooEarlyYear).toBe(obs.pinnedIntroYear - 6);
        expect(obs.baseline.isValid).toBe(true);
        expect(obs.overweight.isValid).toBe(false);
        expect(obs.legalOutcome?.isValid).toBe(true);
        expect(obs.tooEarlyOutcome?.isValid).toBe(false);
        expect(obs.tooEarlyOutcome?.errors).toHaveLength(1);
        expect(obs.gameYearChecks?.overrideRelax.isValid).toBe(true);
        expect(obs.gameYearChecks?.overrideTighten.isValid).toBe(false);
        expect(obs.gameYearChecks?.overrideTighten.errors).toHaveLength(1);
        expect(obs.gameYearChecks?.sentinelMinusOneLegal.isValid).toBe(true);
        expect(obs.gameYearChecks?.sentinelMinusOneEarly.isValid).toBe(false);
        expect(obs.gameYearChecks?.sentinelZeroLegal.isValid).toBe(true);
        expect(obs.gameYearChecks?.sentinelZeroEarly.isValid).toBe(false);
      }

      expect(
        yearBehaviorLocalSetting('showIncorrectIntroYear', {
          family,
          verifierClass,
        }),
      ).toEqual({ value: true, owner: showRes.owner });
      expect(
        yearBehaviorLocalSetting('getIntroYearMargin', {
          family,
          verifierClass,
        }),
      ).toEqual({ value: 5, owner: marginRes.owner });
      expect(
        yearBehaviorLocalSetting('gameYear', { family, verifierClass }),
      ).toEqual({ value: -1, owner: gameYearRes.owner });
    },
  );

  test('exercises all concrete subtypes in multi-subtype cells and attributes both TestSupportVehicle cells to distinct owners', () => {
    expect(
      probeCellYearSetting(
        'showIncorrectIntroYear',
        'aerospace',
        'TestAero',
      ).observations.map((o) => o.subtype),
    ).toEqual(['AeroSpaceFighter', 'ConvFighter']);

    expect(
      probeCellYearSetting(
        'showIncorrectIntroYear',
        'vehicles',
        'TestTank',
      ).observations.map((o) => o.subtype),
    ).toEqual(['Tank', 'VTOL']);

    const aeroSv = yearBehaviorLocalSetting('getIntroYearMargin', {
      family: 'aerospace',
      verifierClass: 'TestSupportVehicle',
    });
    const vehicleSv = yearBehaviorLocalSetting('getIntroYearMargin', {
      family: 'vehicles',
      verifierClass: 'TestSupportVehicle',
    });
    expect('owner' in aeroSv && aeroSv.owner).toContain(
      'aerospace/sourceIntroduction.ts',
    );
    expect('owner' in aeroSv && aeroSv.owner).not.toContain(
      'vehicle/introYear.ts',
    );
    expect('owner' in vehicleSv && vehicleSv.owner).toContain(
      'vehicle/introYear.ts',
    );
  });

  test('probeAllYearBehaviorCells covers all 7 ordinary cells across all 3 keys', () => {
    const all = probeAllYearBehaviorCells();
    for (const key of YEAR_KEYS) {
      expect(Object.keys(all[key]).sort()).toEqual(
        [...YEAR_INTRO_CELL_IDS].sort(),
      );
    }
    expect(
      Object.values(all.showIncorrectIntroYear).filter(
        (r) => r.status === 'observed' && r.value === true,
      ),
    ).toHaveLength(7);
    expect(
      Object.values(all.getIntroYearMargin).filter(
        (r) => r.status === 'observed' && r.value === 5,
      ),
    ).toHaveLength(7);
    expect(
      Object.values(all.gameYear).filter(
        (r) => r.status === 'observed' && r.value === -1,
      ),
    ).toHaveLength(7);
  });

  test('every year-probe design across all 9 concrete subtypes stays within design tonnage and has zero failed equipment', () => {
    const expectedSubtypes = [
      'AeroSpaceFighter',
      'BattleArmor',
      'BattleMech',
      'ConvFighter',
      'FixedWingSupport',
      'ProtoMek',
      'SupportTank',
      'Tank',
      'VTOL',
    ];
    const checked: string[] = [];
    const blkParser = new BlkParserService();

    for (const cellId of YEAR_INTRO_CELL_IDS) {
      const designs = buildSubtypeYearProbeDesigns(cellId);
      for (const design of designs) {
        const probeSpec = design.withUnitYear(design.pinnedIntroYear);
        if (probeSpec.kind === 'mech') {
          const state = new UnitLoaderService().mapToUnitState(
            probeSpec.baseline,
            true,
          );
          expect(state.failedEquipment ?? []).toEqual([]);
          const calc = renderMechCalculations({
            ...state,
            tonnage: getMechValidationTonnage(state.tonnage),
          });
          const projected = projectMechValidation(state, {
            totalStructuralWeight: calc.totalStructuralWeight,
            equipmentRegistryReady: true,
            equipmentCatalog: getEquipmentLookupService().getAllEquipment(),
          });
          expect(projected.allocatedWeight).toBeLessThanOrEqual(
            design.spec.designTons + 1e-9,
          );
          checked.push(design.subtype);
          continue;
        }

        const blkText = probeSpec.baseline;
        const weightFact = captureConstructionWeights(
          { path: `${design.subtype.toLowerCase()}/year-probe.blk` },
          Buffer.from(blkText),
        );
        expect('failure' in weightFact).toBe(false);
        if (!('failure' in weightFact)) {
          expect(weightFact.roundedTotal).toBeLessThanOrEqual(
            design.spec.designTons + 1e-9,
          );
        }
        const parsed = blkParser.parse(blkText);
        expect(parsed.success).toBe(true);
        if (parsed.success) {
          const failedEval = evaluateBlkFailedEquipment(parsed.data.document);
          expect(failedEval.loaderFailedEquipment).toEqual([]);
        }
        checked.push(design.subtype);
      }
    }

    expect(checked.sort()).toEqual(expectedSubtypes);
  });

  test.each(NON_INTRO_CELLS)(
    'parent-scope / non-intro cell %s/%s returns explicit gap across all 3 keys',
    (family, verifierClass) => {
      const showRes = probeCellYearSetting(
        'showIncorrectIntroYear',
        family,
        verifierClass,
      );
      const marginRes = probeCellYearSetting(
        'getIntroYearMargin',
        family,
        verifierClass,
      );
      const gameYearRes = probeCellYearSetting(
        'gameYear',
        family,
        verifierClass,
      );
      expect(showRes.status).toBe('inapplicable');
      expect(marginRes.status).toBe('inapplicable');
      expect(gameYearRes.status).toBe(
        verifierClass === 'TestInfantry'
          ? 'inapplicable'
          : 'unsupported-fallback',
      );

      for (const key of YEAR_KEYS) {
        const local = yearBehaviorLocalSetting(key, { family, verifierClass });
        expect(local).toHaveProperty('gap');
      }
    },
  );

  test('real uninitialized equipment catalog fails closed as unsupported-fallback', () => {
    resetEquipmentLookupService();
    resetEquipmentRegistry();
    resetEquipmentLoader();
    for (const key of YEAR_KEYS) {
      const res = probeCellYearSetting(key, 'battlemechs', 'TestMek');
      expect(res.status).toBe('unsupported-fallback');
      expect(res.value).toBeNull();
      expect(
        yearBehaviorLocalSetting(key, {
          family: 'battlemechs',
          verifierClass: 'TestMek',
        }),
      ).toHaveProperty('gap');
    }
  });
});

describe('exact year error attribution, non-circular margin discovery, and adverse failure detection', () => {
  const withEvaluator = (
    evaluate: NonNullable<IYearBehaviorProbeOptions['evaluate']>,
  ): IYearBehaviorProbeOptions => ({
    checkCatalog: () => ({ ok: true }),
    evaluate,
  });

  test('parseIntroYearError and isIntroYearError distinguish canonical intro-year errors from confounding errors', () => {
    expect(
      parseIntroYearError('VAL-BM-011: ER Medium Laser has intro date of 3052'),
    ).toEqual({ component: 'ER Medium Laser', introYear: 3052 });
    expect(parseIntroYearError('AC/10 has intro date of 2443')).toEqual({
      component: 'AC/10',
      introYear: 2443,
    });
    expect(
      parseIntroYearError('BA Standard (Basic) armor has intro date of 2675'),
    ).toEqual({ component: 'BA Standard (Basic) armor', introYear: 2675 });
    expect(
      parseIntroYearError('Micro Pulse Laser (Clan) has intro date of 3054'),
    ).toEqual({ component: 'Micro Pulse Laser (Clan)', introYear: 3054 });
    expect(isIntroYearError('Fusion has intro date of 2100')).toBe(true);

    const nonYearErrors = [
      'VAL-UNIV-011: BehaviorProbe BP-1 not available in year -1 (introduced 3050)',
      'VAL-UNIV-011: BehaviorProbe BP-1 is extinct/unavailable in year 3060 (extinct 3055)',
      'VAL-UNIV-014: Total weight (55.0t) exceeds maximum weight (50.0t)',
      'Weight: 55.0 is greater than 50.0',
      'VAL-UNIV-015: Left Torso exceeds slot capacity by 1 (13/12 slots)',
      'VAL-UNIV-016: Equipment that Failed to Load: ISUnknown',
      'Equipment that Failed to Load: ISUnknown has intro date of 3052',
      'VAL-UNIV-011: Fake has intro date of 3052',
      'Unsupported aerospace construction family: AeroSpaceFighter',
    ];
    for (const msg of nonYearErrors) {
      expect(isIntroYearError(msg)).toBe(false);
      expect(parseIntroYearError(msg)).toBeNull();
    }
  });

  test.each([0, 3, 7, 15])(
    'observes real non-circular margin=%i without hardcoding 5',
    (margin) => {
      const opts = withEvaluator(
        makeSyntheticYearEvaluator({
          introYear: 3052,
          componentName: 'ER Medium Laser',
          prefix: 'VAL-BM-011: ',
          margin,
        }),
      );
      const showRes = probeCellYearSetting(
        'showIncorrectIntroYear',
        'battlemechs',
        'TestMek',
        opts,
      );
      const marginRes = probeCellYearSetting(
        'getIntroYearMargin',
        'battlemechs',
        'TestMek',
        opts,
      );
      const gameRes = probeCellYearSetting(
        'gameYear',
        'battlemechs',
        'TestMek',
        opts,
      );
      expect(showRes.status).toBe('observed');
      expect(showRes.value).toBe(true);
      expect(marginRes.status).toBe('observed');
      expect(marginRes.value).toBe(margin);
      expect(marginRes.observations[0].legalYear).toBe(3052 - margin);
      expect(marginRes.observations[0].tooEarlyYear).toBe(3052 - margin - 1);
      expect(gameRes.status).toBe('observed');
      expect(gameRes.value).toBe(-1);
    },
  );

  test('fails closed as drift when observed margin exceeds search bracket (>=16)', () => {
    const opts = withEvaluator(
      makeSyntheticYearEvaluator({
        introYear: 3052,
        componentName: 'ER Medium Laser',
        prefix: 'VAL-BM-011: ',
        margin: 25,
      }),
    );
    const res = probeCellYearSetting(
      'getIntroYearMargin',
      'battlemechs',
      'TestMek',
      opts,
    );
    expect(res.status).toBe('drift');
    expect(res.value).toBeNull();
  });

  test('observes showIncorrectIntroYear=false when validator is alive but intro-year check is disabled, and reports gap for margin and gameYear', () => {
    const opts = withEvaluator(
      makeSyntheticYearEvaluator({
        introYear: 3052,
        componentName: 'ER Medium Laser',
        prefix: 'VAL-BM-011: ',
        margin: 5,
        disableIntroCheck: true,
      }),
    );
    const showRes = probeCellYearSetting(
      'showIncorrectIntroYear',
      'battlemechs',
      'TestMek',
      opts,
    );
    expect(showRes.status).toBe('observed');
    expect(showRes.value).toBe(false);

    const marginRes = probeCellYearSetting(
      'getIntroYearMargin',
      'battlemechs',
      'TestMek',
      opts,
    );
    expect(marginRes.status).toBe('unsupported-fallback');
    expect(marginRes.value).toBeNull();

    const gameRes = probeCellYearSetting(
      'gameYear',
      'battlemechs',
      'TestMek',
      opts,
    );
    expect(gameRes.status).toBe('unsupported-fallback');
    expect(gameRes.value).toBeNull();
  });

  test('detects missing validationYear override in either direction and sentinel -1/0 regressions', () => {
    // 1. validationYear completely ignored
    const ignored = probeCellYearSetting(
      'gameYear',
      'battlemechs',
      'TestMek',
      withEvaluator(
        makeSyntheticYearEvaluator({
          introYear: 3052,
          componentName: 'ER Medium Laser',
          prefix: 'VAL-BM-011: ',
          margin: 5,
          ignoreValidationYear: true,
        }),
      ),
    );
    expect(ignored.status).toBe('unsupported-fallback');
    expect(ignored.value).toBeNull();

    // 2. Relax works, tighten broken (e.g. validator uses max(unitYear, validationYear))
    const noTighten = probeCellYearSetting(
      'gameYear',
      'battlemechs',
      'TestMek',
      withEvaluator((req) => {
        if (req.probeCase === 'override-tighten') return okOutcome(true);
        return makeSyntheticYearEvaluator({
          introYear: 3052,
          componentName: 'ER Medium Laser',
          prefix: 'VAL-BM-011: ',
          margin: 5,
        })(req);
      }),
    );
    expect(noTighten.status).toBe('unsupported-fallback');
    expect(noTighten.value).toBeNull();

    // 3. Sentinel -1 falsely triggers EraAvailability (VAL-UNIV-011)
    const negSentinel = probeCellYearSetting(
      'gameYear',
      'battlemechs',
      'TestMek',
      withEvaluator(
        makeSyntheticYearEvaluator({
          introYear: 3052,
          componentName: 'ER Medium Laser',
          prefix: 'VAL-BM-011: ',
          margin: 5,
          rejectNegativeSentinelWithEra: true,
        }),
      ),
    );
    expect(negSentinel.status).toBe('non-year-rejection');
    expect(negSentinel.value).toBeNull();

    // 4. Sentinel 0 falsely triggers EraAvailability
    const zeroSentinel = probeCellYearSetting(
      'gameYear',
      'battlemechs',
      'TestMek',
      withEvaluator(
        makeSyntheticYearEvaluator({
          introYear: 3052,
          componentName: 'ER Medium Laser',
          prefix: 'VAL-BM-011: ',
          margin: 5,
          rejectZeroSentinelWithEra: true,
        }),
      ),
    );
    expect(zeroSentinel.status).toBe('non-year-rejection');
    expect(zeroSentinel.value).toBeNull();

    // 5. Sentinel -1 disables check instead of falling back to unitYear
    const sentinelDisables = probeCellYearSetting(
      'gameYear',
      'battlemechs',
      'TestMek',
      withEvaluator((req) => {
        if (req.probeCase === 'sentinel-minus-one-early') {
          return okOutcome(true);
        }
        return makeSyntheticYearEvaluator({
          introYear: 3052,
          componentName: 'ER Medium Laser',
          prefix: 'VAL-BM-011: ',
          margin: 5,
        })(req);
      }),
    );
    expect(sentinelDisables.status).toBe('drift');
    expect(sentinelDisables.value).toBeNull();

    // 6. Sentinel 0 disables check instead of falling back to unitYear
    const zeroDisables = probeCellYearSetting(
      'gameYear',
      'battlemechs',
      'TestMek',
      withEvaluator((req) => {
        if (req.probeCase === 'sentinel-zero-early') return okOutcome(true);
        return makeSyntheticYearEvaluator({
          introYear: 3052,
          componentName: 'ER Medium Laser',
          prefix: 'VAL-BM-011: ',
          margin: 5,
        })(req);
      }),
    );
    expect(zeroDisables.status).toBe('drift');
    expect(zeroDisables.value).toBeNull();
  });

  test('detects missing facts (wrong component or wrong intro year) and confounding rejections', () => {
    // Wrong intro date in local catalog (3058 instead of pinned 3052)
    const wrongDate = probeCellYearSetting(
      'getIntroYearMargin',
      'battlemechs',
      'TestMek',
      withEvaluator(
        makeSyntheticYearEvaluator({
          introYear: 3058,
          componentName: 'ER Medium Laser',
          prefix: 'VAL-BM-011: ',
          margin: 5,
        }),
      ),
    );
    expect(wrongDate.status).toBe('missing-fact');
    expect(wrongDate.value).toBeNull();

    // Wrong component fires (pinned component fact missing)
    const wrongComponent = probeCellYearSetting(
      'showIncorrectIntroYear',
      'battlemechs',
      'TestMek',
      withEvaluator(
        makeSyntheticYearEvaluator({
          introYear: 3052,
          componentName: 'Other Laser',
          prefix: 'VAL-BM-011: ',
          margin: 5,
        }),
      ),
    );
    expect(wrongComponent.status).toBe('missing-fact');
    expect(wrongComponent.value).toBeNull();

    // Confounding non-year rejection mixed with year error at boundary
    const mixed = probeCellYearSetting(
      'showIncorrectIntroYear',
      'battlemechs',
      'TestMek',
      withEvaluator((req) => {
        if (req.probeCase === 'baseline') return okOutcome(true);
        if (req.probeCase === 'overweight') {
          return okOutcome(false, ['VAL-UNIV-014: Overweight']);
        }
        if (req.unitYear < 3047) {
          return okOutcome(false, [
            'VAL-BM-011: ER Medium Laser has intro date of 3052',
            'VAL-UNIV-011: BehaviorProbe BP-1 not available in year 3046 (introduced 3050)',
          ]);
        }
        return okOutcome(true);
      }),
    );
    expect(mixed.status).toBe('non-year-rejection');
    expect(mixed.value).toBeNull();
  });

  test('fails closed on unexpected-skip, refusal, handler-drift, unknown cell, and subtype disagreement', () => {
    const skipped = probeCellYearSetting(
      'showIncorrectIntroYear',
      'battlemechs',
      'TestMek',
      withEvaluator(() => okOutcome(true)),
    );
    expect(skipped.status).toBe('unexpected-skip');

    const baseRejected = probeCellYearSetting(
      'showIncorrectIntroYear',
      'vehicles',
      'TestTank',
      withEvaluator((req) =>
        req.probeCase === 'baseline'
          ? okOutcome(false, ['baseline broken'])
          : okOutcome(true),
      ),
    );
    expect(baseRejected.status).toBe('refusal');

    const atIntroRejected = probeCellYearSetting(
      'showIncorrectIntroYear',
      'battlemechs',
      'TestMek',
      withEvaluator((req) => {
        if (req.probeCase === 'baseline') return okOutcome(true);
        if (req.probeCase === 'overweight') {
          return okOutcome(false, ['VAL-UNIV-014: Overweight']);
        }
        return okOutcome(false, ['VAL-UNIV-014: Unexpected error at intro']);
      }),
    );
    expect(atIntroRejected.status).toBe('refusal');

    const parseError = probeCellYearSetting(
      'showIncorrectIntroYear',
      'aerospace',
      'TestAero',
      withEvaluator((req) =>
        req.probeCase === 'unit-year'
          ? {
              stage: 'parse-error',
              isValid: false,
              errors: ['bad blk'],
              warnings: [],
              handlerName: null,
              failure: 'parse failed',
            }
          : okOutcome(req.probeCase !== 'overweight'),
      ),
    );
    expect(parseError.status).toBe('refusal');

    const handlerDrift = probeCellYearSetting(
      'showIncorrectIntroYear',
      'battlearmor',
      'TestBattleArmor',
      withEvaluator(() => ({
        stage: 'handler-drift',
        isValid: false,
        errors: [],
        warnings: [],
        handlerName: 'InfantryUnitHandler',
        failure: 'expected BattleArmorUnitHandler',
      })),
    );
    expect(handlerDrift.status).toBe('drift');

    const inconsistent = probeCellYearSetting(
      'showIncorrectIntroYear',
      'battlemechs',
      'TestMek',
      withEvaluator((req) =>
        req.probeCase === 'overweight' ? okOutcome(false, []) : okOutcome(true),
      ),
    );
    expect(inconsistent.status).toBe('drift');

    const unknown = probeCellYearSetting(
      'showIncorrectIntroYear',
      'future',
      'TestFuture',
    );
    expect(unknown.status).toBe('drift');
    expect(unknown.value).toBeNull();

    const subtypeSplit = probeCellYearSetting(
      'getIntroYearMargin',
      'vehicles',
      'TestTank',
      withEvaluator((req) =>
        makeSyntheticYearEvaluator({
          introYear: 2443,
          componentName: 'AC/10',
          margin: req.subtype === 'Tank' ? 5 : 3,
        })(req),
      ),
    );
    expect(subtypeSplit.status).toBe('drift');
    expect(subtypeSplit.value).toBeNull();
  });
});

describe('integration seam with compareSettings', () => {
  test('plugs yearBehaviorLocalSetting into LocalSettingFn across all 7 ordinary cells and infantry', () => {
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
      ...ORDINARY_CELLS.map(([family, verifierClass]) => ({
        path: `${family}/${verifierClass}.unit`,
        family,
        verifierClass,
        settings: baseSettings,
        javaWeights: {},
      })),
      {
        path: 'infantry/TestInfantry.blk',
        family: 'infantry',
        verifierClass: 'TestInfantry',
        settings: baseSettings,
        javaWeights: {},
      },
    ];

    const localSettings: LocalSettingFn = (key, ctx) => {
      if (
        key === 'showIncorrectIntroYear' ||
        key === 'getIntroYearMargin' ||
        key === 'gameYear'
      ) {
        return yearBehaviorLocalSetting(key, ctx);
      }
      return defaultLocalSetting(key, ctx);
    };

    const report = compareSettings(rows, localSettings, acceptance.reference);

    for (const [family, verifierClass] of ORDINARY_CELLS) {
      const cell = report.cells.find(
        (c) => c.family === family && c.verifierClass === verifierClass,
      )!;
      for (const [key, expected] of [
        ['showIncorrectIntroYear', true],
        ['getIntroYearMargin', 5],
        ['gameYear', -1],
      ] as const) {
        const res = cell.results.find((r) => r.key === key)!;
        expect(res.status).toBe('matched');
        expect(res.ours).toBe(expected);
        expect(res.owner).toBeTruthy();
      }
    }

    const infantryCell = report.cells.find(
      (c) => c.family === 'infantry' && c.verifierClass === 'TestInfantry',
    )!;
    for (const key of YEAR_KEYS) {
      expect(infantryCell.results.find((r) => r.key === key)?.status).toBe(
        'accepted-inapplicable',
      );
    }

    const diffMarginReport = compareSettings(
      [rows.find((r) => r.verifierClass === 'TestMek')!],
      (key, ctx) =>
        key === 'getIntroYearMargin'
          ? yearBehaviorLocalSetting(key, ctx, {
              checkCatalog: () => ({ ok: true }),
              evaluate: makeSyntheticYearEvaluator({
                introYear: 3052,
                componentName: 'ER Medium Laser',
                prefix: 'VAL-BM-011: ',
                margin: 3,
              }),
            })
          : defaultLocalSetting(key, ctx),
      acceptance.reference,
    );
    const diffRes = diffMarginReport.cells[0].results.find(
      (r) => r.key === 'getIntroYearMargin',
    )!;
    expect(diffRes.status).toBe('different');
    expect(diffRes.ours).toBe(3);

    const gapReport = compareSettings(
      [rows.find((r) => r.verifierClass === 'TestMek')!],
      (key, ctx) =>
        key === 'gameYear'
          ? yearBehaviorLocalSetting(key, ctx, {
              checkCatalog: () => ({ ok: true }),
              evaluate: makeSyntheticYearEvaluator({
                introYear: 3052,
                componentName: 'ER Medium Laser',
                prefix: 'VAL-BM-011: ',
                margin: 5,
                ignoreValidationYear: true,
              }),
            })
          : defaultLocalSetting(key, ctx),
      acceptance.reference,
    );
    expect(
      gapReport.cells[0].results.find((r) => r.key === 'gameYear')?.status,
    ).toBe('missing-local');
  });
});
