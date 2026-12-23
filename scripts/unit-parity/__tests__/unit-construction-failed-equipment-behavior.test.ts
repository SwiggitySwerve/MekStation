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
import { FailedEquipmentValidation } from '../../../packages/engine/src/services/validation/rules/universal/FailedEquipmentValidation';
import { resetUnitValidationOrchestrator } from '../../../packages/engine/src/services/validation/UnitValidationOrchestrator';
import {
  FAILED_EQUIPMENT_IGNORE_BY_PROFILE,
  failedEquipmentErrors,
} from '../../../packages/engine/src/utils/validation/failedEquipment';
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
  FAILED_EQUIPMENT_RULE_PINS,
  UNKNOWN_FAILED_EQUIPMENT_TOKEN,
  defaultEvaluateFailedEquipment,
  failedEquipmentBehaviorLocalSetting,
  probeAllFailedEquipmentCells,
  probeCellShowFailedEquip,
  type IFailedEquipmentProbeOptions,
} from '../unit-construction-failed-equipment-behavior';
import {
  compareSettings,
  defaultLocalSetting,
  type ISettingContext,
  type ISettingsRow,
  type LocalSetting,
  type LocalSettingFn,
} from '../unit-construction-settings';
import acceptance from '../unit-construction-settings-acceptance.json';
import { renderMechCalculations } from '../unit-construction-validity';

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

const ACTIVE_FAILED_EQUIP_CELLS: readonly (readonly [string, string])[] = [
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
  parsedFailedEquipment?: readonly string[],
): IValidationOutcome => ({
  stage: 'ok',
  isValid,
  errors,
  warnings: [],
  handlerName,
  ...(parsedFailedEquipment !== undefined ? { parsedFailedEquipment } : {}),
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

describe('pinned Java citations and module hygiene', () => {
  test('matches goalPins in config/reference-policy/derivation.json and pins all 8 active verifier classes', () => {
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

    const activeVerifiers = [
      ...new Set(ACTIVE_FAILED_EQUIP_CELLS.map(([, cls]) => cls)),
    ].sort();
    expect(Object.keys(FAILED_EQUIPMENT_RULE_PINS).sort()).toEqual(
      activeVerifiers,
    );
    for (const cls of activeVerifiers) {
      const pin = FAILED_EQUIPMENT_RULE_PINS[cls];
      expect(pin.megamekCommit).toBe(BEHAVIOR_GOAL_PINS.megamek);
      expect(pin.site).toMatch(/Test\w+\.java:\d+/);
      expect(pin.xmlSite).toMatch(
        /TestXMLOption\.java:\d+|UnitVerifierOptions\.xml:\d+|EntityVerifier\.java:\d+/,
      );
    }
  });

  test('uses type-only import from unit-construction-settings and avoids fixtures/catalogs', () => {
    const source = fs.readFileSync(
      path.join(
        process.cwd(),
        'scripts/unit-parity/unit-construction-failed-equipment-behavior.ts',
      ),
      'utf8',
    );
    expect(source).toMatch(
      /import\s+type\s*\{[\s\S]*?\}\s*from\s*['"]\.\/unit-construction-settings['"]/,
    );
    expect(source).not.toMatch(
      /import\s*\{[\s\S]*?\}\s*from\s*['"]\.\/unit-construction-settings['"]/,
    );
    expect(source).not.toMatch(/__tests__\/fixtures/);
    expect(source).not.toMatch(/public\/data\/units/);
    expect(source).not.toMatch(/unit-construction-settings-acceptance\.json/);

    // Compile-time & runtime signature check for the exported adapter.
    const adapter: (
      ctx: Pick<ISettingContext, 'family' | 'verifierClass'>,
    ) => LocalSetting = failedEquipmentBehaviorLocalSetting;
    const sample = adapter({
      family: 'vehicles',
      verifierClass: 'TestTank',
    });
    expect(sample).toHaveProperty('value', true);
  });
});

describe('real production validator probes for showFailedEquip across all 11 cells', () => {
  test.each(ACTIVE_FAILED_EQUIP_CELLS)(
    '%s/%s observes showFailedEquip = true with clean baseline, valid control, and specific unknown-equipment rejection',
    (family, verifierClass) => {
      const result = probeCellShowFailedEquip(family, verifierClass);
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
        expect(obs.validControl.stage).toBe('ok');
        expect(obs.validControl.isValid).toBe(true);
        expect(obs.validControl.errors).toEqual([]);
        expect(obs.unknown.stage).toBe('ok');
        expect(obs.unknown.isValid).toBe(false);
        expect(obs.unknown.errors).toContain(obs.expectedFailedError);
      }
    },
  );

  test('exercises every concrete subtype inside multi-handler cells', () => {
    expect(
      probeCellShowFailedEquip('vehicles', 'TestTank').observations.map(
        (o) => o.subtype,
      ),
    ).toEqual(['Tank', 'VTOL']);
    expect(
      probeCellShowFailedEquip('aerospace', 'TestAero').observations.map(
        (o) => o.subtype,
      ),
    ).toEqual(['AeroSpaceFighter', 'ConvFighter']);
    expect(
      probeCellShowFailedEquip(
        'capital',
        'TestAdvancedAerospace',
      ).observations.map((o) => o.subtype),
    ).toEqual(['WarShip', 'JumpShip', 'SpaceStation']);
  });

  test('BattleMech MTF probe verifies valid control mounts +0.5 t, all 4 exact Mek ignores pass, and all 5 near-misses fail specifically', () => {
    const capturedWeights: Partial<
      Record<'baseline' | 'valid-control', number>
    > = {};
    const result = probeCellShowFailedEquip('battlemechs', 'TestMek', {
      evaluate: (evalReq) => {
        if (
          (evalReq.probeCase === 'baseline' ||
            evalReq.probeCase === 'valid-control') &&
          evalReq.request.spec.kind === 'mech'
        ) {
          const state = new UnitLoaderService().mapToUnitState(
            evalReq.request.spec[evalReq.request.variant],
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
          capturedWeights[evalReq.probeCase] = projected.allocatedWeight;
        }
        return defaultEvaluateFailedEquipment(evalReq);
      },
    });
    expect(result.status).toBe('observed');
    expect(result.value).toBe(true);
    expect(result.observations).toHaveLength(1);
    expect(capturedWeights.baseline).toBeCloseTo(45, 9);
    expect(capturedWeights['valid-control']).toBeCloseTo(45.5, 9);

    const obs = result.observations[0];
    expect(obs.unknown.errors).toEqual([obs.expectedFailedError]);
    expect(obs.mekIgnores).toBeDefined();
    expect(obs.mekIgnores!.map((entry) => entry.token)).toEqual([
      ...FAILED_EQUIPMENT_IGNORE_BY_PROFILE.mek,
    ]);
    for (const ignored of obs.mekIgnores!) {
      expect(ignored.outcome.stage).toBe('ok');
      expect(ignored.outcome.isValid).toBe(true);
      expect(ignored.outcome.errors).toEqual([]);
    }

    expect(obs.mekNearMisses).toBeDefined();
    expect(obs.mekNearMisses!).toHaveLength(
      FAILED_EQUIPMENT_IGNORE_BY_PROFILE.mek.length + 1,
    );
    expect(obs.mekNearMisses!.map((entry) => entry.token)).toContain(
      `${FAILED_EQUIPMENT_IGNORE_BY_PROFILE.mek[0]} II`,
    );
    for (const nearMiss of obs.mekNearMisses!) {
      expect(nearMiss.outcome.stage).toBe('ok');
      expect(nearMiss.outcome.isValid).toBe(false);
      expect(nearMiss.outcome.errors).toEqual([
        `${FailedEquipmentValidation.id}: ${failedEquipmentErrors([nearMiss.token], { profile: 'mek' })[0]}`,
      ]);
    }
  });

  test('verifies exact error specificity across all 14 active subtypes (zero unrelated mass or slot failures)', () => {
    const all = probeAllFailedEquipmentCells();
    const singleErrorSubtypes = new Set([
      'BattleMech',
      'ProtoMek',
      'Tank',
      'VTOL',
    ]);
    const dualTokenMassSubtypes = new Set([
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
    const seen = new Set<string>();
    for (const cell of Object.values(all)) {
      if (cell.status !== 'observed') continue;
      for (const obs of cell.observations) {
        seen.add(obs.subtype);
        if (obs.subtype !== 'BattleMech') {
          expect(obs.baseline.parsedFailedEquipment).toEqual([]);
          expect(obs.validControl.parsedFailedEquipment).toEqual([]);
          expect(obs.unknown.parsedFailedEquipment).toEqual(
            obs.subtype === 'ProtoMek' ? [] : [UNKNOWN_FAILED_EQUIPMENT_TOKEN],
          );
        }
        if (singleErrorSubtypes.has(obs.subtype)) {
          expect(obs.unknown.errors).toEqual([obs.expectedFailedError]);
        } else if (dualTokenMassSubtypes.has(obs.subtype)) {
          expect(obs.unknown.errors).toContain(obs.expectedFailedError);
          const extra = obs.unknown.errors.filter(
            (e) => e !== obs.expectedFailedError,
          );
          if (obs.subtype === 'SupportTank') expect(extra).toHaveLength(1);
          else expect(extra.length).toBeLessThanOrEqual(1);
          for (const msg of extra) {
            expect(msg).toMatch(/^Construction weight unavailable:/);
            expect(msg).toContain(UNKNOWN_FAILED_EQUIPMENT_TOKEN);
          }
        }
      }
    }
    expect([...seen].sort()).toEqual(
      [...singleErrorSubtypes, ...dualTokenMassSubtypes].sort(),
    );
  });

  test('ProtoMek exercises both the retained-mount BLK loader negative control and explicit supplied failedEquipment on the verifier', () => {
    const result = probeCellShowFailedEquip('protomeks', 'TestProtoMek');
    expect(result.status).toBe('observed');
    expect(result.value).toBe(true);
    expect(result.observations).toHaveLength(1);

    const obs = result.observations[0];
    const expectedUnavailableMass = `Construction weight unavailable: ${UNKNOWN_FAILED_EQUIPMENT_TOKEN}`;

    expect(obs.owner).toContain('BLKProtoMekFile.java:216-247');
    expect(obs.owner).toContain('retains');
    expect(obs.owner).toContain('unavailable mass');
    expect(obs.owner).toContain('TestProtoMek.java:265');
    expect(obs.owner).not.toMatch(/BLKProtoMekFile\.java:216-247 loader drop/);
    expect(obs.mountSite).toContain('retained raw mount');
    expect(obs.mountSite).not.toContain('(loader drop)');

    expect(obs.baseline.stage).toBe('ok');
    expect(obs.baseline.isValid).toBe(true);
    expect(obs.baseline.errors).toEqual([]);
    expect(obs.baseline.parsedFailedEquipment).toEqual([]);

    expect(obs.validControl.stage).toBe('ok');
    expect(obs.validControl.isValid).toBe(true);
    expect(obs.validControl.errors).toEqual([]);
    expect(obs.validControl.parsedFailedEquipment).toEqual([]);

    expect(obs.protoMekLoaderNegativeControl).toBeDefined();
    expect(obs.protoMekLoaderNegativeControl!.stage).toBe('ok');
    expect(obs.protoMekLoaderNegativeControl!.parsedFailedEquipment).toEqual(
      [],
    );
    expect(obs.protoMekLoaderNegativeControl!.isValid).toBe(false);
    expect(obs.protoMekLoaderNegativeControl!.errors).toEqual([
      expectedUnavailableMass,
    ]);

    expect(obs.unknown.stage).toBe('ok');
    expect(obs.unknown.parsedFailedEquipment).toEqual([]);
    expect(obs.unknown.isValid).toBe(false);
    expect(obs.unknown.errors).toEqual([
      failedEquipmentErrors([UNKNOWN_FAILED_EQUIPMENT_TOKEN], {
        profile: 'protomek',
      })[0],
    ]);
  });

  test('infantry/TestInfantry is explicitly inapplicable for showFailedEquip', () => {
    const result = probeCellShowFailedEquip('infantry', 'TestInfantry');
    expect(result.status).toBe('inapplicable');
    expect(result.value).toBeNull();
    expect(result.reason).toContain('TestInfantry.java:176-307');

    const local = failedEquipmentBehaviorLocalSetting({
      family: 'infantry',
      verifierClass: 'TestInfantry',
    });
    expect(local).toHaveProperty('gap');
  });

  test('probeAllFailedEquipmentCells covers all 11 cells deterministically', () => {
    const all = probeAllFailedEquipmentCells();
    expect(Object.keys(all).sort()).toEqual([...BEHAVIOR_CELL_IDS].sort());
    expect(
      Object.values(all).filter((r) => r.status === 'observed'),
    ).toHaveLength(10);
    expect(
      Object.values(all).filter((r) => r.status === 'inapplicable'),
    ).toHaveLength(1);
  });

  test('uninitialized equipment catalog fails closed as unsupported-fallback', () => {
    resetEquipmentLookupService();
    resetEquipmentRegistry();
    resetEquipmentLoader();
    const res = probeCellShowFailedEquip('battlemechs', 'TestMek');
    expect(res.status).toBe('unsupported-fallback');
    expect(res.value).toBeNull();
    const local = failedEquipmentBehaviorLocalSetting({
      family: 'battlemechs',
      verifierClass: 'TestMek',
    });
    expect(local).toHaveProperty('gap');
  });
});

describe('adverse-condition detection: specificity, controls, Mek ignores, ProtoMek dual check, and drift', () => {
  const withEvaluator = (
    evaluate: NonNullable<IFailedEquipmentProbeOptions['evaluate']>,
  ): IFailedEquipmentProbeOptions => ({
    checkCatalog: () => ({ ok: true }),
    evaluate,
  });

  test('refuses unrelated mass or slot rejection when failed-equipment error is absent', () => {
    const unrelatedMassOnly = probeCellShowFailedEquip(
      'vehicles',
      'TestTank',
      withEvaluator((req) => {
        if (req.probeCase === 'unknown') {
          return okOutcome(false, [
            'Weight: 55.0 tons is greater than 50.0 tons',
          ]);
        }
        return okOutcome(true);
      }),
    );
    expect(unrelatedMassOnly.status).toBe('refusal');
    expect(unrelatedMassOnly.value).toBeNull();
    expect(unrelatedMassOnly.reason).toMatch(/unrelated|failed-equipment/i);

    const unrelatedSlotOnly = probeCellShowFailedEquip(
      'battlemechs',
      'TestMek',
      withEvaluator((req) => {
        if (req.probeCase === 'unknown' || req.probeCase === 'mek-near-miss') {
          return okOutcome(false, [
            'VAL-UNIV-015: Location LT exceeds critical slot capacity',
          ]);
        }
        return okOutcome(true);
      }),
    );
    expect(unrelatedSlotOnly.status).toBe('refusal');
    expect(unrelatedSlotOnly.value).toBeNull();

    const unavailableMassOnly = probeCellShowFailedEquip(
      'aerospace',
      'TestAero',
      withEvaluator((req) => {
        if (req.probeCase === 'unknown') {
          return okOutcome(false, [
            `Construction weight unavailable: Unresolved aerospace equipment token "${UNKNOWN_FAILED_EQUIPMENT_TOKEN}"`,
          ]);
        }
        return okOutcome(true);
      }),
    );
    expect(unavailableMassOnly.status).toBe('refusal');
    expect(unavailableMassOnly.value).toBeNull();
  });

  test('flags drift when an unrelated overweight, slot, or non-token unavailable-mass failure accompanies the failed-equipment error', () => {
    const expectedTankErr = failedEquipmentErrors(
      [UNKNOWN_FAILED_EQUIPMENT_TOKEN],
      { profile: 'tank' },
    )[0];
    const mixedErrors = probeCellShowFailedEquip(
      'vehicles',
      'TestTank',
      withEvaluator((req) => {
        if (req.probeCase === 'unknown') {
          return okOutcome(false, [
            expectedTankErr,
            'Weight: 55.0 tons is greater than 50.0 tons',
          ]);
        }
        return okOutcome(true);
      }),
    );
    expect(mixedErrors.status).toBe('drift');
    expect(mixedErrors.value).toBeNull();
    expect(mixedErrors.reason).toMatch(/unrelated/i);

    const genericUnavailableMass = probeCellShowFailedEquip(
      'aerospace',
      'TestSmallCraft',
      withEvaluator((req) => {
        if (req.probeCase === 'unknown') {
          return okOutcome(false, [
            failedEquipmentErrors([UNKNOWN_FAILED_EQUIPMENT_TOKEN], {
              profile: 'aero',
            })[0],
            'Construction weight unavailable: missing engine rating',
          ]);
        }
        return okOutcome(true);
      }),
    );
    expect(genericUnavailableMass.status).toBe('drift');
    expect(genericUnavailableMass.value).toBeNull();
  });

  test('detects unexpected-skip when unknown equipment passes validation', () => {
    const skipped = probeCellShowFailedEquip(
      'vehicles',
      'TestTank',
      withEvaluator(() => okOutcome(true)),
    );
    expect(skipped.status).toBe('unexpected-skip');
    expect(skipped.value).toBeNull();
    expect(
      failedEquipmentBehaviorLocalSetting(
        { family: 'vehicles', verifierClass: 'TestTank' },
        withEvaluator(() => okOutcome(true)),
      ),
    ).toHaveProperty('gap');
  });

  test('detects refusal when valid control or baseline is rejected or parsing fails', () => {
    const validControlRejected = probeCellShowFailedEquip(
      'vehicles',
      'TestTank',
      withEvaluator((req) => {
        if (req.probeCase === 'valid-control') {
          return okOutcome(false, ['valid item rejected']);
        }
        if (req.probeCase === 'unknown') {
          return okOutcome(
            false,
            failedEquipmentErrors([UNKNOWN_FAILED_EQUIPMENT_TOKEN], {
              profile: 'tank',
            }),
          );
        }
        return okOutcome(true);
      }),
    );
    expect(validControlRejected.status).toBe('refusal');
    expect(validControlRejected.value).toBeNull();

    const parseError = probeCellShowFailedEquip(
      'aerospace',
      'TestSmallCraft',
      withEvaluator((req) =>
        req.probeCase === 'baseline'
          ? {
              stage: 'parse-error',
              isValid: false,
              errors: ['bad blk'],
              warnings: [],
              handlerName: null,
              failure: 'parse failed',
            }
          : okOutcome(true),
      ),
    );
    expect(parseError.status).toBe('refusal');
    expect(parseError.value).toBeNull();
  });

  test('detects drift when a Mek exact ignore is rejected or a Mek case near-miss is accepted', () => {
    const expectedUnknown = `${FailedEquipmentValidation.id}: ${failedEquipmentErrors([UNKNOWN_FAILED_EQUIPMENT_TOKEN], { profile: 'mek' })[0]}`;
    const ignoreRejected = probeCellShowFailedEquip(
      'battlemechs',
      'TestMek',
      withEvaluator((req) => {
        if (req.probeCase === 'unknown') {
          return okOutcome(false, [expectedUnknown]);
        }
        if (req.probeCase === 'mek-ignore' && req.token === 'CC Sensors') {
          return okOutcome(false, [
            `${FailedEquipmentValidation.id}: Equipment that Failed to Load: CC Sensors`,
          ]);
        }
        if (req.probeCase === 'mek-near-miss' && req.token) {
          return okOutcome(false, [
            `${FailedEquipmentValidation.id}: Equipment that Failed to Load: ${req.token}`,
          ]);
        }
        return okOutcome(true);
      }),
    );
    expect(ignoreRejected.status).toBe('drift');
    expect(ignoreRejected.value).toBeNull();
    expect(ignoreRejected.reason).toContain('CC Sensors');

    const nearMissAccepted = probeCellShowFailedEquip(
      'battlemechs',
      'TestMek',
      withEvaluator((req) => {
        if (req.probeCase === 'unknown') {
          return okOutcome(false, [expectedUnknown]);
        }
        if (req.probeCase === 'mek-near-miss') {
          return okOutcome(true);
        }
        return okOutcome(true);
      }),
    );
    expect(nearMissAccepted.status).toBe('drift');
    expect(nearMissAccepted.value).toBeNull();
    expect(nearMissAccepted.reason).toMatch(/near-miss/i);
  });

  test('discriminates every ProtoMek loader negative-control, positive-control, and supplied-failedEquipment branch', () => {
    const expectedProto = failedEquipmentErrors(
      [UNKNOWN_FAILED_EQUIPMENT_TOKEN],
      { profile: 'protomek' },
    )[0];
    const expectedProtoMass = `Construction weight unavailable: ${UNKNOWN_FAILED_EQUIPMENT_TOKEN}`;

    const protoHarness = (overrides: {
      baseline?: IValidationOutcome;
      validControl?: IValidationOutcome;
      loaderUnknown?: IValidationOutcome;
      suppliedFailed?: IValidationOutcome;
    }) =>
      probeCellShowFailedEquip(
        'protomeks',
        'TestProtoMek',
        withEvaluator((req) => {
          if (req.probeCase === 'baseline') {
            return (
              overrides.baseline ??
              okOutcome(true, [], 'ProtoMechUnitHandler', [])
            );
          }
          if (req.probeCase === 'valid-control') {
            return (
              overrides.validControl ??
              okOutcome(true, [], 'ProtoMechUnitHandler', [])
            );
          }
          if (req.probeCase === 'protomek-loader-unknown') {
            return (
              overrides.loaderUnknown ??
              okOutcome(false, [expectedProtoMass], 'ProtoMechUnitHandler', [])
            );
          }
          if (req.probeCase === 'protomek-supplied-failed') {
            return (
              overrides.suppliedFailed ??
              okOutcome(false, [expectedProto], 'ProtoMechUnitHandler', [])
            );
          }
          return okOutcome(true, [], 'ProtoMechUnitHandler', []);
        }),
      );

    // 1. Clean exact boundary observes true.
    const cleanObserved = protoHarness({});
    expect(cleanObserved.status).toBe('observed');
    expect(cleanObserved.value).toBe(true);

    // 2. Missing captured parsedFailedEquipment state drifts.
    const missingParsedState = protoHarness({
      loaderUnknown: okOutcome(
        false,
        [expectedProtoMass],
        'ProtoMechUnitHandler',
      ),
    });
    expect(missingParsedState.status).toBe('drift');
    expect(missingParsedState.value).toBeNull();
    expect(missingParsedState.reason).toMatch(/parsedFailedEquipment/i);

    // 3. Populated parsedFailedEquipment on native BLK load drifts even when errors only show unavailable mass.
    const populatedParsedState = protoHarness({
      loaderUnknown: okOutcome(
        false,
        [expectedProtoMass],
        'ProtoMechUnitHandler',
        [UNKNOWN_FAILED_EQUIPMENT_TOKEN],
      ),
    });
    expect(populatedParsedState.status).toBe('drift');
    expect(populatedParsedState.value).toBeNull();
    expect(populatedParsedState.reason).toMatch(/parsedFailedEquipment/i);
    expect(populatedParsedState.reason).toContain(
      'BLKProtoMekFile.java:216-247',
    );

    // 4. Failed-equipment error emitted on native BLK load drifts (alone, alongside mass refusal, or other token).
    const loaderFailedEquipOnly = protoHarness({
      loaderUnknown: okOutcome(
        false,
        [expectedProto],
        'ProtoMechUnitHandler',
        [],
      ),
    });
    expect(loaderFailedEquipOnly.status).toBe('drift');
    expect(loaderFailedEquipOnly.value).toBeNull();
    expect(loaderFailedEquipOnly.reason).toMatch(/failed-equipment/i);

    const loaderFailedEquipWithMass = protoHarness({
      loaderUnknown: okOutcome(
        false,
        [expectedProtoMass, expectedProto],
        'ProtoMechUnitHandler',
        [],
      ),
    });
    expect(loaderFailedEquipWithMass.status).toBe('drift');
    expect(loaderFailedEquipWithMass.value).toBeNull();
    expect(loaderFailedEquipWithMass.reason).toMatch(/failed-equipment/i);

    const loaderOtherFailedEquip = protoHarness({
      loaderUnknown: okOutcome(
        false,
        ['Equipment that Failed to Load: OtherUnknownItem'],
        'ProtoMechUnitHandler',
        [],
      ),
    });
    expect(loaderOtherFailedEquip.status).toBe('drift');
    expect(loaderOtherFailedEquip.value).toBeNull();
    expect(loaderOtherFailedEquip.reason).toMatch(/failed-equipment/i);

    // 5. Accepting isValid=true without the independently required unavailable-mass refusal drifts.
    const loaderSilentlyValid = protoHarness({
      loaderUnknown: okOutcome(true, [], 'ProtoMechUnitHandler', []),
    });
    expect(loaderSilentlyValid.status).toBe('drift');
    expect(loaderSilentlyValid.value).toBeNull();
    expect(loaderSilentlyValid.reason).toContain('isValid=true');
    expect(loaderSilentlyValid.reason).toMatch(/unavailable-mass refusal/i);

    // 6. Generic, wrong-token, or suffixed unavailable-mass errors drift.
    const genericUnavailableMass = protoHarness({
      loaderUnknown: okOutcome(
        false,
        ['Construction weight unavailable: unresolved ProtoMech mass'],
        'ProtoMechUnitHandler',
        [],
      ),
    });
    expect(genericUnavailableMass.status).toBe('drift');
    expect(genericUnavailableMass.value).toBeNull();
    expect(genericUnavailableMass.reason).toMatch(/unavailable-mass refusal/i);

    const wrongTokenUnavailableMass = protoHarness({
      loaderUnknown: okOutcome(
        false,
        ['Construction weight unavailable: OtherUnknownItem'],
        'ProtoMechUnitHandler',
        [],
      ),
    });
    expect(wrongTokenUnavailableMass.status).toBe('drift');
    expect(wrongTokenUnavailableMass.value).toBeNull();

    const extraReasonUnavailableMass = protoHarness({
      loaderUnknown: okOutcome(
        false,
        [`${expectedProtoMass}; ExtraReason`],
        'ProtoMechUnitHandler',
        [],
      ),
    });
    expect(extraReasonUnavailableMass.status).toBe('drift');
    expect(extraReasonUnavailableMass.value).toBeNull();

    // 7. Unrelated or duplicate errors accompanying unavailable-mass refusal drift.
    const unrelatedOnly = protoHarness({
      loaderUnknown: okOutcome(
        false,
        ['Weight: 6000.0 kg is greater than 5000.0 kg'],
        'ProtoMechUnitHandler',
        [],
      ),
    });
    expect(unrelatedOnly.status).toBe('drift');
    expect(unrelatedOnly.value).toBeNull();

    const mixedWithUnrelated = protoHarness({
      loaderUnknown: okOutcome(
        false,
        [expectedProtoMass, 'Weight: 6000.0 kg is greater than 5000.0 kg'],
        'ProtoMechUnitHandler',
        [],
      ),
    });
    expect(mixedWithUnrelated.status).toBe('drift');
    expect(mixedWithUnrelated.value).toBeNull();
    expect(mixedWithUnrelated.reason).toMatch(/unrelated/i);

    const duplicateUnavailableMass = protoHarness({
      loaderUnknown: okOutcome(
        false,
        [expectedProtoMass, expectedProtoMass],
        'ProtoMechUnitHandler',
        [],
      ),
    });
    expect(duplicateUnavailableMass.status).toBe('drift');
    expect(duplicateUnavailableMass.value).toBeNull();
    expect(duplicateUnavailableMass.reason).toMatch(/single/i);

    // 8. Known-item clean positive control and baseline remain discriminating.
    const baselinePopulatedFailed = protoHarness({
      baseline: okOutcome(true, [], 'ProtoMechUnitHandler', [
        'CLMicroPulseLaser',
      ]),
    });
    expect(baselinePopulatedFailed.status).toBe('drift');
    expect(baselinePopulatedFailed.value).toBeNull();
    expect(baselinePopulatedFailed.reason).toMatch(/parsedFailedEquipment/i);

    const validControlRejected = protoHarness({
      validControl: okOutcome(
        false,
        ['Construction weight unavailable: CLERSmallLaser'],
        'ProtoMechUnitHandler',
        [],
      ),
    });
    expect(validControlRejected.status).toBe('refusal');
    expect(validControlRejected.value).toBeNull();
    expect(validControlRejected.reason).toMatch(/valid control/i);

    const validControlPopulatedFailed = protoHarness({
      validControl: okOutcome(true, [], 'ProtoMechUnitHandler', [
        'CLERSmallLaser',
      ]),
    });
    expect(validControlPopulatedFailed.status).toBe('drift');
    expect(validControlPopulatedFailed.value).toBeNull();
    expect(validControlPopulatedFailed.reason).toMatch(
      /parsedFailedEquipment/i,
    );

    // 9. Supplied failedEquipment rejection on the verifier remains discriminating.
    const verifierSkipped = protoHarness({
      suppliedFailed: okOutcome(true, [], 'ProtoMechUnitHandler', []),
    });
    expect(verifierSkipped.status).toBe('unexpected-skip');
    expect(verifierSkipped.value).toBeNull();

    const suppliedMissingFailedError = protoHarness({
      suppliedFailed: okOutcome(
        false,
        [expectedProtoMass],
        'ProtoMechUnitHandler',
        [],
      ),
    });
    expect(suppliedMissingFailedError.status).toBe('refusal');
    expect(suppliedMissingFailedError.value).toBeNull();

    const suppliedWithUnexpectedMassError = protoHarness({
      suppliedFailed: okOutcome(
        false,
        [expectedProto, expectedProtoMass],
        'ProtoMechUnitHandler',
        [],
      ),
    });
    expect(suppliedWithUnexpectedMassError.status).toBe('drift');
    expect(suppliedWithUnexpectedMassError.value).toBeNull();
    expect(suppliedWithUnexpectedMassError.reason).toMatch(/unrelated/i);

    const suppliedWithUnrelatedError = protoHarness({
      suppliedFailed: okOutcome(
        false,
        [expectedProto, 'Weight: 6000.0 kg is greater than 5000.0 kg'],
        'ProtoMechUnitHandler',
        [],
      ),
    });
    expect(suppliedWithUnrelatedError.status).toBe('drift');
    expect(suppliedWithUnrelatedError.value).toBeNull();
    expect(suppliedWithUnrelatedError.reason).toMatch(/unrelated/i);
  });

  test('detects unknown cell, handler-drift, and multi-subtype disagreement', () => {
    const unknownCell = probeCellShowFailedEquip('future', 'TestFuture');
    expect(unknownCell.status).toBe('drift');
    expect(unknownCell.value).toBeNull();

    const handlerDrift = probeCellShowFailedEquip(
      'aerospace',
      'TestSupportVehicle',
      withEvaluator(() => ({
        stage: 'handler-drift',
        isValid: false,
        errors: [],
        warnings: [],
        handlerName: 'ConventionalFighterUnitHandler',
        failure: 'handler mismatch',
      })),
    );
    expect(handlerDrift.status).toBe('drift');

    const subtypeSplit = probeCellShowFailedEquip(
      'vehicles',
      'TestTank',
      withEvaluator((req) => {
        if (req.probeCase === 'unknown') {
          return req.request.subtype === 'Tank'
            ? okOutcome(
                false,
                failedEquipmentErrors([UNKNOWN_FAILED_EQUIPMENT_TOKEN], {
                  profile: 'tank',
                }),
              )
            : okOutcome(true);
        }
        return okOutcome(true);
      }),
    );
    expect(subtypeSplit.status).toBe('unexpected-skip');
    expect(subtypeSplit.value).toBeNull();
  });
});

describe('integration seam with compareSettings (without editing unit-construction-settings.ts)', () => {
  test('plugs cleanly into LocalSettingFn for showFailedEquip across active cells and Infantry', () => {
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
      },
      {
        path: 'protomeks/probe.blk',
        family: 'protomeks',
        verifierClass: 'TestProtoMek',
        settings: { ...baseSettings, getMinUnderweight: 0 },
        javaWeights: {},
      },
      {
        path: 'vehicles/probe.blk',
        family: 'vehicles',
        verifierClass: 'TestTank',
        settings: baseSettings,
        javaWeights: {},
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

    const localSettings: LocalSettingFn = (key, ctx) => {
      if (key === 'showFailedEquip') {
        return failedEquipmentBehaviorLocalSetting(ctx);
      }
      return defaultLocalSetting(key, ctx);
    };
    const report = compareSettings(rows, localSettings, acceptance.reference);
    const find = (family: string, key: string) =>
      report.cells
        .find((c) => c.family === family)!
        .results.find((r) => r.key === key)!;

    expect(find('battlemechs', 'showFailedEquip').status).toBe('matched');
    expect(find('battlemechs', 'showFailedEquip').ours).toBe(true);
    expect(find('protomeks', 'showFailedEquip').status).toBe('matched');
    expect(find('vehicles', 'showFailedEquip').status).toBe('matched');
    expect(find('battlearmor', 'showFailedEquip').status).toBe('matched');
    expect(find('infantry', 'showFailedEquip').status).toBe(
      'accepted-inapplicable',
    );

    const skippedSettings: LocalSettingFn = (key, ctx) => {
      if (key === 'showFailedEquip') {
        return failedEquipmentBehaviorLocalSetting(ctx, {
          checkCatalog: () => ({ ok: true }),
          evaluate: () => okOutcome(true),
        });
      }
      return defaultLocalSetting(key, ctx);
    };
    const skippedReport = compareSettings(
      rows,
      skippedSettings,
      acceptance.reference,
    );
    expect(
      skippedReport.cells
        .find((c) => c.family === 'vehicles')!
        .results.find((r) => r.key === 'showFailedEquip')?.status,
    ).toBe('missing-local');
  });
});
