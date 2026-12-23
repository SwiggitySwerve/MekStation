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
  CRITICAL_CONSUMER_CELL_IDS,
  CRITICAL_NON_CONSUMER_CELL_IDS,
  CRITICAL_RULE_PINS,
  buildSubtypeCriticalProbeDesigns,
  criticalBehaviorLocalSetting,
  isCriticalSlotError,
  probeAllCriticalBehaviorCells,
  probeCellShowCorrectCritical,
  type CriticalConsumerCellId,
  type ICriticalBehaviorProbeOptions,
} from '../unit-construction-critical-behavior';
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

const CONSUMER_CELLS: readonly (readonly [
  string,
  string,
  CriticalConsumerCellId,
])[] = [
  ['aerospace', 'TestAero', 'aerospace/TestAero'],
  ['battlearmor', 'TestBattleArmor', 'battlearmor/TestBattleArmor'],
  ['battlemechs', 'TestMek', 'battlemechs/TestMek'],
];

const NON_CONSUMER_CELLS: readonly (readonly [string, string])[] = [
  ['aerospace', 'TestSmallCraft'],
  ['aerospace', 'TestSupportVehicle'],
  ['capital', 'TestAdvancedAerospace'],
  ['capital', 'TestSmallCraft'],
  ['infantry', 'TestInfantry'],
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

describe('pinned Java citations, consumer completeness, and module hygiene', () => {
  test('matches goalPins in config/reference-policy/derivation.json and covers every showCorrectCritical consumer in SETTING_SPECS', () => {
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

    const spec = settingSpec('showCorrectCritical');
    expect(spec).toBeDefined();
    const expectedClasses = Object.keys(spec!.consumers).sort();
    expect(Object.keys(CRITICAL_RULE_PINS).sort()).toEqual(expectedClasses);
    expect([...CRITICAL_CONSUMER_CELL_IDS].sort()).toEqual(
      CONSUMER_CELLS.map(([, , id]) => id).sort(),
    );
    expect([...CRITICAL_NON_CONSUMER_CELL_IDS].sort()).toEqual(
      NON_CONSUMER_CELLS.map(([family, cls]) => `${family}/${cls}`).sort(),
    );
    expect(
      [...CRITICAL_CONSUMER_CELL_IDS, ...CRITICAL_NON_CONSUMER_CELL_IDS].sort(),
    ).toEqual([...BEHAVIOR_CELL_IDS].sort());

    for (const cls of expectedClasses) {
      const pin = CRITICAL_RULE_PINS[cls];
      expect(pin).toBeDefined();
      expect(pin.megamekCommit).toBe(parsed.goalPins.megamek);
      expect(pin.site).toMatch(/Test\w+\.java:\d+/);
      expect(pin.xmlSite).toMatch(
        /TestXMLOption\.java:\d+|UnitVerifierOptions\.xml:\d+|EntityVerifier\.java:\d+/,
      );
    }
  });

  test('reuses shared modules cleanly with type-only settings import and zero fixture/catalog imports', () => {
    const source = fs.readFileSync(
      path.join(
        process.cwd(),
        'scripts/unit-parity/unit-construction-critical-behavior.ts',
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
    expect(source).not.toMatch(/__tests__\/fixtures/);
    expect(source).not.toMatch(/public\/data\/units/);
    expect(source).not.toMatch(/unit-construction-settings-acceptance\.json/);
  });
});

describe('real production validator probes for showCorrectCritical across all 3 consumer cells', () => {
  test.each(CONSUMER_CELLS)(
    '%s/%s observes showCorrectCritical = true with valid baseline/at-limit controls and critical-only over-limit rejection',
    (family, verifierClass) => {
      const result = probeCellShowCorrectCritical(family, verifierClass);
      expect(result.status).toBe('observed');
      expect(result.value).toBe(true);
      expect(result.owner).toBeTruthy();
      expect(result.javaPin?.megamekCommit).toBe(BEHAVIOR_GOAL_PINS.megamek);
      expect(result.observations.length).toBeGreaterThanOrEqual(1);

      for (const obs of result.observations) {
        expect(obs.status).toBe('observed');
        expect(obs.observed).toBe(true);
        expect(obs.baseline.stage).toBe('ok');
        expect(obs.baseline.isValid).toBe(true);
        expect(obs.baseline.errors).toEqual([]);
        expect(obs.atLimit.stage).toBe('ok');
        expect(obs.atLimit.isValid).toBe(true);
        expect(obs.atLimit.errors).toEqual([]);
        expect(obs.overweight.stage).toBe('ok');
        expect(obs.overweight.isValid).toBe(false);
        expect(obs.overweight.errors.length).toBeGreaterThan(0);
        expect(obs.overLimit.stage).toBe('ok');
        expect(obs.overLimit.isValid).toBe(false);
        expect(obs.criticalErrors.length).toBeGreaterThan(0);
        expect(obs.nonCriticalErrors).toEqual([]);
      }
    },
  );

  test('exercises both concrete subtypes inside aerospace/TestAero', () => {
    expect(
      probeCellShowCorrectCritical('aerospace', 'TestAero').observations.map(
        (o) => o.subtype,
      ),
    ).toEqual(['AeroSpaceFighter', 'ConvFighter']);
  });

  test('probeAllCriticalBehaviorCells deterministically covers all 3 consumer cells', () => {
    const all = probeAllCriticalBehaviorCells();
    expect(Object.keys(all).sort()).toEqual(
      [...CRITICAL_CONSUMER_CELL_IDS].sort(),
    );
    expect(
      Object.values(all).filter(
        (res) => res.status === 'observed' && res.value === true,
      ),
    ).toHaveLength(3);
  });

  test('every atLimit and overLimit critical probe across all 4 subtypes stays within design tonnage and has zero failed equipment', () => {
    const expectedSubtypes = [
      'AeroSpaceFighter',
      'BattleArmor',
      'BattleMech',
      'ConvFighter',
    ];
    const checked: string[] = [];
    const blkParser = new BlkParserService();

    for (const cellId of CRITICAL_CONSUMER_CELL_IDS) {
      const designs = buildSubtypeCriticalProbeDesigns(cellId);
      for (const design of designs) {
        if (design.spec.kind === 'mech') {
          for (const candidate of [design.atLimit, design.overLimit]) {
            const state = new UnitLoaderService().mapToUnitState(
              candidate as typeof design.spec.baseline,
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
          }
          checked.push(design.subtype);
          continue;
        }

        for (const candidate of [design.atLimit, design.overLimit]) {
          const blkText = candidate as string;
          const weightFact = captureConstructionWeights(
            { path: `${design.subtype.toLowerCase()}/critical-probe.blk` },
            Buffer.from(blkText),
          );
          expect('failure' in weightFact).toBe(false);
          if ('failure' in weightFact) continue;
          expect(weightFact.roundedTotal).toBeLessThanOrEqual(
            design.spec.designTons + 1e-9,
          );

          const parsed = blkParser.parse(blkText);
          expect(parsed.success).toBe(true);
          if (!parsed.success) continue;
          const failedEval = evaluateBlkFailedEquipment(parsed.data.document);
          expect(failedEval.loaderFailedEquipment).toEqual([]);
        }
        checked.push(design.subtype);
      }
    }

    expect(checked.sort()).toEqual(expectedSubtypes);
  });

  test.each(NON_CONSUMER_CELLS)(
    'non-consumer cell %s/%s is explicitly inapplicable with a pinned Java citation',
    (family, verifierClass) => {
      const result = probeCellShowCorrectCritical(family, verifierClass);
      expect(result.status).toBe('inapplicable');
      expect(result.value).toBeNull();
      expect(result.reason).toMatch(/Test\w+\.java:\d+/);

      const local = criticalBehaviorLocalSetting({ family, verifierClass });
      expect(local).toHaveProperty('gap');
    },
  );

  test('real uninitialized equipment catalog fails closed as unsupported-fallback', () => {
    resetEquipmentLookupService();
    resetEquipmentRegistry();
    resetEquipmentLoader();
    const res = probeCellShowCorrectCritical('battlemechs', 'TestMek');
    expect(res.status).toBe('unsupported-fallback');
    expect(res.value).toBeNull();
    expect(
      criticalBehaviorLocalSetting({
        family: 'battlemechs',
        verifierClass: 'TestMek',
      }),
    ).toHaveProperty('gap');
  });
});

describe('controls, critical-only error attribution, and adverse detection', () => {
  const withEvaluator = (
    evaluate: NonNullable<ICriticalBehaviorProbeOptions['evaluate']>,
  ): ICriticalBehaviorProbeOptions => ({
    checkCatalog: () => ({ ok: true }),
    evaluate,
  });

  test('isCriticalSlotError distinguishes critical-slot errors from overweight, failed-equipment, armor, unsupported-mass, and intro-year errors', () => {
    expect(
      isCriticalSlotError(
        'VAL-UNIV-015: Left Torso exceeds slot capacity by 1 (13/12 slots)',
      ),
    ).toBe(true);
    expect(
      isCriticalSlotError(
        'VAL-UNIV-015: Small Laser has an invalid slot in LT.',
      ),
    ).toBe(true);
    expect(
      isCriticalSlotError(
        'VAL-UNIV-015: Small Laser and Small Laser overlap in LT, slot 12.',
      ),
    ).toBe(true);
    expect(
      isCriticalSlotError('Nose has 6 weapons but it can only fit 5 weapons!'),
    ).toBe(true);
    expect(
      isCriticalSlotError(
        'Right Arm of Squad has 4 used criticalSlots, but only has 3 available critical slots!',
      ),
    ).toBe(true);
    expect(
      isCriticalSlotError(
        'Unallocated Equipment:\n- BA Recoilless Rifle (Heavy)',
      ),
    ).toBe(true);

    expect(
      isCriticalSlotError(
        'VAL-UNIV-014: Total weight (55.0t) exceeds maximum weight (50.0t)',
      ),
    ).toBe(false);
    expect(isCriticalSlotError('Weight: 55.0 is greater than 50.0')).toBe(
      false,
    );
    expect(
      isCriticalSlotError(
        'VAL-UNIV-016: Equipment that Failed to Load: NonexistentGun',
      ),
    ).toBe(false);
    expect(
      isCriticalSlotError('Equipment that Failed to Load: FakeSlotWeapon'),
    ).toBe(false);
    expect(
      isCriticalSlotError(
        'Failed equipment: UnknownSlotItem (0 critical slots)',
      ),
    ).toBe(false);
    expect(
      isCriticalSlotError(
        'Unsupported aerospace construction family: AeroSpaceFighter',
      ),
    ).toBe(false);
    expect(
      isCriticalSlotError('VAL-BM-013: Head armor (10) exceeds maximum (9)'),
    ).toBe(false);
    expect(
      isCriticalSlotError('Total armor,401, is greater than the maximum: 400'),
    ).toBe(false);
    expect(
      isCriticalSlotError(
        'Armor per trooper (11) exceeds maximum (10) for Medium',
      ),
    ).toBe(false);
    expect(
      isCriticalSlotError(
        'Large Re-engineered Laser has intro date of 3115 (slot check)',
      ),
    ).toBe(false);
  });

  test('rejects over-limit failures caused by overweight, failed equipment, unsupported mass, armor, intro year, or mixed contamination', () => {
    const badMessages = [
      ['VAL-UNIV-014: Total weight exceeds 50t'],
      ['Weight: 55.0 is greater than 50.0'],
      ['VAL-UNIV-016: Equipment that Failed to Load: UnknownLaser'],
      ['Equipment that Failed to Load: FakeSlotItem'],
      ['Unsupported aerospace construction family: AeroSpaceFighter'],
      ['VAL-BM-013: Head armor (10) exceeds maximum (9)'],
      ['Large Re-engineered Laser has intro date of 3115'],
      [
        'VAL-UNIV-015: Left Torso exceeds slot capacity by 1 (13/12 slots)',
        'VAL-UNIV-014: Total weight exceeds 50t',
      ],
      [
        'Nose has 6 weapons but it can only fit 5 weapons!',
        'Equipment that Failed to Load: GhostLaser',
      ],
    ];

    for (const errors of badMessages) {
      const res = probeCellShowCorrectCritical(
        'battlemechs',
        'TestMek',
        withEvaluator((req) => {
          if (req.variant === 'baseline' || req.variant === 'atLimit') {
            return okOutcome(true);
          }
          if (req.variant === 'overweight') {
            return okOutcome(false, ['VAL-UNIV-014: Overweight']);
          }
          return okOutcome(false, errors);
        }),
      );
      expect(res.status).toBe('non-critical-rejection');
      expect(res.value).toBeNull();
      expect(
        criticalBehaviorLocalSetting(
          { family: 'battlemechs', verifierClass: 'TestMek' },
          withEvaluator((req) =>
            req.variant === 'baseline' || req.variant === 'atLimit'
              ? okOutcome(true)
              : okOutcome(false, errors),
          ),
        ),
      ).toHaveProperty('gap');
    }
  });

  test('observes showCorrectCritical = false when validator is alive but does not enforce critical slots', () => {
    const res = probeCellShowCorrectCritical(
      'battlemechs',
      'TestMek',
      withEvaluator((req) => {
        if (req.variant === 'overweight') {
          return okOutcome(false, ['VAL-UNIV-014: Overweight']);
        }
        return okOutcome(true);
      }),
    );
    expect(res.status).toBe('observed');
    expect(res.value).toBe(false);

    const local = criticalBehaviorLocalSetting(
      { family: 'battlemechs', verifierClass: 'TestMek' },
      withEvaluator((req) =>
        req.variant === 'overweight'
          ? okOutcome(false, ['VAL-UNIV-014: Overweight'])
          : okOutcome(true),
      ),
    );
    expect(local).toEqual({
      value: false,
      owner: expect.stringContaining('CriticalSlotOverflowValidation.ts'),
    });
  });

  test('fails closed on unexpected-skip, refusal (baseline/atLimit/parse/exception), catalog fallback, and drift', () => {
    const skipped = probeCellShowCorrectCritical(
      'battlemechs',
      'TestMek',
      withEvaluator(() => okOutcome(true)),
    );
    expect(skipped.status).toBe('unexpected-skip');
    expect(skipped.value).toBeNull();

    const baselineRejected = probeCellShowCorrectCritical(
      'aerospace',
      'TestAero',
      withEvaluator((req) =>
        req.variant === 'baseline'
          ? okOutcome(false, ['baseline broken'])
          : okOutcome(true),
      ),
    );
    expect(baselineRejected.status).toBe('refusal');
    expect(baselineRejected.value).toBeNull();

    const atLimitRejected = probeCellShowCorrectCritical(
      'battlearmor',
      'TestBattleArmor',
      withEvaluator((req) =>
        req.variant === 'atLimit'
          ? okOutcome(false, ['at-limit control rejected'])
          : okOutcome(req.variant === 'baseline'),
      ),
    );
    expect(atLimitRejected.status).toBe('refusal');
    expect(atLimitRejected.value).toBeNull();

    const parseError = probeCellShowCorrectCritical(
      'aerospace',
      'TestAero',
      withEvaluator((req) =>
        req.variant === 'overLimit'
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

    const catalogFallback = probeCellShowCorrectCritical(
      'battlemechs',
      'TestMek',
      {
        checkCatalog: () => ({
          ok: false,
          reason: 'fallback catalog refused',
        }),
      },
    );
    expect(catalogFallback.status).toBe('unsupported-fallback');
    expect(catalogFallback.value).toBeNull();

    const unknown = probeCellShowCorrectCritical('future', 'TestFuture');
    expect(unknown.status).toBe('drift');
    expect(unknown.value).toBeNull();

    const handlerDrift = probeCellShowCorrectCritical(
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

    const inconsistent = probeCellShowCorrectCritical(
      'battlemechs',
      'TestMek',
      withEvaluator((req) =>
        req.variant === 'overLimit' ? okOutcome(false, []) : okOutcome(true),
      ),
    );
    expect(inconsistent.status).toBe('drift');

    const subtypeSplit = probeCellShowCorrectCritical(
      'aerospace',
      'TestAero',
      withEvaluator((req) => {
        if (req.variant === 'baseline' || req.variant === 'atLimit') {
          return okOutcome(true);
        }
        if (req.variant === 'overweight') {
          return okOutcome(false, ['Weight: 62.0 is greater than 50.0']);
        }
        return req.subtype === 'AeroSpaceFighter'
          ? okOutcome(false, [
              'Nose has 6 weapons but it can only fit 5 weapons!',
            ])
          : okOutcome(true);
      }),
    );
    expect(subtypeSplit.status).toBe('drift');
    expect(subtypeSplit.value).toBeNull();
  });
});

describe('integration seam with compareSettings', () => {
  test('plugs criticalBehaviorLocalSetting into LocalSettingFn across all 3 consumers and non-consumers', () => {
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
      ...CONSUMER_CELLS.map(([family, verifierClass]) => ({
        path: `${family}/${verifierClass}.unit`,
        family,
        verifierClass,
        settings: baseSettings,
        javaWeights: {},
      })),
      {
        path: 'vehicles/TestTank.blk',
        family: 'vehicles',
        verifierClass: 'TestTank',
        settings: baseSettings,
        javaWeights: {},
      },
    ];

    const localSettings: LocalSettingFn = (key, ctx) => {
      if (key === 'showCorrectCritical') {
        return criticalBehaviorLocalSetting(ctx);
      }
      return defaultLocalSetting(key, ctx);
    };
    const report = compareSettings(rows, localSettings, acceptance.reference);

    for (const [family, verifierClass] of CONSUMER_CELLS) {
      const cell = report.cells.find(
        (c) => c.family === family && c.verifierClass === verifierClass,
      )!;
      const critical = cell.results.find(
        (r) => r.key === 'showCorrectCritical',
      )!;
      expect(critical.status).toBe('matched');
      expect(critical.ours).toBe(true);
      expect(critical.owner).toBeTruthy();
    }

    const tankCritical = report.cells
      .find((c) => c.family === 'vehicles' && c.verifierClass === 'TestTank')!
      .results.find((r) => r.key === 'showCorrectCritical')!;
    expect(tankCritical.status).toBe('accepted-inapplicable');

    const failedEquipOnlySettings: LocalSettingFn = (key, ctx) => {
      if (key === 'showCorrectCritical') {
        return criticalBehaviorLocalSetting(ctx, {
          checkCatalog: () => ({ ok: true }),
          evaluate: (req) =>
            req.variant === 'baseline' || req.variant === 'atLimit'
              ? okOutcome(true)
              : okOutcome(false, ['Equipment that Failed to Load: UnknownGun']),
        });
      }
      return defaultLocalSetting(key, ctx);
    };
    const gapReport = compareSettings(
      [rows[0]],
      failedEquipOnlySettings,
      acceptance.reference,
    );
    expect(
      gapReport.cells[0].results.find((r) => r.key === 'showCorrectCritical')
        ?.status,
    ).toBe('missing-local');

    const disabledCriticalSettings: LocalSettingFn = (key, ctx) => {
      if (key === 'showCorrectCritical') {
        return criticalBehaviorLocalSetting(ctx, {
          checkCatalog: () => ({ ok: true }),
          evaluate: (req) =>
            req.variant === 'overweight'
              ? okOutcome(false, ['Weight: 62.0 is greater than 50.0'])
              : okOutcome(true),
        });
      }
      return defaultLocalSetting(key, ctx);
    };
    const diffReport = compareSettings(
      [rows[0]],
      disabledCriticalSettings,
      acceptance.reference,
    );
    expect(
      diffReport.cells[0].results.find((r) => r.key === 'showCorrectCritical')
        ?.status,
    ).toBe('different');
  });
});
