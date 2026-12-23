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
  ARMOR_CONSUMER_CELL_IDS,
  ARMOR_NON_CONSUMER_CELL_IDS,
  ARMOR_RULE_PINS,
  armorBehaviorLocalSetting,
  buildSubtypeArmorProbeDesigns,
  isArmorLimitError,
  probeAllArmorBehaviorCells,
  probeCellShowCorrectArmor,
  type ArmorConsumerCellId,
  type IArmorBehaviorProbeOptions,
} from '../unit-construction-armor-behavior';
import {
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
  ArmorConsumerCellId,
])[] = [
  ['aerospace', 'TestAero', 'aerospace/TestAero'],
  ['aerospace', 'TestSmallCraft', 'aerospace/TestSmallCraft'],
  ['battlearmor', 'TestBattleArmor', 'battlearmor/TestBattleArmor'],
  ['battlemechs', 'TestMek', 'battlemechs/TestMek'],
  ['capital', 'TestAdvancedAerospace', 'capital/TestAdvancedAerospace'],
  ['capital', 'TestSmallCraft', 'capital/TestSmallCraft'],
  ['protomeks', 'TestProtoMek', 'protomeks/TestProtoMek'],
];

const NON_CONSUMER_CELLS: readonly (readonly [string, string])[] = [
  ['aerospace', 'TestSupportVehicle'],
  ['infantry', 'TestInfantry'],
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
  test('matches goalPins in config/reference-policy/derivation.json and covers every showCorrectArmor consumer in SETTING_SPECS', () => {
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

    const spec = settingSpec('showCorrectArmor');
    expect(spec).toBeDefined();
    const expectedClasses = Object.keys(spec!.consumers).sort();
    expect(Object.keys(ARMOR_RULE_PINS).sort()).toEqual(expectedClasses);
    expect([...ARMOR_CONSUMER_CELL_IDS].sort()).toEqual(
      CONSUMER_CELLS.map(([, , id]) => id).sort(),
    );
    expect([...ARMOR_NON_CONSUMER_CELL_IDS].sort()).toEqual(
      NON_CONSUMER_CELLS.map(([family, cls]) => `${family}/${cls}`).sort(),
    );

    for (const cls of expectedClasses) {
      const pin = ARMOR_RULE_PINS[cls];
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
        'scripts/unit-parity/unit-construction-armor-behavior.ts',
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

describe('real production validator probes for showCorrectArmor across all 7 consumer cells', () => {
  test.each(CONSUMER_CELLS)(
    '%s/%s observes showCorrectArmor = true with valid baseline/at-limit controls and armor-specific over-limit rejection',
    (family, verifierClass) => {
      const result = probeCellShowCorrectArmor(family, verifierClass);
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
        expect(obs.armorErrors.length).toBeGreaterThan(0);
        expect(obs.nonArmorErrors).toEqual([]);
      }
    },
  );

  test('exercises every concrete subtype inside multi-handler showCorrectArmor cells', () => {
    expect(
      probeCellShowCorrectArmor('aerospace', 'TestAero').observations.map(
        (o) => o.subtype,
      ),
    ).toEqual(['AeroSpaceFighter', 'ConvFighter']);
    expect(
      probeCellShowCorrectArmor(
        'capital',
        'TestAdvancedAerospace',
      ).observations.map((o) => o.subtype),
    ).toEqual(['WarShip', 'JumpShip', 'SpaceStation']);
  });

  test('probeAllArmorBehaviorCells deterministically covers all 7 consumer cells', () => {
    const all = probeAllArmorBehaviorCells();
    expect(Object.keys(all).sort()).toEqual(
      [...ARMOR_CONSUMER_CELL_IDS].sort(),
    );
    expect(
      Object.values(all).filter(
        (res) => res.status === 'observed' && res.value === true,
      ),
    ).toHaveLength(7);
  });

  test('every atLimit and overLimit armor probe across all 10 subtypes stays within design tonnage', () => {
    const expectedSubtypes = [
      'AeroSpaceFighter',
      'BattleArmor',
      'BattleMech',
      'ConvFighter',
      'DropShip',
      'JumpShip',
      'ProtoMek',
      'SmallCraft',
      'SpaceStation',
      'WarShip',
    ];
    const checked: string[] = [];

    for (const cellId of ARMOR_CONSUMER_CELL_IDS) {
      const designs = buildSubtypeArmorProbeDesigns(cellId);
      for (const design of designs) {
        if (design.spec.kind === 'mech') {
          for (const candidate of [design.atLimit, design.overLimit]) {
            const state = new UnitLoaderService().mapToUnitState(
              candidate as typeof design.spec.baseline,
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
            expect(projected.allocatedWeight).toBeLessThanOrEqual(
              design.spec.designTons + 1e-9,
            );
          }
          checked.push(design.subtype);
          continue;
        }

        for (const candidate of [design.atLimit, design.overLimit]) {
          const weightFact = captureConstructionWeights(
            { path: `${design.subtype.toLowerCase()}/armor-probe.blk` },
            Buffer.from(candidate as string),
          );
          expect('failure' in weightFact).toBe(false);
          if ('failure' in weightFact) continue;
          expect(weightFact.roundedTotal).toBeLessThanOrEqual(
            design.spec.designTons + 1e-9,
          );
        }
        checked.push(design.subtype);
      }
    }

    expect(checked.sort()).toEqual(expectedSubtypes);
  });

  test.each(NON_CONSUMER_CELLS)(
    'non-consumer cell %s/%s is explicitly inapplicable with a pinned Java citation',
    (family, verifierClass) => {
      const result = probeCellShowCorrectArmor(family, verifierClass);
      expect(result.status).toBe('inapplicable');
      expect(result.value).toBeNull();
      expect(result.reason).toMatch(/Test\w+\.java:\d+/);

      const local = armorBehaviorLocalSetting({ family, verifierClass });
      expect(local).toHaveProperty('gap');
    },
  );

  test('real uninitialized equipment catalog fails closed as unsupported-fallback', () => {
    resetEquipmentLookupService();
    resetEquipmentRegistry();
    resetEquipmentLoader();
    const res = probeCellShowCorrectArmor('battlemechs', 'TestMek');
    expect(res.status).toBe('unsupported-fallback');
    expect(res.value).toBeNull();
    expect(
      armorBehaviorLocalSetting({
        family: 'battlemechs',
        verifierClass: 'TestMek',
      }),
    ).toHaveProperty('gap');
  });
});

describe('controls, armor-specific error attribution, and adverse detection', () => {
  const withEvaluator = (
    evaluate: NonNullable<IArmorBehaviorProbeOptions['evaluate']>,
  ): IArmorBehaviorProbeOptions => ({
    checkCatalog: () => ({ ok: true }),
    evaluate,
  });

  test('isArmorLimitError distinguishes armor limit errors from overweight, slot, and intro-year errors', () => {
    expect(
      isArmorLimitError('VAL-BM-013: Head armor (10) exceeds maximum (9)'),
    ).toBe(true);
    expect(isArmorLimitError('HEAD armor 5 exceeds maximum 4')).toBe(true);
    expect(
      isArmorLimitError('Total armor,401, is greater than the maximum: 400'),
    ).toBe(true);
    expect(
      isArmorLimitError(
        'More armor allocated than is available according to armor tonnage.',
      ),
    ).toBe(true);
    expect(
      isArmorLimitError(
        'Armor per trooper (11) exceeds maximum (10) for Medium',
      ),
    ).toBe(true);

    expect(
      isArmorLimitError(
        'VAL-UNIV-014: Total weight (55.0t) exceeds maximum weight (50.0t)',
      ),
    ).toBe(false);
    expect(isArmorLimitError('Weight: 55.0 is greater than 50.0')).toBe(false);
    expect(
      isArmorLimitError(
        'VAL-UNIV-015: Center Torso critical slot overflow (13/12)',
      ),
    ).toBe(false);
    expect(
      isArmorLimitError(
        'Ferro-Fibrous armor critical slot overflow in Left Torso',
      ),
    ).toBe(false);
    expect(
      isArmorLimitError('BA Standard (Basic) armor has intro date of 2863'),
    ).toBe(false);
  });

  test('rejects over-limit failures caused by unrelated overweight, slots, intro year, or mixed contamination', () => {
    const badMessages = [
      ['VAL-UNIV-014: Total weight exceeds 50t'],
      ['Weight: 55.0 is greater than 50.0'],
      ['VAL-UNIV-015: Critical slot overflow in Center Torso'],
      ['Ferro-Fibrous armor critical slot overflow in Left Torso'],
      ['BA Standard (Basic) armor has intro date of 2863'],
      [
        'VAL-BM-013: Head armor (10) exceeds maximum (9)',
        'VAL-UNIV-014: Total weight exceeds 50t',
      ],
    ];

    for (const errors of badMessages) {
      const res = probeCellShowCorrectArmor(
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
      expect(res.status).toBe('non-armor-rejection');
      expect(res.value).toBeNull();
      expect(
        armorBehaviorLocalSetting(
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

  test('observes showCorrectArmor = false when validator is alive but does not enforce armor limits', () => {
    const res = probeCellShowCorrectArmor(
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

    const local = armorBehaviorLocalSetting(
      { family: 'battlemechs', verifierClass: 'TestMek' },
      withEvaluator((req) =>
        req.variant === 'overweight'
          ? okOutcome(false, ['VAL-UNIV-014: Overweight'])
          : okOutcome(true),
      ),
    );
    expect(local).toEqual({
      value: false,
      owner: expect.stringContaining('BattleMechArmorLimits.ts'),
    });
  });

  test('fails closed on unexpected-skip, refusal (baseline/atLimit/parse/exception), catalog fallback, and drift', () => {
    const skipped = probeCellShowCorrectArmor(
      'battlemechs',
      'TestMek',
      withEvaluator(() => okOutcome(true)),
    );
    expect(skipped.status).toBe('unexpected-skip');
    expect(skipped.value).toBeNull();

    const baselineRejected = probeCellShowCorrectArmor(
      'protomeks',
      'TestProtoMek',
      withEvaluator((req) =>
        req.variant === 'baseline'
          ? okOutcome(false, ['baseline broken'])
          : okOutcome(true),
      ),
    );
    expect(baselineRejected.status).toBe('refusal');
    expect(baselineRejected.value).toBeNull();

    const atLimitRejected = probeCellShowCorrectArmor(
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

    const parseError = probeCellShowCorrectArmor(
      'aerospace',
      'TestSmallCraft',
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

    const catalogFallback = probeCellShowCorrectArmor(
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

    const unknown = probeCellShowCorrectArmor('future', 'TestFuture');
    expect(unknown.status).toBe('drift');
    expect(unknown.value).toBeNull();

    const handlerDrift = probeCellShowCorrectArmor(
      'capital',
      'TestSmallCraft',
      withEvaluator(() => ({
        stage: 'handler-drift',
        isValid: false,
        errors: [],
        warnings: [],
        handlerName: 'SmallCraftUnitHandler',
        failure: 'expected DropShipUnitHandler',
      })),
    );
    expect(handlerDrift.status).toBe('drift');

    const inconsistent = probeCellShowCorrectArmor(
      'battlemechs',
      'TestMek',
      withEvaluator((req) =>
        req.variant === 'overLimit' ? okOutcome(false, []) : okOutcome(true),
      ),
    );
    expect(inconsistent.status).toBe('drift');

    const subtypeSplit = probeCellShowCorrectArmor(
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
              'Total armor,401, is greater than the maximum: 400',
            ])
          : okOutcome(true);
      }),
    );
    expect(subtypeSplit.status).toBe('drift');
    expect(subtypeSplit.value).toBeNull();
  });
});

describe('integration seam with compareSettings', () => {
  test('plugs armorBehaviorLocalSetting into LocalSettingFn across all 7 consumers and non-consumers', () => {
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
      if (key === 'showCorrectArmor') {
        return armorBehaviorLocalSetting(ctx);
      }
      return defaultLocalSetting(key, ctx);
    };
    const report = compareSettings(rows, localSettings, acceptance.reference);

    for (const [family, verifierClass] of CONSUMER_CELLS) {
      const cell = report.cells.find(
        (c) => c.family === family && c.verifierClass === verifierClass,
      )!;
      const armor = cell.results.find((r) => r.key === 'showCorrectArmor')!;
      expect(armor.status).toBe('matched');
      expect(armor.ours).toBe(true);
      expect(armor.owner).toBeTruthy();
    }

    const tankArmor = report.cells
      .find((c) => c.family === 'vehicles' && c.verifierClass === 'TestTank')!
      .results.find((r) => r.key === 'showCorrectArmor')!;
    expect(tankArmor.status).toBe('accepted-inapplicable');

    const overweightOnlySettings: LocalSettingFn = (key, ctx) => {
      if (key === 'showCorrectArmor') {
        return armorBehaviorLocalSetting(ctx, {
          checkCatalog: () => ({ ok: true }),
          evaluate: (req) =>
            req.variant === 'baseline' || req.variant === 'atLimit'
              ? okOutcome(true)
              : okOutcome(false, ['VAL-UNIV-014: Overweight']),
        });
      }
      return defaultLocalSetting(key, ctx);
    };
    const gapReport = compareSettings(
      [rows[0]],
      overweightOnlySettings,
      acceptance.reference,
    );
    expect(
      gapReport.cells[0].results.find((r) => r.key === 'showCorrectArmor')
        ?.status,
    ).toBe('missing-local');

    const disabledArmorSettings: LocalSettingFn = (key, ctx) => {
      if (key === 'showCorrectArmor') {
        return armorBehaviorLocalSetting(ctx, {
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
      disabledArmorSettings,
      acceptance.reference,
    );
    expect(
      diffReport.cells[0].results.find((r) => r.key === 'showCorrectArmor')
        ?.status,
    ).toBe('different');
  });
});
