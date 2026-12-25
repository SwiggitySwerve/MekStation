import * as fs from 'node:fs';
import * as path from 'node:path';

import { BlkParserService } from '../../../packages/engine/src/services/conversion/BlkParserService';
import { GyroType } from '../../../packages/engine/src/types/construction/GyroType';
import { computeFixedWingSupportWeight } from '../../../packages/engine/src/utils/construction/aerospace/fixedWingSupportWeight';
import { FWS_PATCHWORK_UNSUPPORTED_REASON } from '../../../packages/engine/src/utils/construction/aerospace/fwsArmorIdentity';
import { calculateGyroWeight } from '../../../packages/engine/src/utils/construction/gyroCalculations';
import {
  computeSupportPatchworkArmorWeight,
  extractSupportPatchworkArmor,
} from '../../../packages/engine/src/utils/construction/vehicle/supportPatchworkArmor';
import {
  applyJavaCeil,
  CEILING_GOAL_PINS,
  CEILING_RULE_PINS,
  ceilingBehaviorLocalSetting,
  classifyJavaCeil,
  HANDLED_CEILING_CELLS,
  isDistinguishingRawInput,
  JAVA_CEIL_INCREMENTS,
  matchingJavaCeils,
  probeAeroPatchworkArmorCeiling,
  probeCeilingCandidateMatrix,
  probeCeilingCell,
  probeMekGyroCeiling,
  probeMekPowerAmpCeiling,
  probeSupportVehiclePatchworkArmorCeiling,
  probeTankStructureCeiling,
  type JavaCeilIncrement,
} from '../unit-construction-ceiling-behavior';
import {
  observeCeiling,
  type ISettingContext,
} from '../unit-construction-settings';

function makeContext(family: string, verifierClass: string): ISettingContext {
  return {
    family,
    verifierClass,
    javaOptions: {},
    probes: [],
  };
}

describe('unit-construction-ceiling-behavior: cycle-free boundary & pins', () => {
  test('only imports types from unit-construction-settings.ts (no circular runtime import)', () => {
    const sourcePath = path.resolve(
      __dirname,
      '../unit-construction-ceiling-behavior.ts',
    );
    const source = fs.readFileSync(sourcePath, 'utf8');
    const settingsImports = source.match(
      /^import\s+[\s\S]*?from\s+['"]\.\/unit-construction-settings['"];?/gm,
    );
    expect(settingsImports).not.toBeNull();
    for (const stmt of settingsImports ?? []) {
      expect(stmt.startsWith('import type ')).toBe(true);
    }
  });

  test('goalPins match config/reference-policy/derivation.json', () => {
    const derivationPath = path.resolve(
      __dirname,
      '../../../config/reference-policy/derivation.json',
    );
    const derivation = JSON.parse(fs.readFileSync(derivationPath, 'utf8')) as {
      goalPins: {
        megamek: string;
        megameklab: string;
        mekhq: string;
        'mm-data': string;
      };
    };
    expect(CEILING_GOAL_PINS.megamek).toBe(derivation.goalPins.megamek);
    expect(CEILING_GOAL_PINS.megameklab).toBe(derivation.goalPins.megameklab);
    expect(CEILING_GOAL_PINS.mekhq).toBe(derivation.goalPins.mekhq);
    expect(CEILING_GOAL_PINS.mmData).toBe(derivation.goalPins['mm-data']);
  });

  test('covers all 6 remaining getWeightCeiling* gap cells with pinned Java citations', () => {
    expect(HANDLED_CEILING_CELLS).toEqual([
      {
        key: 'getWeightCeilingStructure',
        family: 'vehicles',
        verifierClass: 'TestTank',
      },
      {
        key: 'getWeightCeilingArmor',
        family: 'aerospace',
        verifierClass: 'TestAero',
      },
      {
        key: 'getWeightCeilingPowerAmp',
        family: 'battlemechs',
        verifierClass: 'TestMek',
      },
      {
        key: 'getWeightCeilingArmor',
        family: 'aerospace',
        verifierClass: 'TestSupportVehicle',
      },
      {
        key: 'getWeightCeilingArmor',
        family: 'vehicles',
        verifierClass: 'TestSupportVehicle',
      },
      {
        key: 'getWeightCeilingGyro',
        family: 'battlemechs',
        verifierClass: 'TestMek',
      },
    ]);
    for (const cell of HANDLED_CEILING_CELLS) {
      const pinKey = `${cell.verifierClass}:${cell.key}`;
      const pin = CEILING_RULE_PINS[pinKey];
      expect(pin).toBeDefined();
      expect(pin.megamekCommit).toBe(CEILING_GOAL_PINS.megamek);
      expect(pin.site).toMatch(/\.java:\d+/);
    }
    expect(
      CEILING_RULE_PINS['TestSupportVehicle:getWeightCeilingArmor'].xmlSite,
    ).toContain('UnitVerifierOptions.xml:124');
    expect(
      CEILING_RULE_PINS['TestSupportVehicle:getWeightCeilingArmor'].xmlSite,
    ).toContain('TestEntity.java:147-148');
    expect(
      CEILING_RULE_PINS['TestSupportVehicle:getWeightCeilingArmor'].xmlSite,
    ).not.toContain('EntityVerifier.java:88-89');
  });
});

describe('Java Ceil candidate increment discrimination', () => {
  test('distinguishes all 5 pinned Ceil.java increments on 1.15, 2/12, and 0.18080357142857142', () => {
    for (const raw of [
      0.15,
      1.15,
      2 / 12,
      2 / 16 + 1 / 17.92,
      18 / 16 + 1 / 17.92,
    ]) {
      expect(isDistinguishingRawInput(raw)).toBe(true);
      const matrix = probeCeilingCandidateMatrix(raw);
      const uniqueOutputs = new Set(Object.values(matrix));
      expect(uniqueOutputs.size).toBe(JAVA_CEIL_INCREMENTS.length);
      for (const step of JAVA_CEIL_INCREMENTS) {
        expect(classifyJavaCeil(raw, matrix[step])).toBe(step);
      }
    }
  });

  test('refuses to classify ambiguous half-integer gyro raw input 1.5 t', () => {
    expect(isDistinguishingRawInput(1.5)).toBe(false);
    expect(matchingJavaCeils(1.5, 1.5)).toEqual([
      'HALF_TON',
      'QUARTER_TON',
      'TENTH_TON',
      'KILO',
    ]);
    expect(classifyJavaCeil(1.5, 1.5)).toBeUndefined();
    expect(matchingJavaCeils(1.5, 2.0)).toEqual(['TON']);
    expect(classifyJavaCeil(1.5, 2.0)).toBe('TON');
  });

  test('the settings adapter considers all five Java increments and refuses ambiguous observations', () => {
    expect(observeCeiling(2.3, 2.5)).toBeUndefined();
    for (const step of JAVA_CEIL_INCREMENTS) {
      expect(observeCeiling(1.1234, applyJavaCeil(1.1234, step))).toBe(step);
    }
  });

  test('the raw Java oracle preserves the unguarded ceiling separately from the local component rule', () => {
    // TestEntity.java:339-340 at 48fcb2f64 multiplies the double directly.
    expect(applyJavaCeil(0.5 + Number.EPSILON, 'HALF_TON')).toBe(1);
    expect(applyJavaCeil(2.007, 'KILO')).toBe(2.008);
  });

  test('non-discriminating 2.3 t cannot separate HALF_TON from QUARTER_TON', () => {
    expect(isDistinguishingRawInput(2.3)).toBe(false);
    expect(matchingJavaCeils(2.3, 2.5)).toEqual(['HALF_TON', 'QUARTER_TON']);
    expect(classifyJavaCeil(2.3, 2.5)).toBeUndefined();
  });
});

describe('provable behavioral ceiling probes (real production calculators)', () => {
  test('vehicles/TestTank getWeightCeilingStructure observes HALF_TON via computeVehicleStructureWeight', () => {
    const res = probeTankStructureCeiling({ observeCeiling });
    expect(res.status).toBe('observed');
    expect(res.value).toBe('HALF_TON');
    expect(res.owner).toContain(
      'packages/engine/src/utils/construction/vehicle/structure.ts:194-213',
    );
    expect(res.stimuli.length).toBeGreaterThanOrEqual(4);
    expect(
      res.stimuli.some(
        (s) => s.kind === 'discriminating' && s.distinguishesAllFive,
      ),
    ).toBe(true);
    expect(
      res.stimuli.some((s) => s.kind === 'exact-boundary' && s.passed),
    ).toBe(true);

    const localWithObserve = ceilingBehaviorLocalSetting(
      'getWeightCeilingStructure',
      makeContext('vehicles', 'TestTank'),
      { observeCeiling },
    );
    expect(localWithObserve).toEqual({
      value: 'HALF_TON',
      owner: res.owner,
    });
    const localStandalone = ceilingBehaviorLocalSetting(
      'getWeightCeilingStructure',
      makeContext('vehicles', 'TestTank'),
    );
    expect(localStandalone).toEqual(localWithObserve);
  });

  test('aerospace/TestAero getWeightCeilingArmor observes HALF_TON via patchwork resolveAerospaceSourceArmor', () => {
    const res = probeAeroPatchworkArmorCeiling({ observeCeiling });
    expect(res.status).toBe('observed');
    expect(res.value).toBe('HALF_TON');
    expect(res.owner).toContain(
      'packages/engine/src/utils/construction/aerospace/sourceArmor.ts',
    );
    expect(res.owner).toContain(
      'packages/engine/src/utils/construction/aerospace/armor.ts',
    );
    expect(
      res.stimuli.filter((s) => s.kind === 'discriminating').length,
    ).toBeGreaterThanOrEqual(2);
    expect(res.stimuli.every((s) => s.passed)).toBe(true);

    const local = ceilingBehaviorLocalSetting(
      'getWeightCeilingArmor',
      makeContext('aerospace', 'TestAero'),
      { observeCeiling },
    );
    expect(local).toEqual({
      value: 'HALF_TON',
      owner: res.owner,
    });
  });

  test('battlemechs/TestMek getWeightCeilingPowerAmp observes HALF_TON via getEditorMechWeight -> getRetainedSystemWeightBreakdown', () => {
    const res = probeMekPowerAmpCeiling({ observeCeiling });
    expect(res.status).toBe('observed');
    expect(res.value).toBe('HALF_TON');
    expect(res.owner).toContain(
      'packages/engine/src/utils/construction/editorMechWeight.ts',
    );
    expect(res.owner).toContain(
      'packages/engine/src/utils/construction/retainedSystemWeight.ts',
    );
    expect(res.owner).toContain(
      'packages/engine/src/utils/construction/vehicle/powerAmplifier.ts',
    );
    expect(
      res.stimuli.some((s) => s.kind === 'negative-control' && s.passed),
    ).toBe(true);
    expect(
      res.stimuli.some((s) => s.kind === 'exact-boundary' && s.passed),
    ).toBe(true);

    const local = ceilingBehaviorLocalSetting(
      'getWeightCeilingPowerAmp',
      makeContext('battlemechs', 'TestMek'),
      { observeCeiling },
    );
    expect(local).toEqual({
      value: 'HALF_TON',
      owner: res.owner,
    });
  });

  test('vehicles/TestSupportVehicle getWeightCeilingArmor observes HALF_TON via SupportVehicle patchwork owner across subtypes', () => {
    const res = probeSupportVehiclePatchworkArmorCeiling('vehicles', {
      observeCeiling,
    });
    expect(res.status).toBe('observed');
    expect(res.value).toBe('HALF_TON');
    expect(res.eliminatedCandidates).toEqual([
      'TON',
      'QUARTER_TON',
      'TENTH_TON',
      'KILO',
    ]);
    expect(res.survivingCandidates).toEqual(['HALF_TON']);
    expect(res.owner).toContain(
      'packages/engine/src/services/units/handlers/SupportVehicleUnitHandler.ts',
    );
    expect(res.owner).toContain(
      'packages/engine/src/utils/construction/vehicle/supportWeight.ts',
    );
    expect(res.owner).toContain(
      'packages/engine/src/utils/construction/vehicle/supportPatchworkArmor.ts',
    );
    const fiveWay = res.stimuli.filter(
      (s) => s.kind === 'discriminating' && s.distinguishesAllFive,
    );
    expect(fiveWay.length).toBeGreaterThanOrEqual(5);
    expect(fiveWay.some((s) => /SupportVTOL/.test(s.label))).toBe(true);
    expect(fiveWay.some((s) => /LargeSupportTank/.test(s.label))).toBe(true);
    expect(fiveWay.some((s) => /4 t/.test(s.label))).toBe(true);
    expect(
      res.stimuli.some((s) => s.kind === 'exact-boundary' && s.passed),
    ).toBe(true);
    expect(
      res.stimuli.some((s) => s.kind === 'sensitivity-control' && s.passed),
    ).toBe(true);
    expect(
      res.stimuli.some((s) => s.kind === 'negative-control' && s.passed),
    ).toBe(true);
    expect(res.stimuli.every((s) => s.passed)).toBe(true);

    const localWithObserve = ceilingBehaviorLocalSetting(
      'getWeightCeilingArmor',
      makeContext('vehicles', 'TestSupportVehicle'),
      { observeCeiling },
    );
    expect(localWithObserve).toEqual({
      value: 'HALF_TON',
      owner: res.owner,
    });
    expect(
      ceilingBehaviorLocalSetting(
        'getWeightCeilingArmor',
        makeContext('vehicles', 'TestSupportVehicle'),
      ),
    ).toEqual(localWithObserve);
  });
});

describe('true blockers fail closed honestly (never hardcode or infer)', () => {
  test('aerospace/TestSupportVehicle getWeightCeilingArmor reports blocked with live 50 t / 4 t uniform controls and native FWS patchwork refusal controls', () => {
    const res = probeSupportVehiclePatchworkArmorCeiling('aerospace', {
      observeCeiling,
    });
    expect(res.status).toBe('blocked');
    expect(res.value).toBeNull();
    expect(res.owner).toBeNull();
    expect(res.eliminatedCandidates).toEqual([]);
    expect(res.survivingCandidates).toEqual([...JAVA_CEIL_INCREMENTS]);
    expect(res.reason).toContain(FWS_PATCHWORK_UNSUPPORTED_REASON);
    expect(res.reason).toContain('0.167');
    expect(res.reason).toContain('0.5');
    expect(res.reason).toContain('KILO');
    expect(res.reason).toContain('RoundWeight.standard');

    expect(res.stimuli).toHaveLength(4);
    expect(res.stimuli.every((s) => s.passed)).toBe(true);

    const uniformControls = res.stimuli.filter(
      (s) => s.kind === 'discriminating',
    );
    expect(uniformControls).toHaveLength(2);
    expect(uniformControls.every((s) => s.distinguishesAllFive)).toBe(true);
    const uniform50t = uniformControls.find((s) => /50 t/.test(s.label));
    const uniform4t = uniformControls.find((s) => /4 t/.test(s.label));
    expect(uniform50t).toMatchObject({
      observed: 0.5,
      matchingSteps: ['HALF_TON'],
      passed: true,
    });
    expect(uniform4t).toMatchObject({
      observed: 0.167,
      matchingSteps: ['KILO'],
      passed: true,
    });

    const patchworkRefusals = res.stimuli.filter(
      (s) => s.kind === 'negative-control',
    );
    expect(patchworkRefusals).toHaveLength(2);
    expect(patchworkRefusals.some((s) => /50 t/.test(s.label))).toBe(true);
    expect(patchworkRefusals.some((s) => /4 t/.test(s.label))).toBe(true);
    for (const control of patchworkRefusals) {
      expect(control.observed).toBeNull();
      expect(control.matchingSteps).toEqual([]);
      expect(control.passed).toBe(true);
      expect(control.detail).toContain('FWS_PATCHWORK_UNSUPPORTED_REASON');
    }

    const localWithObserve = ceilingBehaviorLocalSetting(
      'getWeightCeilingArmor',
      makeContext('aerospace', 'TestSupportVehicle'),
      { observeCeiling },
    );
    expect(localWithObserve).toBeDefined();
    expect(localWithObserve && 'gap' in localWithObserve).toBe(true);
    if (localWithObserve && 'gap' in localWithObserve) {
      expect(localWithObserve.gap).toMatch(/^blocked:/);
      expect(localWithObserve.gap).toContain(FWS_PATCHWORK_UNSUPPORTED_REASON);
      expect(localWithObserve.gap).toContain('0.167');
    }
    expect(
      ceilingBehaviorLocalSetting(
        'getWeightCeilingArmor',
        makeContext('aerospace', 'TestSupportVehicle'),
      ),
    ).toEqual(localWithObserve);
  });

  test('battlemechs/TestMek getWeightCeilingGyro rules out TON but reports mathematical unobservability among finer steps', () => {
    const res = probeMekGyroCeiling({ observeCeiling });
    expect(res.status).toBe('unobservable');
    expect(res.value).toBeNull();
    expect(res.eliminatedCandidates).toEqual(['TON']);
    expect(res.survivingCandidates).toEqual([
      'HALF_TON',
      'QUARTER_TON',
      'TENTH_TON',
      'KILO',
    ]);
    expect(res.reason).toMatch(/unobservable|indistinguishable/i);

    const local = ceilingBehaviorLocalSetting(
      'getWeightCeilingGyro',
      makeContext('battlemechs', 'TestMek'),
      { observeCeiling },
    );
    expect(local).toBeDefined();
    expect(local && 'gap' in local).toBe(true);
    if (local && 'gap' in local) {
      expect(local.gap).toMatch(/TON/);
      expect(local.gap).toMatch(/HALF_TON/);
    }
  });

  test('entire legal BattleMech gyro domain (ratings 10..500 step 5 x all 6 GyroTypes) is bit-identical across HALF_TON, QUARTER_TON, TENTH_TON, KILO, and unceiled raw mass', () => {
    const multByType: Readonly<Record<GyroType, number>> = {
      [GyroType.STANDARD]: 1.0,
      [GyroType.XL]: 0.5,
      [GyroType.COMPACT]: 1.5,
      [GyroType.HEAVY_DUTY]: 2.0,
      [GyroType.SUPERHEAVY]: 2.0,
      [GyroType.NONE]: 0.0,
    };
    const finerSteps: readonly JavaCeilIncrement[] = [
      'HALF_TON',
      'QUARTER_TON',
      'TENTH_TON',
      'KILO',
    ];
    let tonDivergences = 0;

    for (let rating = 10; rating <= 500; rating += 5) {
      for (const gyroType of Object.values(GyroType)) {
        const raw = Math.ceil(rating / 100) * multByType[gyroType];
        const ours = calculateGyroWeight(rating, gyroType);
        expect(ours).toBe(raw);
        for (const step of finerSteps) {
          expect(applyJavaCeil(raw, step)).toBe(ours);
        }
        if (applyJavaCeil(raw, 'TON') !== ours) {
          tonDivergences++;
        }
      }
    }
    expect(tonDivergences).toBeGreaterThan(0);
  });

  test.each<JavaCeilIncrement | 'RAW_NO_CEIL'>([
    'HALF_TON',
    'QUARTER_TON',
    'TENTH_TON',
    'KILO',
    'RAW_NO_CEIL',
  ])(
    'probeMekGyroCeiling stays unobservable when calculateGyroWeight uses %s (no black-box check can distinguish them)',
    (mode) => {
      const multByType: Readonly<Record<GyroType, number>> = {
        [GyroType.STANDARD]: 1.0,
        [GyroType.XL]: 0.5,
        [GyroType.COMPACT]: 1.5,
        [GyroType.HEAVY_DUTY]: 2.0,
        [GyroType.SUPERHEAVY]: 2.0,
        [GyroType.NONE]: 0.0,
      };
      const res = probeMekGyroCeiling({
        observeCeiling,
        overrides: {
          calculateGyroWeight: (rating, gyroType) => {
            const raw = Math.ceil(rating / 100) * multByType[gyroType];
            return mode === 'RAW_NO_CEIL' ? raw : applyJavaCeil(raw, mode);
          },
        },
      });
      expect(res.status).toBe('unobservable');
      expect(res.value).toBeNull();
      expect(res.owner).toBeNull();
      expect(res.eliminatedCandidates).toEqual(['TON']);
      expect(res.survivingCandidates).toEqual([
        'HALF_TON',
        'QUARTER_TON',
        'TENTH_TON',
        'KILO',
      ]);
    },
  );
});

describe('unhandled combinations return undefined', () => {
  test.each([
    ['getWeightCeilingStructure', 'battlemechs', 'TestMek'],
    ['getWeightCeilingArmor', 'battlemechs', 'TestMek'],
    ['getWeightCeilingArmor', 'vehicles', 'TestTank'],
    ['getWeightCeilingPowerAmp', 'vehicles', 'TestTank'],
    ['getWeightCeilingControls', 'vehicles', 'TestTank'],
    ['getWeightCeilingLifting', 'vehicles', 'TestTank'],
    ['getWeightCeilingTurret', 'vehicles', 'TestTank'],
    ['getWeightCeilingTargComp', 'battlemechs', 'TestMek'],
    ['getWeightCeilingEngine', 'vehicles', 'TestTank'],
    ['showCorrectArmor', 'battlemechs', 'TestMek'],
    ['getWeightCeilingStructure', 'infantry', 'TestInfantry'],
    ['getWeightCeilingArmor', 'protomeks', 'TestProtoMek'],
  ])(
    'returns undefined for unhandled (%s, %s/%s)',
    (key, family, verifierClass) => {
      expect(
        ceilingBehaviorLocalSetting(key, makeContext(family, verifierClass), {
          observeCeiling,
        }),
      ).toBeUndefined();
      expect(probeCeilingCell(key, family, verifierClass)).toBeUndefined();
    },
  );
});

describe('candidate discrimination & fail-closed behavioral proofs (mutated calculators)', () => {
  test.each(JAVA_CEIL_INCREMENTS)(
    'tank structure probe accurately observes %s when calculator uses that increment',
    (step: JavaCeilIncrement) => {
      const res = probeTankStructureCeiling({
        overrides: {
          computeVehicleStructureWeight: (tonnage, structureType) => {
            const mult = structureType === 'Standard' ? 1.0 : 0.5;
            return applyJavaCeil(tonnage * 0.1 * mult, step);
          },
        },
      });
      expect(res.status).toBe('observed');
      expect(res.value).toBe(step);
    },
  );

  test.each(JAVA_CEIL_INCREMENTS)(
    'aero patchwork armor probe accurately observes %s when calculator uses that increment',
    (step: JavaCeilIncrement) => {
      const res = probeAeroPatchworkArmorCeiling({
        overrides: {
          resolveAerospaceSourceArmor: (source) => {
            const codes = [
              Number(source.rawTags.Nose_armor_type),
              Number(source.rawTags['Right Wing_armor_type']),
              Number(source.rawTags['Left Wing_armor_type']),
              Number(source.rawTags.Aft_armor_type),
            ];
            const mults: Record<number, number> = { 0: 1, 4: 0.5, 19: 1.12 };
            const raw = source.armor.reduce(
              (sum, pts, idx) => sum + pts / (16 * (mults[codes[idx]] ?? 1)),
              0,
            );
            return {
              supported: true,
              verifier: 'TestAero',
              termKey: 'getWeightAllocatedArmor',
              weight: applyJavaCeil(raw, step),
              allocatedWeight: applyJavaCeil(raw, step),
              allocatedPoints: source.armor.reduce((a, b) => a + b, 0),
              isPatchwork: true,
              isPrimitiveLargeCraft: false,
              pointsPerTon: null,
              limits: {
                maximumTonnage: null,
                maximumPoints: source.tonnage * 8,
                availablePoints: null,
              },
            };
          },
        },
      });
      expect(res.status).toBe('observed');
      expect(res.value).toBe(step);
    },
  );

  test.each(JAVA_CEIL_INCREMENTS)(
    'mech power amp probe accurately observes %s when calculator uses that increment',
    (step: JavaCeilIncrement) => {
      const res = probeMekPowerAmpCeiling({
        overrides: {
          getEditorMechWeight: (_tonnage, selections) => {
            const needsAmp =
              selections.engineType === 'Internal Combustion' ||
              selections.engineType === 'Fuel Cell';
            const energyTons = (selections.equipment ?? []).reduce(
              (sum, item) => sum + item.weight,
              0,
            );
            const retained = needsAmp
              ? applyJavaCeil(energyTons / 10, step)
              : 0;
            return {
              weights: {
                engineWeight: 0,
                gyroWeight: 0,
                structureWeight: 0,
                cockpitWeight: 0,
                heatSinkWeight: 0,
                armorWeight: 0,
                jumpJetWeight: 0,
                conversionWeight: 0,
                retainedEquipmentWeight: retained,
                totalStructuralWeight: retained,
              },
              heatSinkSummary: {
                total: 10,
                free: 10,
                extra: 0,
                weight: 0,
                criticalSlots: 0,
                dissipation: 10,
              },
              jumpJetSlots: 0,
            } as never;
          },
        },
      });
      expect(res.status).toBe('observed');
      expect(res.value).toBe(step);
    },
  );

  const fwsStubResult = (armor: number, exact = armor) => ({
    available: true as const,
    terms: {
      getWeightEngine: 0,
      getWeightStructure: 0,
      getWeightControls: 0,
      getWeightHeatSinks: 0,
      getWeightArmor: armor,
      getWeightMisc: 0,
      getWeightMiscEquip: 0,
      getWeightWeapon: 0,
      getWeightAmmo: 0,
      getWeightPowerAmp: 0,
      getWeightCarryingSpace: 0,
      getArmoredComponentWeight: 0,
      getFuelTonnage: 0,
    },
    exact,
    rounded: exact,
    charged: exact,
  });

  const evalPatchworkDoc = (
    document: Parameters<typeof extractSupportPatchworkArmor>[0],
  ) => {
    const extracted = extractSupportPatchworkArmor(document);
    if (!extracted.ok) return extracted;
    const totalPts = (document.armor ?? []).reduce((a, b) => a + b, 0);
    return computeSupportPatchworkArmorWeight(
      extracted.locations,
      totalPts,
      document.tonnage,
    );
  };

  test('FixedWingSupport armor ceiling blocker fails closed as drift on every nonvacuous branch mutation', () => {
    const isPatchworkDoc = (
      document: Parameters<typeof computeFixedWingSupportWeight>[0],
    ) => document.armorType === 7;

    // 1. 50 t uniform baseline unavailable -> drift (rules out broken fixture masquerading as blocked)
    const uniform50tUnavailable = probeSupportVehiclePatchworkArmorCeiling(
      'aerospace',
      {
        overrides: {
          computeFixedWingSupportWeight: (document) =>
            !isPatchworkDoc(document) && document.tonnage === 50
              ? { available: false, reason: 'synthetic 50 t uniform failure' }
              : computeFixedWingSupportWeight(document),
        },
      },
    );
    expect(uniform50tUnavailable.status).toBe('drift');
    expect(uniform50tUnavailable.value).toBeNull();
    expect(uniform50tUnavailable.owner).toBeNull();
    expect(uniform50tUnavailable.reason).toContain('50 t');
    expect(uniform50tUnavailable.reason).toContain(
      'synthetic 50 t uniform failure',
    );

    // 2. 50 t uniform baseline returns wrong weight (1.0 t / TON instead of 0.5 t / HALF_TON) -> drift
    const uniform50tWrongWeight = probeSupportVehiclePatchworkArmorCeiling(
      'aerospace',
      {
        overrides: {
          computeFixedWingSupportWeight: (document) =>
            !isPatchworkDoc(document) && document.tonnage === 50
              ? fwsStubResult(1.0)
              : computeFixedWingSupportWeight(document),
        },
      },
    );
    expect(uniform50tWrongWeight.status).toBe('drift');
    expect(uniform50tWrongWeight.value).toBeNull();
    expect(uniform50tWrongWeight.reason).toContain('50 t');
    expect(uniform50tWrongWeight.reason).toContain('0.5');

    // 3. 50 t uniform baseline exact-term mismatch -> drift
    const uniform50tExactMismatch = probeSupportVehiclePatchworkArmorCeiling(
      'aerospace',
      {
        overrides: {
          computeFixedWingSupportWeight: (document) =>
            !isPatchworkDoc(document) && document.tonnage === 50
              ? fwsStubResult(0.5, 0)
              : computeFixedWingSupportWeight(document),
        },
      },
    );
    expect(uniform50tExactMismatch.status).toBe('drift');
    expect(uniform50tExactMismatch.value).toBeNull();
    expect(uniform50tExactMismatch.reason).toContain(
      'exact armor term mismatch',
    );

    // 4. 4 t small-SV uniform control returns 0.5 t (HALF_TON) instead of 0.167 t (KILO) -> drift
    const uniform4tHalfTon = probeSupportVehiclePatchworkArmorCeiling(
      'aerospace',
      {
        overrides: {
          computeFixedWingSupportWeight: (document) =>
            !isPatchworkDoc(document) && document.tonnage === 4
              ? fwsStubResult(0.5)
              : computeFixedWingSupportWeight(document),
        },
      },
    );
    expect(uniform4tHalfTon.status).toBe('drift');
    expect(uniform4tHalfTon.value).toBeNull();
    expect(uniform4tHalfTon.reason).toContain('4 t');
    expect(uniform4tHalfTon.reason).toContain('0.167');

    // 5. 4 t small-SV uniform control unavailable -> drift
    const uniform4tUnavailable = probeSupportVehiclePatchworkArmorCeiling(
      'aerospace',
      {
        overrides: {
          computeFixedWingSupportWeight: (document) =>
            !isPatchworkDoc(document) && document.tonnage === 4
              ? { available: false, reason: 'synthetic 4 t uniform failure' }
              : computeFixedWingSupportWeight(document),
        },
      },
    );
    expect(uniform4tUnavailable.status).toBe('drift');
    expect(uniform4tUnavailable.value).toBeNull();
    expect(uniform4tUnavailable.reason).toContain('4 t');
    expect(uniform4tUnavailable.reason).toContain(
      'synthetic 4 t uniform failure',
    );

    // 6. 4 t small-SV uniform control exact-term mismatch -> drift
    const uniform4tExactMismatch = probeSupportVehiclePatchworkArmorCeiling(
      'aerospace',
      {
        overrides: {
          computeFixedWingSupportWeight: (document) =>
            !isPatchworkDoc(document) && document.tonnage === 4
              ? fwsStubResult(0.167, 0)
              : computeFixedWingSupportWeight(document),
        },
      },
    );
    expect(uniform4tExactMismatch.status).toBe('drift');
    expect(uniform4tExactMismatch.value).toBeNull();
    expect(uniform4tExactMismatch.reason).toContain(
      'exact armor term mismatch',
    );

    // 7. 50 t patchwork FWS unexpectedly accepted -> drift
    const patchwork50tAccepted = probeSupportVehiclePatchworkArmorCeiling(
      'aerospace',
      {
        overrides: {
          computeFixedWingSupportWeight: (document) =>
            isPatchworkDoc(document) && document.tonnage === 50
              ? fwsStubResult(0.5)
              : computeFixedWingSupportWeight(document),
        },
      },
    );
    expect(patchwork50tAccepted.status).toBe('drift');
    expect(patchwork50tAccepted.value).toBeNull();
    expect(patchwork50tAccepted.reason).toContain('50 t');
    expect(patchwork50tAccepted.reason).toMatch(/unexpectedly accepted/i);

    // 8. 50 t patchwork FWS fails with non-canonical reason -> drift
    const patchwork50tWrongReason = probeSupportVehiclePatchworkArmorCeiling(
      'aerospace',
      {
        overrides: {
          computeFixedWingSupportWeight: (document) =>
            isPatchworkDoc(document) && document.tonnage === 50
              ? { available: false, reason: 'unrelated parser error' }
              : computeFixedWingSupportWeight(document),
        },
      },
    );
    expect(patchwork50tWrongReason.status).toBe('drift');
    expect(patchwork50tWrongReason.value).toBeNull();
    expect(patchwork50tWrongReason.reason).toContain('50 t');
    expect(patchwork50tWrongReason.reason).toContain('unrelated parser error');

    // 9. 4 t small-SV patchwork FWS unexpectedly accepted -> drift
    const patchwork4tAccepted = probeSupportVehiclePatchworkArmorCeiling(
      'aerospace',
      {
        overrides: {
          computeFixedWingSupportWeight: (document) =>
            isPatchworkDoc(document) && document.tonnage === 4
              ? fwsStubResult(0.5)
              : computeFixedWingSupportWeight(document),
        },
      },
    );
    expect(patchwork4tAccepted.status).toBe('drift');
    expect(patchwork4tAccepted.value).toBeNull();
    expect(patchwork4tAccepted.reason).toContain('4 t');
    expect(patchwork4tAccepted.reason).toMatch(/unexpectedly accepted/i);

    // 10. 4 t small-SV patchwork FWS fails with non-canonical reason -> drift
    const patchwork4tWrongReason = probeSupportVehiclePatchworkArmorCeiling(
      'aerospace',
      {
        overrides: {
          computeFixedWingSupportWeight: (document) =>
            isPatchworkDoc(document) && document.tonnage === 4
              ? { available: false, reason: 'unrelated 4 t parser error' }
              : computeFixedWingSupportWeight(document),
        },
      },
    );
    expect(patchwork4tWrongReason.status).toBe('drift');
    expect(patchwork4tWrongReason.value).toBeNull();
    expect(patchwork4tWrongReason.reason).toContain('4 t');
    expect(patchwork4tWrongReason.reason).toContain(
      'unrelated 4 t parser error',
    );

    // 11. Calculator throws on uniform or patchwork -> drift
    const thrownUniform = probeSupportVehiclePatchworkArmorCeiling(
      'aerospace',
      {
        overrides: {
          computeFixedWingSupportWeight: () => {
            throw new Error('fws calc boom');
          },
        },
      },
    );
    expect(thrownUniform.status).toBe('drift');
    expect(thrownUniform.value).toBeNull();
    expect(thrownUniform.reason).toContain('fws calc boom');

    const thrownPatchwork = probeSupportVehiclePatchworkArmorCeiling(
      'aerospace',
      {
        overrides: {
          computeFixedWingSupportWeight: (document) => {
            if (isPatchworkDoc(document)) {
              throw new Error('fws patchwork boom');
            }
            return computeFixedWingSupportWeight(document);
          },
        },
      },
    );
    expect(thrownPatchwork.status).toBe('drift');
    expect(thrownPatchwork.value).toBeNull();
    expect(thrownPatchwork.reason).toContain('fws patchwork boom');
  });

  test.each(JAVA_CEIL_INCREMENTS)(
    'ground SupportVehicle patchwork armor probe accurately observes %s when calculator uses that increment',
    (step: JavaCeilIncrement) => {
      const parser = new BlkParserService();
      const res = probeSupportVehiclePatchworkArmorCeiling('vehicles', {
        overrides: {
          parseSupportTankPatchworkArmor: (blkText) => {
            const parsedDoc = parser.parse(blkText);
            if (!parsedDoc.success) return null;
            const pw = evalPatchworkDoc(parsedDoc.data.document);
            return pw.ok ? applyJavaCeil(pw.rawWeight, step) : null;
          },
        },
      });
      expect(res.status).toBe('observed');
      expect(res.value).toBe(step);
    },
  );

  test('ground support patchwork probe fails closed on per-loc rounding, small-SV kg divergence, accepted incomplete BLK, or observeCeiling disagreement', () => {
    const parser = new BlkParserService();

    // Ground per-location rounding bug (0.25 + 0.25 -> 1.0 instead of 0.5)
    const groundPerLocRounded = probeSupportVehiclePatchworkArmorCeiling(
      'vehicles',
      {
        overrides: {
          parseSupportTankPatchworkArmor: (blkText) => {
            const parsedDoc = parser.parse(blkText);
            if (!parsedDoc.success) return null;
            const doc = parsedDoc.data.document;
            const extracted = extractSupportPatchworkArmor(doc);
            if (!extracted.ok) return null;
            return extracted.locations.reduce((sum, loc) => {
              if (loc.points === 0) return sum;
              const pw = computeSupportPatchworkArmorWeight(
                [loc],
                loc.points,
                doc.tonnage,
              );
              return sum + (pw.ok ? pw.allocatedWeight : 0);
            }, 0);
          },
        },
      },
    );
    expect(groundPerLocRounded.status).toBe('drift');
    expect(groundPerLocRounded.value).toBeNull();

    // Ground small (< 5 t) wrongly using entityArmorWeight (KILO) instead of HALF_TON
    const groundSmallKg = probeSupportVehiclePatchworkArmorCeiling('vehicles', {
      overrides: {
        parseSupportTankPatchworkArmor: (blkText) => {
          const parsedDoc = parser.parse(blkText);
          if (!parsedDoc.success) return null;
          const pw = evalPatchworkDoc(parsedDoc.data.document);
          return pw.ok ? pw.entityArmorWeight : null;
        },
      },
    });
    expect(groundSmallKg.status).toBe('drift');
    expect(groundSmallKg.value).toBeNull();

    // Ground accepting incomplete patchwork BLK instead of failing closed
    const groundAcceptsIncomplete = probeSupportVehiclePatchworkArmorCeiling(
      'vehicles',
      {
        overrides: {
          parseSupportTankPatchworkArmor: (blkText) => {
            const parsedDoc = parser.parse(blkText);
            if (!parsedDoc.success) return null;
            const pw = evalPatchworkDoc(parsedDoc.data.document);
            return pw.ok ? pw.allocatedWeight : 0.5;
          },
        },
      },
    );
    expect(groundAcceptsIncomplete.status).toBe('drift');
    expect(groundAcceptsIncomplete.value).toBeNull();

    // observeCeiling disagreement on ground SV
    expect(
      probeSupportVehiclePatchworkArmorCeiling('vehicles', {
        observeCeiling: () => 'TON',
      }).status,
    ).toBe('drift');
  });

  test('mech gyro probe observes TON if calculator rounded 1.5 t up to 2.0 t', () => {
    const res = probeMekGyroCeiling({
      overrides: {
        calculateGyroWeight: (rating, gyroType) => {
          const base = Math.ceil(rating / 100);
          const mult =
            gyroType === 'XL Gyro'
              ? 0.5
              : gyroType === 'Compact Gyro'
                ? 1.5
                : gyroType === 'None'
                  ? 0
                  : gyroType === 'Standard Gyro'
                    ? 1
                    : 2;
          return applyJavaCeil(base * mult, 'TON');
        },
      },
    });
    expect(res.status).toBe('observed');
    expect(res.value).toBe('TON');
  });

  test('mech gyro probe fails closed as drift on inconsistent outputs, thrown errors, NaN, or observeCeiling disagreement', () => {
    const inconsistent = probeMekGyroCeiling({
      overrides: {
        calculateGyroWeight: (rating, gyroType) =>
          rating === 250 && gyroType === GyroType.XL
            ? 2.0
            : calculateGyroWeight(rating, gyroType),
      },
    });
    expect(inconsistent.status).toBe('drift');
    expect(inconsistent.value).toBeNull();
    expect(inconsistent.survivingCandidates).toEqual([]);

    const nonFinite = probeMekGyroCeiling({
      overrides: {
        calculateGyroWeight: () => Number.NaN,
      },
    });
    expect(nonFinite.status).toBe('drift');
    expect(nonFinite.value).toBeNull();

    const thrown = probeMekGyroCeiling({
      overrides: {
        calculateGyroWeight: () => {
          throw new Error('boom');
        },
      },
    });
    expect(thrown.status).toBe('drift');
    expect(thrown.value).toBeNull();
    expect(thrown.reason).toContain('boom');

    const disagreedObserve = probeMekGyroCeiling({
      observeCeiling: () => 'HALF_TON',
      overrides: {
        calculateGyroWeight: (rating, gyroType) =>
          applyJavaCeil(calculateGyroWeight(rating, gyroType), 'TON'),
      },
    });
    expect(disagreedObserve.status).toBe('drift');
    expect(disagreedObserve.value).toBeNull();
  });

  test('fails closed on exact-boundary phantom bump, negative-control leakage, or observeCeiling disagreement', () => {
    const phantomTank = probeTankStructureCeiling({
      overrides: {
        computeVehicleStructureWeight: (tonnage, structureType) => {
          const raw = tonnage * 0.1 * (structureType === 'Standard' ? 1 : 0.5);
          return Math.abs(raw - 2.5) < 1e-9
            ? 3.0
            : applyJavaCeil(raw, 'HALF_TON');
        },
      },
    });
    expect(phantomTank.status).toBe('drift');
    expect(phantomTank.value).toBeNull();

    const leakedFusion = probeMekPowerAmpCeiling({
      overrides: {
        getEditorMechWeight: (_tonnage, selections) => {
          const energyTons = (selections.equipment ?? []).reduce(
            (sum, item) => sum + item.weight,
            0,
          );
          const retained = applyJavaCeil(energyTons / 10, 'HALF_TON');
          return {
            weights: {
              engineWeight: 0,
              gyroWeight: 0,
              structureWeight: 0,
              cockpitWeight: 0,
              heatSinkWeight: 0,
              armorWeight: 0,
              jumpJetWeight: 0,
              conversionWeight: 0,
              retainedEquipmentWeight: retained,
              totalStructuralWeight: retained,
            },
            heatSinkSummary: {
              total: 10,
              free: 10,
              extra: 0,
              weight: 0,
              criticalSlots: 0,
              dissipation: 10,
            },
            jumpJetSlots: 0,
          } as never;
        },
      },
    });
    expect(leakedFusion.status).toBe('drift');
    expect(leakedFusion.value).toBeNull();

    const perLocRoundedAero = probeAeroPatchworkArmorCeiling({
      overrides: {
        resolveAerospaceSourceArmor: (source) => {
          const codes = [
            Number(source.rawTags.Nose_armor_type),
            Number(source.rawTags['Right Wing_armor_type']),
            Number(source.rawTags['Left Wing_armor_type']),
            Number(source.rawTags.Aft_armor_type),
          ];
          const mults: Record<number, number> = { 0: 1, 4: 0.5, 19: 1.12 };
          // Bug: rounds each location before summing (0.25 + 0.25 -> 0.5 + 0.5 = 1.0)
          const weight = source.armor.reduce(
            (sum, pts, idx) =>
              sum +
              (pts > 0
                ? applyJavaCeil(
                    pts / (16 * (mults[codes[idx]] ?? 1)),
                    'HALF_TON',
                  )
                : 0),
            0,
          );
          return {
            supported: true,
            verifier: 'TestAero',
            termKey: 'getWeightAllocatedArmor',
            weight,
            allocatedWeight: weight,
            allocatedPoints: source.armor.reduce((a, b) => a + b, 0),
            isPatchwork: true,
            isPrimitiveLargeCraft: false,
            pointsPerTon: null,
            limits: {
              maximumTonnage: null,
              maximumPoints: source.tonnage * 8,
              availablePoints: null,
            },
          };
        },
      },
    });
    expect(perLocRoundedAero.status).toBe('drift');
    expect(perLocRoundedAero.value).toBeNull();

    const disagreedObserve = probeTankStructureCeiling({
      observeCeiling: () => 'TON',
    });
    expect(disagreedObserve.status).toBe('drift');
    expect(disagreedObserve.value).toBeNull();
  });
});
